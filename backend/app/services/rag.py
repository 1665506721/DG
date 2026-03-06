from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models import Asset, Chunk, ChunkEmbedding, Document, RetrievalLog
from app.services.embeddings import embed_text, embed_text_with_provider
from app.services.retrieval_evidence import build_retrieval_evidence
from app.services.system_events import append_system_event


async def _retrieve_hash_hits(
    db: AsyncSession,
    *,
    query_embedding: list[float],
    k: int,
    exclude_chunk_ids: set[int] | None = None,
    asset_type: str | None = None,
) -> list[dict]:
    distance = Chunk.embedding.cosine_distance(query_embedding)
    stmt = (
        select(Chunk, Document.source, distance.label("distance"))
        .join(Document, Document.id == Chunk.document_id, isouter=True)
        .join(Asset, Asset.id == Chunk.asset_id, isouter=True)
        .order_by(distance)
        .limit(k)
    )
    if asset_type:
        stmt = stmt.where(Asset.asset_type == asset_type)
    if exclude_chunk_ids:
        stmt = stmt.where(~Chunk.id.in_(exclude_chunk_ids))

    rows = await db.execute(stmt)
    return [
        {
            "chunk": chunk,
            "document_source": document_source,
            "score": float(1 - item_distance),
        }
        for chunk, document_source, item_distance in rows.all()
    ]


async def _retrieve_openai_hits(
    db: AsyncSession,
    *,
    query_embedding: list[float],
    k: int,
    exclude_chunk_ids: set[int] | None = None,
    asset_type: str | None = None,
) -> list[dict]:
    distance = ChunkEmbedding.embedding.cosine_distance(query_embedding)
    stmt = (
        select(Chunk, Document.source, distance.label("distance"))
        .join(ChunkEmbedding, ChunkEmbedding.chunk_id == Chunk.id)
        .join(Document, Document.id == Chunk.document_id, isouter=True)
        .join(Asset, Asset.id == Chunk.asset_id, isouter=True)
        .where(ChunkEmbedding.provider == "openai")
        .order_by(distance)
        .limit(k)
    )
    if asset_type:
        stmt = stmt.where(Asset.asset_type == asset_type)
    if exclude_chunk_ids:
        stmt = stmt.where(~Chunk.id.in_(exclude_chunk_ids))

    rows = await db.execute(stmt)
    return [
        {
            "chunk": chunk,
            "document_source": document_source,
            "score": float(1 - item_distance),
        }
        for chunk, document_source, item_distance in rows.all()
    ]


async def retrieve_top_k(
    db: AsyncSession,
    conversation_id: int,
    query: str,
    k: int = 3,
    embedding_provider: str | None = None,
    embedding_model: str | None = None,
    llm_api_key: str | None = None,
    llm_api_base: str | None = None,
    asset_type: str | None = None,
) -> list[dict]:
    hash_query_embedding = embed_text(query, provider="hash")
    results: list[dict] = []
    seen_chunk_ids: set[int] = set()

    active_provider = (embedding_provider or settings.embedding_provider).strip().lower()
    requested_model = embedding_model or settings.openai_embedding_model
    if active_provider == "openai":
        openai_query_embedding, query_provider = embed_text_with_provider(
            query,
            provider="openai",
            openai_api_key=llm_api_key,
            openai_embedding_model=embedding_model,
            openai_api_base=llm_api_base,
        )
        if query_provider == "openai":
            openai_hits = await _retrieve_openai_hits(
                db, query_embedding=openai_query_embedding, k=k, asset_type=asset_type
            )
            for hit in openai_hits:
                chunk = hit["chunk"]
                results.append(
                    build_retrieval_evidence(
                        chunk_id=chunk.id,
                        document_id=chunk.document_id,
                        asset_id=chunk.asset_id,
                        document_source=hit["document_source"],
                        text=chunk.text,
                        score=hit["score"],
                        query_provider="openai",
                        ranking_provider="openai",
                        strategy="openai_vector_search",
                        requested_provider=active_provider,
                        requested_model=requested_model,
                        )
                )
                seen_chunk_ids.add(chunk.id)

            if len(results) < k:
                fallback_hits = await _retrieve_hash_hits(
                    db,
                    query_embedding=hash_query_embedding,
                    k=k - len(results),
                    exclude_chunk_ids=seen_chunk_ids,
                    asset_type=asset_type,
                )
                for hit in fallback_hits:
                    chunk = hit["chunk"]
                    results.append(
                        build_retrieval_evidence(
                            chunk_id=chunk.id,
                            document_id=chunk.document_id,
                            asset_id=chunk.asset_id,
                            document_source=hit["document_source"],
                            text=chunk.text,
                            score=hit["score"],
                            query_provider="openai",
                            ranking_provider="hash",
                            strategy="hash_backfill_for_missing_openai_embeddings",
                            requested_provider=active_provider,
                            requested_model=requested_model,
                            fallback_reason="missing_openai_chunk_embeddings",
                        )
                    )
                    seen_chunk_ids.add(chunk.id)
        else:
            fallback_reason = "embedding_api_key_missing" if not (llm_api_key or "").strip() else "embedding_provider_failed"
            hash_hits = await _retrieve_hash_hits(
                db, query_embedding=hash_query_embedding, k=k, asset_type=asset_type
            )
            for hit in hash_hits:
                chunk = hit["chunk"]
                results.append(
                    build_retrieval_evidence(
                        chunk_id=chunk.id,
                        document_id=chunk.document_id,
                        asset_id=chunk.asset_id,
                        document_source=hit["document_source"],
                        text=chunk.text,
                        score=hit["score"],
                        query_provider="hash",
                        ranking_provider="hash",
                        strategy="hash_vector_search_fallback",
                        requested_provider=active_provider,
                        requested_model=requested_model,
                        fallback_reason=fallback_reason,
                    )
                )
                seen_chunk_ids.add(chunk.id)
    else:
        hash_hits = await _retrieve_hash_hits(
            db, query_embedding=hash_query_embedding, k=k, asset_type=asset_type
        )
        for hit in hash_hits:
            chunk = hit["chunk"]
            results.append(
                build_retrieval_evidence(
                    chunk_id=chunk.id,
                    document_id=chunk.document_id,
                    asset_id=chunk.asset_id,
                    document_source=hit["document_source"],
                    text=chunk.text,
                    score=hit["score"],
                    query_provider="hash",
                    ranking_provider="hash",
                    strategy="hash_vector_search",
                    requested_provider=active_provider,
                    requested_model=requested_model,
                )
            )
            seen_chunk_ids.add(chunk.id)

    for result in results:
        db.add(
            RetrievalLog(
                conversation_id=conversation_id,
                chunk_id=result["chunk_id"],
                score=result["score"],
            )
        )

    if results:
        provider_block = dict((results[0] or {}).get("provider") or {})
        fallback_reason = provider_block.get("fallback_reason")
        if fallback_reason:
            await append_system_event(
                db,
                event_type="retrieval.fallback",
                payload={
                    "conversation_id": conversation_id,
                    "requested_provider": provider_block.get("requested_embedding_provider"),
                    "requested_model": provider_block.get("requested_embedding_model"),
                    "query_provider": provider_block.get("query_embedding_provider"),
                    "ranking_provider": provider_block.get("ranking_embedding_provider"),
                    "strategy": provider_block.get("strategy"),
                    "fallback_reason": fallback_reason,
                    "asset_type": asset_type,
                },
            )

    await db.flush()
    return results
