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


from app.api import conversations  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.models import Meeting  # noqa: E402
from app.schemas import ReplayTurnRequest  # noqa: E402


class _FakeScalarResult:
    def __init__(self, value):
        self._value = value

    def scalar_one_or_none(self):
        return self._value


class _ReplayDB:
    def __init__(self):
        self._conversation = SimpleNamespace(id=1, lead_id=10, status="open")
        self._lead = SimpleNamespace(id=10, stage="qualify", email="lead@example.com", score=20)
        self.meetings: list[Meeting] = []
        self.added = []
        self.rolled_back = False

    async def get(self, model, obj_id):
        if model.__name__ == "Conversation" and obj_id == 1:
            return self._conversation
        if model.__name__ == "Lead" and obj_id == 10:
            return self._lead
        return None

    async def execute(self, query):
        if "FROM meetings" in str(query):
            params = query.compile().params
            contact = params.get("contact_1")
            start_time = params.get("start_time_1")
            status = params.get("status_1")
            conversation_id = params.get("conversation_id_1")
            lead_id = params.get("lead_id_1")

            rows = [m for m in self.meetings if m.contact == contact and m.start_time == start_time and m.status == status]
            if conversation_id is not None:
                rows = [m for m in rows if m.conversation_id == conversation_id]
            elif lead_id is not None:
                rows = [m for m in rows if m.lead_id == lead_id]
            rows = sorted(rows, key=lambda m: m.id or 0, reverse=True)
            return _FakeScalarResult(rows[0] if rows else None)
        return _FakeScalarResult(None)

    def add(self, obj):
        self.added.append(obj)
        if isinstance(obj, Meeting):
            self.meetings.append(obj)

    async def flush(self):
        return None

    async def rollback(self):
        self.rolled_back = True


def test_replay_dry_run_blocks_meeting_side_effects_and_asks_for_missing_slot(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "")
    monkeypatch.setattr(settings, "model_provider", "openai")

    db = _ReplayDB()
    payload = ReplayTurnRequest(user_message="Can we schedule a demo this week?", dry_run=True)

    response = asyncio.run(conversations.replay_turn(conversation_id=1, payload=payload, db=db))

    assert response["replay"] is True
    assert response["replay_meta"]["dry_run"] is True
    assert response["replay_meta"]["side_effects_blocked"] is True
    assert response["tool_calls"]["calls"] == []
    assert response["decision"]["next_action"] == "ask_question"
    assert "slot" in response["decision"]["missing_fields"]
    assert len(db.meetings) == 0
    assert db.rolled_back is True
