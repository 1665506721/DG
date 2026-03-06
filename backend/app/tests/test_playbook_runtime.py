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


from app.agents import runtime  # noqa: E402
from app.models import Lead  # noqa: E402
from app.schemas import DecisionModel, ToolCallRef  # noqa: E402
from app.services.chat_turn import _decision_event_payload  # noqa: E402
from app.services.sales_llm import SalesDecisionResult  # noqa: E402


class _FakeDB:
    async def scalar(self, stmt):
        sql = str(stmt)
        params = stmt.compile().params
        if "FROM settings" in sql:
            return SimpleNamespace(
                scoring_weights={
                    "intent_pricing_quote": 11,
                    "intent_schedule_or_tool": 0,
                    "confidence_high": 7,
                    "risk_flags": -9,
                    "stage_proposal_closing": 0,
                    "confidence_threshold": 0.7,
                },
                model_config_json={},
            )
        if "FROM playbooks" in sql and "playbook_versions" not in sql:
            return SimpleNamespace(id=42, is_active=True)
        if "FROM playbook_versions" in sql and params.get("playbook_id_1") == 42:
            return SimpleNamespace(
                id=9,
                playbook_id=42,
                version=3,
                config_json={"stages": [{"key": "qualify", "label": "Qualified Stage"}]},
            )
        return None


async def _fake_retrieve_top_k(*_args, **_kwargs):
    return []


async def _fake_execute_tool(tool_name, args, **_kwargs):
    output = {"success": True}
    if tool_name == "calc_quote":
        output["total"] = 99
    return ToolCallRef(tool_name=tool_name, input=args, output=output)


async def _fake_generate_sales_decision(**kwargs):
    decision = DecisionModel.model_validate(
        {
            "stage": kwargs["lead_stage"],
            "intent": kwargs["intent"],
            "confidence": 0.9,
            "missing_fields": ["timeline"],
            "next_action": "tool_call",
            "asset_refs": [],
            "tool_calls": kwargs["tool_calls"],
            "risk_flags": [],
            "predicted_needs": ["price_clarity"],
            "next_best_action": "clarify_budget_then_present_best_plan",
            "win_probability": 0.6,
            "message_to_user": "Here is the best package for your request.",
        }
    )
    return SalesDecisionResult(
        decision=decision,
        provider="rule_fallback",
        stream_strategy="none",
        model_used="mock-sales-model",
    )


def test_playbook_runtime_applied_and_score_breakdown(monkeypatch):
    monkeypatch.setattr(runtime.settings, "openai_api_key", "")
    monkeypatch.setattr(runtime, "retrieve_top_k", _fake_retrieve_top_k)
    monkeypatch.setattr(runtime, "execute_tool", _fake_execute_tool)
    monkeypatch.setattr(runtime, "generate_sales_decision", _fake_generate_sales_decision)

    lead = Lead(id=7, stage="qualify", email="lead@example.com")
    result = asyncio.run(
        runtime.run_agent_turn(
            db=_FakeDB(),
            conversation_id=1,
            lead=lead,
            user_message="Can you send me a pricing quote?",
        )
    )

    assert result.playbook_meta["playbook_id"] == 42
    assert result.playbook_meta["version"] == 3
    assert result.playbook_meta["stage_label"] == "Qualified Stage"
    assert result.routing["playbook_applied"] is True
    assert result.routing["playbook_version"] == 3

    assert result.decision.lead_score == 18
    assert result.score_breakdown["final_score"] == 18

    event_payload = _decision_event_payload(result)
    assert event_payload["_meta"]["playbook"]["version"] == 3
    assert event_payload["_meta"]["score_breakdown"]["final_score"] == 18
