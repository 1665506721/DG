from __future__ import annotations


def _normalize_provider(provider_payload) -> dict:
    provider = provider_payload if isinstance(provider_payload, dict) else {}
    return {
        "query_embedding_provider": str(provider.get("query_embedding_provider") or "unknown"),
        "ranking_embedding_provider": str(provider.get("ranking_embedding_provider") or "unknown"),
        "strategy": str(provider.get("strategy") or "unknown"),
        "requested_embedding_provider": provider.get("requested_embedding_provider"),
        "requested_embedding_model": provider.get("requested_embedding_model"),
        "fallback_reason": provider.get("fallback_reason"),
    }


def normalize_retrieval_evidence(payload) -> dict:
    if not isinstance(payload, dict):
        return {"sources": []}

    raw_sources = payload.get("sources")
    if not isinstance(raw_sources, list):
        return {"sources": []}

    normalized_sources = []
    for item in raw_sources:
        if not isinstance(item, dict):
            continue
        normalized_sources.append(
            {
                "chunk_id": item.get("chunk_id"),
                "document_id": item.get("document_id"),
                "asset_id": item.get("asset_id"),
                "source": item.get("source"),
                "score": item.get("score"),
                "snippet": item.get("snippet"),
                "text": item.get("text"),
                "provider": _normalize_provider(item.get("provider")),
            }
        )

    return {"sources": normalized_sources}
