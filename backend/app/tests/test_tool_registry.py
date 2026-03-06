import asyncio
import sys
import types
from datetime import datetime, timezone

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


from app.models import Event, Meeting, ToolCallLog  # noqa: E402
from app.services.tool_registry import execute_tool  # noqa: E402


class _FakeScalarResult:
    def __init__(self, value):
        self._value = value

    def scalar_one_or_none(self):
        return self._value


class _FakeDB:
    def __init__(self):
        self.meetings = []
        self.tool_call_logs = []
        self.events = []
        self._meeting_id = 1
        self._tool_call_log_id = 1
        self._event_id = 1

    def add(self, obj):
        if isinstance(obj, Meeting):
            self.meetings.append(obj)
        elif isinstance(obj, ToolCallLog):
            self.tool_call_logs.append(obj)
        elif isinstance(obj, Event):
            self.events.append(obj)

    async def flush(self):
        for item in self.meetings:
            if item.id is None:
                item.id = self._meeting_id
                self._meeting_id += 1
            if item.created_at is None:
                item.created_at = datetime.now(timezone.utc)
        for item in self.tool_call_logs:
            if item.id is None:
                item.id = self._tool_call_log_id
                self._tool_call_log_id += 1
            if item.created_at is None:
                item.created_at = datetime.now(timezone.utc)
        for item in self.events:
            if item.id is None:
                item.id = self._event_id
                self._event_id += 1
            if item.created_at is None:
                item.created_at = datetime.now(timezone.utc)

    async def execute(self, query):
        params = query.compile().params
        contact = params.get("contact_1")
        start_time = params.get("start_time_1")
        status = params.get("status_1")
        conversation_id = params.get("conversation_id_1")
        lead_id = params.get("lead_id_1")

        candidates = [
            item
            for item in self.meetings
            if item.contact == contact and item.start_time == start_time and item.status == status
        ]
        if conversation_id is not None:
            candidates = [item for item in candidates if item.conversation_id == conversation_id]
        elif lead_id is not None:
            candidates = [item for item in candidates if item.lead_id == lead_id]

        candidates = sorted(candidates, key=lambda item: item.id or 0, reverse=True)
        return _FakeScalarResult(candidates[0] if candidates else None)


def test_calc_quote_tool_works_and_logs():
    db = _FakeDB()
    result = asyncio.run(
        execute_tool(
            "calc_quote",
            {"plan": "growth", "seats": 2, "discount": 0.1},
            db=db,
            context={"conversation_id": 1, "message_id": 2},
        )
    )

    assert result.tool_name == "calc_quote"
    assert result.output["total"] > 0
    assert result.output["success"] is True
    assert "elapsed_ms" in result.output
    assert len(db.tool_call_logs) == 1
    assert db.tool_call_logs[0].status == "ok"


def test_schedule_meeting_is_idempotent_and_audited():
    db = _FakeDB()
    context = {"conversation_id": 77, "lead_id": 11, "message_id": 9}
    payload = {"lead_email": "lead@example.com", "slot": "2026-02-16T10:00:00Z", "title": "Demo"}

    first = asyncio.run(execute_tool("schedule_meeting", payload, db=db, context=context))
    second = asyncio.run(execute_tool("schedule_meeting", payload, db=db, context=context))

    assert first.output["success"] is True
    assert second.output["success"] is True
    assert second.output["already_created"] is True
    assert len(db.meetings) == 1
    assert len(db.events) == 1
    assert len(db.tool_call_logs) == 2
    assert all("elapsed_ms" in log.output_json for log in db.tool_call_logs)
    assert all(log.output_json.get("success") is True for log in db.tool_call_logs)


def test_schedule_meeting_failure_returns_structured_error_and_logs():
    db = _FakeDB()
    result = asyncio.run(
        execute_tool(
            "schedule_meeting",
            {"lead_email": "lead@example.com", "slot": "not-a-date"},
            db=db,
            context={"conversation_id": 88, "lead_id": 22, "message_id": 3},
        )
    )

    assert result.output["success"] is False
    assert result.output["error_code"] == "INVALID_TOOL_INPUT"
    assert "message" in result.output
    assert len(db.meetings) == 0
    assert len(db.tool_call_logs) == 1
    assert db.tool_call_logs[0].status == "error"
    assert db.tool_call_logs[0].output_json["error_code"] == "INVALID_TOOL_INPUT"
