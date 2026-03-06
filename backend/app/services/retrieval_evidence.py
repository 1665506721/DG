from __future__ import annotations


def build_retrieval_evidence(
    *,
    chunk_id: int,
    document_id: int,
    asset_id: int | None,
    document_source: str | None,
    text: str,
    score: float,
    query_provider: str,
    ranking_provider: str,
    strategy: str,
    requested_provider: str | None = None,
    requested_model: str | None = None,
    fallback_reason: str | None = None,
) -> dict:
    return {
        "chunk_id": chunk_id,
        "document_id": document_id,
        "asset_id": asset_id,
        "source": document_source or "unknown",
        "score": score,
        "snippet": text[:240],
        "text": text,
        "provider": {
            "query_embedding_provider": query_provider,
            "ranking_embedding_provider": ranking_provider,
            "strategy": strategy,
            "requested_embedding_provider": requested_provider,
            "requested_embedding_model": requested_model,
            "fallback_reason": fallback_reason,
        },
    }
