import asyncio
import json
import sys
import types
from types import SimpleNamespace

from sqlalchemy.types import UserDefinedType
from starlette.requests import Request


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


from app.api import widget  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.schemas import WidgetMessageRequest  # noqa: E402
from app.services.widget_rate_limiter import reset_widget_rate_limiter  # noqa: E402


class _FakeDB:
    def __init__(self):
        self._conversation = SimpleNamespace(id=1, lead_id=10, status="open")
        self._lead = SimpleNamespace(id=10, visitor_id="visitor-1")
        self.rate_limited_events = []
        self.system_rate_limited_events = []

    async def get(self, model, _id):
        if model.__name__ == "Conversation":
            return self._conversation
        if model.__name__ == "Lead":
            return self._lead
        return None

    def add(self, obj):
        if obj.__class__.__name__ == "Event" and getattr(obj, "event_type", None) == "rate_limited":
            self.rate_limited_events.append(obj)
        if obj.__class__.__name__ == "SystemEvent" and getattr(obj, "event_type", None) == "rate_limited":
            self.system_rate_limited_events.append(obj)

    async def commit(self):
        return None


def _build_request(path: str = "/api/widget/conversations/1/messages", method: str = "POST") -> Request:
    scope = {
        "type": "http",
        "method": method,
        "path": path,
        "headers": [(b"x-forwarded-for", b"203.0.113.10")],
        "client": ("127.0.0.1", 50000),
        "scheme": "http",
        "server": ("testserver", 80),
        "query_string": b"",
    }
    return Request(scope)


def test_widget_message_rate_limit_returns_429_and_writes_event(monkeypatch):
    reset_widget_rate_limiter()
    monkeypatch.setattr(settings, "widget_rate_limit_enabled", True)
    monkeypatch.setattr(settings, "widget_rate_limit_visitor_per_min", 1)
    monkeypatch.setattr(settings, "widget_rate_limit_ip_per_min", 10)

    async def _fake_process_turn(_db, conversation_id=None, user_message=None):
        return SimpleNamespace(
            message_to_user="ok",
            decision=SimpleNamespace(model_dump=lambda: {"schema_version": "1", "message_to_user": "ok"}),
        )

    monkeypatch.setattr(widget, "process_turn", _fake_process_turn)

    db = _FakeDB()
    payload = WidgetMessageRequest(content="hello")
    request = _build_request()

    first = asyncio.run(widget.widget_send_message(1, payload, request, db))
    assert isinstance(first, dict)
    assert first["message"] == "ok"

    second = asyncio.run(widget.widget_send_message(1, payload, request, db))
    assert second.status_code == 429
    body = json.loads(second.body.decode("utf-8"))
    assert body["error_code"] == "RATE_LIMITED"
    assert isinstance(body["retry_after_seconds"], int)
    assert len(db.rate_limited_events) == 1
    event = db.rate_limited_events[0]
    assert event.event_type == "rate_limited"
    assert event.lead_id != 0
    assert event.conversation_id != 0
    assert event.payload["visitor_id"] == "visitor-1"
    assert event.payload["path"] == "/api/widget/conversations/1/messages"
    assert "limit_policy" in event.payload
    assert isinstance(event.payload["retry_after_seconds"], int)


def test_rate_limit_without_business_context_logs_and_skips_event(monkeypatch, caplog):
    reset_widget_rate_limiter()
    caplog.set_level("WARNING", logger="app.api.widget")
    monkeypatch.setattr(settings, "widget_rate_limit_enabled", True)
    monkeypatch.setattr(settings, "widget_rate_limit_visitor_per_min", 1)
    monkeypatch.setattr(settings, "widget_rate_limit_ip_per_min", 1)

    db = _FakeDB()
    request = _build_request(path="/api/widget/sessions")

    first = asyncio.run(widget._enforce_rate_limit(request, db, visitor_id="visitor-anon"))
    assert first is None

    second = asyncio.run(widget._enforce_rate_limit(request, db, visitor_id="visitor-anon"))
    assert second is not None
    assert second.status_code == 429
    assert len(db.rate_limited_events) == 0
    assert len(db.system_rate_limited_events) == 1
    system_event = db.system_rate_limited_events[0]
    assert system_event.event_type == "rate_limited"
    assert system_event.payload["path"] == "/api/widget/sessions"
    assert "limit_policy" in system_event.payload
    assert isinstance(system_event.payload["retry_after_seconds"], int)
    assert "event_type=rate_limited payload=" in caplog.text
