from __future__ import annotations

import asyncio
from datetime import datetime, timezone

from sqlalchemy import and_, delete, select

from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.models import Asset, Chunk, ChunkEmbedding, CrawlRun, Document, Setting
from app.services.crawler_registry import crawl_comments
from app.services.embeddings import embed_text, embed_text_with_provider
from app.services.model_config import resolve_model_settings
from app.services.system_events import append_system_event
from app.tasks.celery_app import celery_app


def _chunk_text(content: str, chunk_size: int = 220, chunk_overlap: int = 50) -> list[str]:
    text = content.strip()
    if not text:
        return []

    from langchain.text_splitter import RecursiveCharacterTextSplitter

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        separators=[
            "\n\n",       # 段落
            "\n",         # 换行
            "。",         # 中文句号
            "！",         # 中文感叹号
            "？",         # 中文问号
            "；",         # 中文分号
            ". ",         # 英文句号
            "! ",         # 英文感叹号
            "? ",         # 英文问号
            "; ",         # 英文分号
            "，",         # 中文逗号
            ", ",         # 英文逗号
            " ",          # 空格
            "",           # 字符级别
        ],
        keep_separator=True,
        strip_whitespace=True,
    )
    return [chunk for chunk in splitter.split_text(text) if chunk.strip()]


async def _load_effective_embedding_config(db) -> dict[str, str]:
    try:
        record = await db.scalar(select(Setting).limit(1))
        model_config_json = record.model_config_json if record is not None else None
    except Exception:
        model_config_json = None

    resolved = resolve_model_settings(model_config_json)
    return {
        "provider": resolved["effective_embedding_provider"],
        "model": resolved["effective_embedding_model"],
        "api_key": resolved["effective_llm_api_key"],
        "api_base": resolved["effective_llm_api_base"],
    }


async def _ingest_document_async(document_id: int, asset_id: int | None, content: str) -> dict:
    async with AsyncSessionLocal() as db:
        doc = await db.get(Document, document_id)
        if doc is None:
            return {"ok": False, "error": "document not found"}
        embedding_config = await _load_effective_embedding_config(db)

        try:
            doc.status = "processing"
            await append_system_event(
                db,
                event_type="library.ingest.started",
                payload={
                    "document_id": document_id,
                    "asset_id": asset_id,
                    "embedding_provider": embedding_config["provider"],
                    "embedding_model": embedding_config["model"],
                },
            )
            await db.commit()

            await db.execute(delete(Chunk).where(Chunk.document_id == document_id))
            chunks = _chunk_text(content)
            for idx, text in enumerate(chunks):
                chunk = Chunk(
                    document_id=document_id,
                    asset_id=asset_id,
                    chunk_index=idx,
                    text=text,
                    embedding=embed_text(text, provider="hash"),
                )
                db.add(chunk)
                await db.flush()

                if embedding_config["provider"].strip().lower() == "openai":
                    openai_vector, used_provider = embed_text_with_provider(
                        text,
                        provider="openai",
                        openai_api_key=embedding_config["api_key"],
                        openai_embedding_model=embedding_config["model"],
                        openai_api_base=embedding_config["api_base"],
                    )
                    if used_provider == "openai":
                        db.add(
                            ChunkEmbedding(
                                chunk_id=chunk.id,
                                provider="openai",
                                dimensions=settings.embedding_openai_dimensions,
                                embedding=openai_vector,
                            )
                        )

            doc.status = "indexed"
            await append_system_event(
                db,
                event_type="library.ingest.completed",
                payload={
                    "document_id": document_id,
                    "asset_id": asset_id,
                    "chunks": len(chunks),
                    "embedding_provider": embedding_config["provider"],
                    "embedding_model": embedding_config["model"],
                },
            )
            await db.commit()
            return {"ok": True, "document_id": document_id, "chunks": len(chunks)}
        except Exception as exc:
            doc.status = "failed"
            await append_system_event(
                db,
                event_type="library.ingest.failed",
                payload={
                    "document_id": document_id,
                    "asset_id": asset_id,
                    "error": str(exc),
                },
            )
            await db.commit()
            return {"ok": False, "document_id": document_id, "error": str(exc)}


async def _backfill_openai_embeddings_async(
    document_id: int | None = None,
    chunk_limit: int | None = None,
) -> dict:
    async with AsyncSessionLocal() as db:
        embedding_config = await _load_effective_embedding_config(db)
        if embedding_config["provider"].strip().lower() != "openai":
            result = {"ok": False, "error": "embedding_provider_not_openai"}
            await append_system_event(
                db,
                event_type="library.embedding_backfill.failed",
                payload={
                    "requested_document_id": document_id,
                    "chunk_limit": chunk_limit,
                    "error": result["error"],
                },
            )
            await db.commit()
            return result
        if not embedding_config["api_key"].strip():
            result = {"ok": False, "error": "embedding_api_key_missing"}
            await append_system_event(
                db,
                event_type="library.embedding_backfill.failed",
                payload={
                    "requested_document_id": document_id,
                    "chunk_limit": chunk_limit,
                    "error": result["error"],
                },
            )
            await db.commit()
            return result

        await append_system_event(
            db,
            event_type="library.embedding_backfill.started",
            payload={
                "requested_document_id": document_id,
                "chunk_limit": chunk_limit,
                "embedding_model": embedding_config["model"],
            },
        )
        await db.commit()

        stmt = (
            select(Chunk)
            .outerjoin(
                ChunkEmbedding,
                and_(ChunkEmbedding.chunk_id == Chunk.id, ChunkEmbedding.provider == "openai"),
            )
            .where(ChunkEmbedding.id.is_(None))
            .order_by(Chunk.id.asc())
        )
        if document_id is not None:
            stmt = stmt.where(Chunk.document_id == document_id)
        if isinstance(chunk_limit, int) and chunk_limit > 0:
            stmt = stmt.limit(chunk_limit)

        chunks = list((await db.execute(stmt)).scalars().all())
        created = 0
        failed_chunk_ids: list[int] = []
        affected_documents: set[int] = set()

        for chunk in chunks:
            affected_documents.add(chunk.document_id)
            vector, provider_used = embed_text_with_provider(
                chunk.text,
                provider="openai",
                openai_api_key=embedding_config["api_key"],
                openai_embedding_model=embedding_config["model"],
                openai_api_base=embedding_config["api_base"],
            )
            if provider_used != "openai":
                failed_chunk_ids.append(chunk.id)
                continue
            db.add(
                ChunkEmbedding(
                    chunk_id=chunk.id,
                    provider="openai",
                    dimensions=settings.embedding_openai_dimensions,
                    embedding=vector,
                )
            )
            created += 1

        result = {
            "ok": len(failed_chunk_ids) == 0,
            "requested_document_id": document_id,
            "chunks_scanned": len(chunks),
            "embeddings_created": created,
            "failed_chunks": len(failed_chunk_ids),
            "failed_chunk_ids": failed_chunk_ids[:20],
            "affected_documents": sorted(affected_documents),
        }
        await append_system_event(
            db,
            event_type="library.embedding_backfill.completed" if result["ok"] else "library.embedding_backfill.failed",
            payload={
                **result,
                "chunk_limit": chunk_limit,
                "embedding_model": embedding_config["model"],
            },
        )
        await db.commit()
        return result


@celery_app.task(name="tasks.ping")
def ping() -> str:
    return "pong"


@celery_app.task(name="tasks.ingest_document")
def ingest_document_task(document_id: int, asset_id: int | None, content: str) -> dict:
    return asyncio.run(_ingest_document_async(document_id, asset_id, content))


@celery_app.task(name="tasks.backfill_openai_embeddings")
def backfill_openai_embeddings_task(document_id: int | None = None, chunk_limit: int | None = None) -> dict:
    return asyncio.run(_backfill_openai_embeddings_async(document_id=document_id, chunk_limit=chunk_limit))


async def _crawl_comments_async(run_id: int, platform: str, target: str, max_comments: int) -> dict:
    async with AsyncSessionLocal() as db:
        run = await db.get(CrawlRun, run_id)
        if run is None:
            return {"ok": False, "error": "run not found"}
        embedding_config = await _load_effective_embedding_config(db)

        run.status = "processing"
        await append_system_event(
            db,
            event_type="crawler.run.started",
            payload={
                "run_id": run_id,
                "platform": platform,
                "target": target,
                "max_comments": max_comments,
                "is_auto_ingest": run.is_auto_ingest,
            },
        )
        await db.commit()
        try:
            comments = await asyncio.to_thread(crawl_comments, platform, target, max_comments)
            if not comments:
                run.status = "failed"
                run.error_message = "no comments fetched"
                run.finished_at = datetime.now(timezone.utc)
                await append_system_event(
                    db,
                    event_type="crawler.run.failed",
                    payload={
                        "run_id": run_id,
                        "platform": platform,
                        "target": target,
                        "error": "no comments fetched",
                    },
                )
                await db.commit()
                return {"ok": False, "error": "no comments fetched", "run_id": run_id}

            content_lines = [
                f"[{c.created_at}] {c.author}: {c.content} (source: {c.source_url})"
                for c in comments
            ]
            merged = "\n".join(content_lines)

            doc = Document(
                title=f"Comments from {platform} - {target}",
                source=f"crawler:{platform}",
                status="processing",
            )
            db.add(doc)
            await db.flush()

            asset = None
            if run.is_auto_ingest:
                asset = Asset(
                    asset_type="crawler",
                    title=f"Crawler Buzz: {platform} - {target}",
                    content=merged[:500] + "..." if len(merged) > 500 else merged,
                )
                db.add(asset)
                await db.flush()
                run.asset_id = asset.id

            await db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
            chunks = _chunk_text(merged)
            for idx, text in enumerate(chunks):
                chunk = Chunk(
                    document_id=doc.id,
                    asset_id=asset.id if asset else None,
                    chunk_index=idx,
                    text=text,
                    embedding=embed_text(text, provider="hash"),
                )
                db.add(chunk)
                await db.flush()

                if embedding_config["provider"].strip().lower() == "openai":
                    openai_vector, used_provider = embed_text_with_provider(
                        text,
                        provider="openai",
                        openai_api_key=embedding_config["api_key"],
                        openai_embedding_model=embedding_config["model"],
                        openai_api_base=embedding_config["api_base"],
                    )
                    if used_provider == "openai":
                        db.add(
                            ChunkEmbedding(
                                chunk_id=chunk.id,
                                provider="openai",
                                dimensions=settings.embedding_openai_dimensions,
                                embedding=openai_vector,
                            )
                        )

            doc.status = "indexed"
            run.status = "done"
            run.fetched_count = len(comments)
            run.document_id = doc.id
            run.finished_at = datetime.now(timezone.utc)
            await append_system_event(
                db,
                event_type="crawler.run.completed",
                payload={
                    "run_id": run_id,
                    "platform": platform,
                    "target": target,
                    "document_id": doc.id,
                    "asset_id": run.asset_id,
                    "comments": len(comments),
                    "chunks": len(chunks),
                },
            )
            await db.commit()
            return {
                "ok": True,
                "run_id": run_id,
                "document_id": doc.id,
                "comments": len(comments),
                "chunks": len(chunks),
            }
        except Exception as exc:
            run.status = "failed"
            run.error_message = str(exc)
            run.finished_at = datetime.now(timezone.utc)
            await append_system_event(
                db,
                event_type="crawler.run.failed",
                payload={
                    "run_id": run_id,
                    "platform": platform,
                    "target": target,
                    "error": str(exc),
                },
            )
            await db.commit()
            return {"ok": False, "run_id": run_id, "error": str(exc)}


@celery_app.task(name="tasks.crawl_comments")
def crawl_comments_task(run_id: int, platform: str, target: str, max_comments: int) -> dict:
    return asyncio.run(_crawl_comments_async(run_id, platform, target, max_comments))
