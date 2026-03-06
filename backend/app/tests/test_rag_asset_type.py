"""Tests for asset_type filtering in RAG retrieval."""
from __future__ import annotations

import asyncio
from types import SimpleNamespace

from app.services import rag
from app.services.rag import retrieve_top_k


class _FakeDB:
    def __init__(self):
        self.added = []
        self.flush_count = 0

    def add(self, obj):
        self.added.append(obj)

    async def flush(self):
        self.flush_count += 1
        return None


def test_rag_asset_type_filtering(monkeypatch):
    async def _fake_retrieve_hash_hits(_db, *, query_embedding, k, exclude_chunk_ids=None, asset_type=None):
        del query_embedding, k, exclude_chunk_ids
        if asset_type == "objection_handling":
            return [{
                "chunk": SimpleNamespace(id=11, document_id=101, asset_id=201, text="Objection handling content"),
                "document_source": "test",
                "score": 0.91,
            }]
        if asset_type == "faq":
            return [{
                "chunk": SimpleNamespace(id=12, document_id=102, asset_id=202, text="General faq content"),
                "document_source": "test",
                "score": 0.89,
            }]
        return [
            {
                "chunk": SimpleNamespace(id=11, document_id=101, asset_id=201, text="Objection handling content"),
                "document_source": "test",
                "score": 0.91,
            },
            {
                "chunk": SimpleNamespace(id=12, document_id=102, asset_id=202, text="General faq content"),
                "document_source": "test",
                "score": 0.89,
            },
        ]

    monkeypatch.setattr(rag, "embed_text", lambda *_args, **_kwargs: [0.1, 0.2, 0.3])
    monkeypatch.setattr(rag, "_retrieve_hash_hits", _fake_retrieve_hash_hits)

    db = _FakeDB()
    objection_results = asyncio.run(retrieve_top_k(db, conversation_id=999, query="content", asset_type="objection_handling", k=1))
    assert len(objection_results) == 1
    assert objection_results[0]["asset_id"] == 201
    assert "Objection" in objection_results[0]["text"]

    faq_results = asyncio.run(retrieve_top_k(db, conversation_id=999, query="content", asset_type="faq", k=1))
    assert len(faq_results) == 1
    assert faq_results[0]["asset_id"] == 202
    assert "General" in faq_results[0]["text"]

    all_results = asyncio.run(retrieve_top_k(db, conversation_id=999, query="content", asset_type=None, k=2))
    assert len(all_results) == 2
    assert db.flush_count == 3
    assert len(db.added) == 4
