import asyncio
import json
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


from app.agents.runtime import AgentTurnResult  # noqa: E402
from app.api import conversations  # noqa: E402
from app.schemas import DecisionModel  # noqa: E402
from app.services import chat_turn  # noqa: E402


class _FakeDB:
    def __init__(self):
        self._conversation = SimpleNamespace(id=1, lead_id=10, status="open")
        self._lead = SimpleNamespace(id=10, stage="qualify", score=20)
        self.added = []

    async def get(self, model, _id):
        if model.__name__ == "Conversation":
            return self._conversation
        if model.__name__ == "Lead":
            return self._lead
        return None

    def add(self, obj):
        self.added.append(obj)

    async def flush(self):
        return None

    async def commit(self):
        return None

    async def rollback(self):
        return None


def _parse_sse_events(raw: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    blocks = [block for block in raw.split("\n\n") if block.strip()]
    for block in blocks:
        event_name = None
        data = None
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                data = line.split(":", 1)[1].strip()
        if event_name is None or data is None:
            continue
        events.append((event_name, json.loads(data)))
    return events


async def _collect_stream(response) -> str:
    parts = []
    async for chunk in response.body_iterator:
        if isinstance(chunk, bytes):
            parts.append(chunk.decode("utf-8"))
        else:
            parts.append(chunk)
    return "".join(parts)


def test_conversation_stream_emits_chunk_then_decision_then_done(monkeypatch):
    async def _fake_run_agent_turn(
        _db,
        conversation_id=None,
        lead=None,
        user_message=None,
        stream_callback=None,
        dry_run=False,
    ):
        for piece in ["Hello ", "this is ", "a streaming response."]:
            if stream_callback:
                await stream_callback(piece)

        decision = DecisionModel(
            stage="qualify",
            intent="schedule",
            confidence=0.9,
            missing_fields=["timeline"],
            next_action="tool_call",
            tool_calls=[],
            risk_flags=[],
            predicted_needs=["human_assurance"],
            next_best_action="book_demo",
            win_probability=0.72,
            message_to_user="Hello this is a streaming response.",
        )
        return AgentTurnResult(
            message_to_user=decision.message_to_user,
            decision=decision,
            routing={"nodes": ["supervisor", "sales:rule_fallback"]},
            retrieval={"sources": []},
            retrieval_meta={},
            tool_calls=[],
            qa={"decision": "approve"},
            analyst={},
            sales_provider="rule_fallback",
            stream_strategy="simulated_stream",
            agent_models={"sales": "gpt-4o-mini"},
            agent_model_fallbacks={"sales": "qwen-plus-latest"},
            agent_runs={
                "sales": {
                    "provider": "rule_fallback",
                    "model_used": None,
                    "fallback_model": "qwen-plus-latest",
                    "fallback_reason": "missing_llm_credentials",
                }
            },
        )

    async def _fake_automations(*args, **kwargs):
        return []

    monkeypatch.setattr(chat_turn, "run_agent_turn", _fake_run_agent_turn)
    monkeypatch.setattr(chat_turn, "evaluate_automations", _fake_automations)

    db = _FakeDB()
    response = asyncio.run(conversations.stream_assistant_reply(conversation_id=1, message="Need demo", db=db))
    raw = asyncio.run(_collect_stream(response))
    events = _parse_sse_events(raw)

    assert len(events) >= 4
    event_names = [name for name, _ in events]
    assert event_names[-2:] == ["decision", "done"]
    assert all(name == "chunk" for name in event_names[:-2])
    assert len(event_names[:-2]) >= 2

    decision_payload = events[-2][1]
    assert decision_payload["message_to_user"] == "Hello this is a streaming response."
    assert decision_payload["_meta"]["provider"] == "rule_fallback"
    assert decision_payload["_meta"]["stream_strategy"] == "simulated_stream"
    assert decision_payload["_meta"]["fallback_reason"] == "missing_llm_credentials"
