from __future__ import annotations

import argparse
import asyncio
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from app.core.config import settings


def _load_dataset(path: Path) -> list[dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise ValueError("dataset must be a list")
    return data


def _matches_expectation(candidate: dict[str, Any], expect: dict[str, Any]) -> bool:
    if "document_id" in expect and candidate.get("document_id") != expect["document_id"]:
        return False
    if "asset_id" in expect and candidate.get("asset_id") != expect["asset_id"]:
        return False
    if "chunk_id" in expect and candidate.get("chunk_id") != expect["chunk_id"]:
        return False
    if "source_contains" in expect:
        source = str(candidate.get("source") or "")
        if str(expect["source_contains"]) not in source:
            return False
    return True


def _print_missing_dependency_help(exc: ModuleNotFoundError) -> None:
    package = exc.name or "unknown-package"
    print(f"[eval] Missing dependency: {package}")
    print("[eval] Install backend deps: cd backend && pip install -r requirements.txt")
    print(f"[eval] Quick install: pip install {package}")
    print("[eval] Stable path: docker compose -f infra/docker-compose.yml up --build")
    print(
        "[eval] Run in container: docker compose -f infra/docker-compose.yml exec backend python -m app.eval.run_eval --k 5"
    )


def _load_runtime_or_raise() -> dict[str, Any]:
    try:
        from sqlalchemy import delete, select

        from app.db.session import AsyncSessionLocal
        from app.models import Chunk, ChunkEmbedding, Document
        from app.services.embeddings import embed_text, embed_text_with_provider
        from app.services.rag import retrieve_top_k
    except ModuleNotFoundError as exc:
        _print_missing_dependency_help(exc)
        raise

    return {
        "delete": delete,
        "select": select,
        "AsyncSessionLocal": AsyncSessionLocal,
        "Chunk": Chunk,
        "ChunkEmbedding": ChunkEmbedding,
        "Document": Document,
        "embed_text": embed_text,
        "embed_text_with_provider": embed_text_with_provider,
        "retrieve_top_k": retrieve_top_k,
    }


async def _rebuild_eval_corpus(dataset: list[dict[str, Any]], runtime: dict[str, Any]) -> str:
    delete = runtime["delete"]
    select = runtime["select"]
    AsyncSessionLocal = runtime["AsyncSessionLocal"]
    Chunk = runtime["Chunk"]
    ChunkEmbedding = runtime["ChunkEmbedding"]
    Document = runtime["Document"]
    embed_text = runtime["embed_text"]
    embed_text_with_provider = runtime["embed_text_with_provider"]

    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in dataset:
        grouped[str(item["expect"]["source_contains"])].append(item)

    async with AsyncSessionLocal() as db:
        existing_ids = (
            await db.execute(select(Document.id).where(Document.source.like("eval:miniset:%")))
        ).scalars().all()
        if existing_ids:
            chunk_ids = (
                await db.execute(select(Chunk.id).where(Chunk.document_id.in_(existing_ids)))
            ).scalars().all()
            if chunk_ids:
                await db.execute(delete(ChunkEmbedding).where(ChunkEmbedding.chunk_id.in_(chunk_ids)))
            await db.execute(delete(Chunk).where(Chunk.document_id.in_(existing_ids)))
            await db.execute(delete(Document).where(Document.id.in_(existing_ids)))

        effective_provider = "hash"
        for source, items in grouped.items():
            doc = Document(title=f"RAG Eval {source}", source=source, status="indexed")
            db.add(doc)
            await db.flush()

            for idx, item in enumerate(items):
                text = str(item["query"])
                chunk = Chunk(
                    document_id=doc.id,
                    asset_id=None,
                    chunk_index=idx,
                    text=text,
                    embedding=embed_text(text, provider="hash"),
                )
                db.add(chunk)
                await db.flush()

                if settings.embedding_provider.strip().lower() == "openai":
                    vector, provider_used = embed_text_with_provider(text, provider="openai")
                    if provider_used == "openai":
                        effective_provider = "openai"
                        db.add(
                            ChunkEmbedding(
                                chunk_id=chunk.id,
                                provider="openai",
                                dimensions=settings.embedding_openai_dimensions,
                                embedding=vector,
                            )
                        )

        await db.commit()
    return effective_provider


async def run_eval(k: int, dataset_path: Path) -> dict[str, Any]:
    runtime = _load_runtime_or_raise()
    AsyncSessionLocal = runtime["AsyncSessionLocal"]
    retrieve_top_k = runtime["retrieve_top_k"]

    dataset = _load_dataset(dataset_path)
    effective_provider = await _rebuild_eval_corpus(dataset, runtime)

    total = len(dataset)
    top1_hits = 0
    topk_hits = 0
    failures: list[dict[str, Any]] = []

    async with AsyncSessionLocal() as db:
        for idx, item in enumerate(dataset):
            query = str(item["query"])
            expect = dict(item["expect"])
            candidates = await retrieve_top_k(db, conversation_id=900000 + idx, query=query, k=k)

            top1_ok = bool(candidates) and _matches_expectation(candidates[0], expect)
            topk_ok = any(_matches_expectation(candidate, expect) for candidate in candidates)
            if top1_ok:
                top1_hits += 1
            if topk_ok:
                topk_hits += 1
            else:
                failures.append(
                    {
                        "id": item.get("id"),
                        "query": query,
                        "expect": expect,
                        "candidates": [
                            {
                                "rank": rank + 1,
                                "source": candidate.get("source"),
                                "document_id": candidate.get("document_id"),
                                "score": candidate.get("score"),
                                "strategy": (candidate.get("provider") or {}).get("strategy"),
                            }
                            for rank, candidate in enumerate(candidates)
                        ],
                    }
                )

        await db.commit()

    top1_rate = (top1_hits / total) * 100 if total else 0
    topk_rate = (topk_hits / total) * 100 if total else 0
    return {
        "total": total,
        "k": k,
        "configured_provider": settings.embedding_provider,
        "effective_provider": effective_provider,
        "top1_hits": top1_hits,
        "topk_hits": topk_hits,
        "top1_rate": round(top1_rate, 2),
        "topk_rate": round(topk_rate, 2),
        "failures": failures,
    }


async def _async_main(args: argparse.Namespace) -> int:
    result = await run_eval(k=args.k, dataset_path=Path(args.dataset))

    print("=== RAG Eval Miniset ===")
    print(f"dataset={args.dataset}")
    print(f"samples={result['total']}")
    print(
        f"provider=config:{result['configured_provider']} effective:{result['effective_provider']}"
    )
    if result["configured_provider"].strip().lower() == "openai" and result["effective_provider"] != "openai":
        print("note=openai configured but unavailable, fallback=hash")
    print(
        f"top1={result['top1_hits']}/{result['total']} ({result['top1_rate']}%)"
    )
    print(
        f"top{result['k']}={result['topk_hits']}/{result['total']} ({result['topk_rate']}%)"
    )

    failures = result["failures"]
    print(f"failures={len(failures)}")
    if failures:
        for case in failures[:10]:
            print(f"- id={case['id']} query={case['query']}")
            for candidate in case["candidates"][: result["k"]]:
                print(
                    "  "
                    + f"rank={candidate['rank']} source={candidate['source']} "
                    + f"doc={candidate['document_id']} score={candidate['score']} strategy={candidate['strategy']}"
                )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Run minimal RAG evaluation set")
    parser.add_argument("--k", type=int, default=5, help="Top-k for hit evaluation")
    parser.add_argument(
        "--dataset",
        type=str,
        default=str(Path(__file__).with_name("miniset.json")),
        help="Path to evaluation dataset JSON",
    )
    args = parser.parse_args()
    try:
        return asyncio.run(_async_main(args))
    except ModuleNotFoundError:
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
