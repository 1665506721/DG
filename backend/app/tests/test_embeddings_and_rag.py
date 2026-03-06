from app.core.config import settings
from app.services.embeddings import embed_text_with_provider
from app.services.retrieval_evidence import build_retrieval_evidence


def test_embedding_provider_openai_without_key_falls_back_to_hash(monkeypatch):
    monkeypatch.setattr(settings, "embedding_provider", "openai")
    monkeypatch.setattr(settings, "openai_api_key", "")

    vector, provider = embed_text_with_provider("hello world", provider="openai")
    assert provider == "hash"
    assert len(vector) == settings.embedding_dimensions


def test_retrieve_top_k_evidence_shape_fields():
    hit = build_retrieval_evidence(
        chunk_id=1,
        document_id=10,
        asset_id=20,
        document_source="manual",
        text="This is a test chunk for retrieval evidence structure.",
        score=0.8,
        query_provider="hash",
        ranking_provider="hash",
        strategy="hash_vector_search",
        requested_provider="openai",
        requested_model="text-embedding-v4",
        fallback_reason="embedding_api_key_missing",
    )
    assert hit["chunk_id"] == 1
    assert hit["document_id"] == 10
    assert hit["asset_id"] == 20
    assert hit["source"] == "manual"
    assert "score" in hit
    assert "snippet" in hit
    assert "provider" in hit
    assert hit["provider"]["query_embedding_provider"] == "hash"
    assert hit["provider"]["ranking_embedding_provider"] == "hash"
    assert hit["provider"]["requested_embedding_provider"] == "openai"
    assert hit["provider"]["requested_embedding_model"] == "text-embedding-v4"
    assert hit["provider"]["fallback_reason"] == "embedding_api_key_missing"
