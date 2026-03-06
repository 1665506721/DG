import asyncio
import sys
import types
from types import SimpleNamespace

from sqlalchemy.types import UserDefinedType


class _Vector(UserDefinedType):
    def __init__(self, *args, **kwargs):
        super().__init__()
        self.args = args
        self.kwargs = kwargs

    def get_col_spec(self, **_kwargs):
        return "VECTOR"


if "pgvector" not in sys.modules:
    pgvector_module = types.ModuleType("pgvector")
    pgvector_sqlalchemy_module = types.ModuleType("pgvector.sqlalchemy")
    pgvector_sqlalchemy_module.Vector = _Vector
    pgvector_module.sqlalchemy = pgvector_sqlalchemy_module
    sys.modules["pgvector"] = pgvector_module
    sys.modules["pgvector.sqlalchemy"] = pgvector_sqlalchemy_module

if "app.db.session" not in sys.modules:
    db_session_module = types.ModuleType("app.db.session")

    async def _fake_get_db():
        if False:
            yield None

    db_session_module.get_db = _fake_get_db
    sys.modules["app.db.session"] = db_session_module


from app.api import conversations, qa_logs  # noqa: E402


class _FakeExecResult:
    def __init__(self, items):
        self._items = items

    def scalars(self):
        return self

    def all(self):
        return self._items

    def scalar_one_or_none(self):
        return self._items[0] if self._items else None


class _FakeDBForQALogs:
    def __init__(self, audit_rows):
        self._audit_rows = audit_rows

    async def execute(self, _stmt):
        return _FakeExecResult(self._audit_rows)


class _FakeDBForConversation:
    def __init__(self, conversation_obj, latest_audit_obj):
        self._conversation_obj = conversation_obj
        self._latest_audit_obj = latest_audit_obj

    async def get(self, model, _id):
        if model.__name__ == "Conversation":
            return self._conversation_obj
        return None

    async def execute(self, _stmt):
        return _FakeExecResult([self._latest_audit_obj] if self._latest_audit_obj else [])


def _sample_retrieval():
    return {
        "sources": [
            {
                "chunk_id": 1,
                "document_id": 10,
                "asset_id": 20,
                "source": "manual",
                "score": 0.88,
                "snippet": "evidence snippet",
                "text": "full evidence text",
                "provider": {
                    "query_embedding_provider": "hash",
                    "ranking_embedding_provider": "hash",
                    "strategy": "hash_vector_search",
                },
            }
        ]
    }


def test_qa_logs_and_conversation_replay_use_same_retrieval_shape(monkeypatch):
    retrieval_payload = _sample_retrieval()
    audit_obj = SimpleNamespace(
        id=99,
        conversation_id=1,
        lead_id=2,
        assistant_message="assistant output",
        retrieval_json=retrieval_payload,
        routing_json={},
        tool_calls_json={},
        qa_json={},
        decision_json={},
        analyst_json={},
        user_message="hello",
        created_at=SimpleNamespace(isoformat=lambda: "2026-02-23T00:00:00Z"),
    )

    qa_db = _FakeDBForQALogs([audit_obj])
    qa_items = asyncio.run(qa_logs.list_audit_logs(db=qa_db))
    qa_retrieval = qa_items[0]["retrieval"]
    assert qa_retrieval["sources"][0]["provider"]["strategy"] == "hash_vector_search"

    async def _fake_list_recent_messages(_db, _conversation_id):
        return [{"id": 1, "role": "assistant", "content": "x", "created_at": "2026-02-23T00:00:00Z", "decision_json": None}]

    monkeypatch.setattr(conversations, "list_recent_messages", _fake_list_recent_messages)
    conv_db = _FakeDBForConversation(
        conversation_obj=SimpleNamespace(id=1, lead_id=2, status="open", assigned_to=None, handoff_reason=None),
        latest_audit_obj=audit_obj,
    )
    conv_detail = asyncio.run(conversations.get_conversation(conversation_id=1, db=conv_db))
    conv_retrieval = conv_detail["retrieval"]
    assert conv_retrieval["sources"][0]["provider"]["strategy"] == "hash_vector_search"
    assert conv_retrieval == qa_retrieval
