import asyncio

from app.core.config import settings
from app.schemas import AnalystSummary, DecisionModel
from app.services import sales_llm
from app.services.sales_llm import (
    build_rule_based_decision,
    build_rule_based_pricing_tool_input,
    build_rule_based_qa_review,
    build_rule_based_schedule_tool_input,
    build_rule_based_supervisor_decision,
    generate_sales_decision,
    summarize_turn_analyst,
)


def test_rule_based_decision_contains_tool_calls():
    decision = build_rule_based_decision(
        lead_stage="qualify",
        intent="pricing",
        retrieval=[{"chunk_id": 1, "asset_id": 2, "text": "sample", "score": 0.9}],
        tool_calls=[{"tool_name": "calc_quote", "input": {}, "output": {"total": 99}}],
    )
    assert decision.next_action == "tool_call"
    assert len(decision.tool_calls) == 1
    assert len(decision.predicted_needs) > 0
    assert 0 <= decision.win_probability <= 1
    assert decision.sales_stage in {"cold", "engaged", "qualified", "proposal", "closing", "won", "lost"}
    assert 0 <= decision.lead_score <= 100


def test_generate_sales_decision_falls_back_without_openai_key(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "")
    monkeypatch.setattr(settings, "model_provider", "openai")

    result = asyncio.run(
        generate_sales_decision(
            user_message="Need pricing",
            lead_stage="qualify",
            intent="pricing",
            retrieval=[],
            tool_calls=[],
        )
    )
    assert result.provider == "rule_fallback"
    assert result.fallback_reason == "missing_llm_credentials"
    assert result.decision.intent == "pricing"
    assert result.decision.sales_stage in {"cold", "engaged", "qualified", "proposal", "closing", "won", "lost"}
    assert 0 <= result.decision.lead_score <= 100


def test_supervisor_rule_fallback_routes_pricing_to_rag_and_tool():
    result = build_rule_based_supervisor_decision("Please send a growth plan quote for 3 seats")
    assert result.intent == "pricing"
    assert result.needs_rag is True
    assert result.needs_tool is True
    assert result.asset_type == "faq"


def test_pricing_tool_input_extracts_plan_and_seats():
    extracted = build_rule_based_pricing_tool_input("Please quote the growth plan for 3 seats with 10% discount")
    assert extracted.plan == "growth"
    assert extracted.seats == 3
    assert extracted.discount == 0.1
    assert extracted.missing_fields == []


def test_schedule_tool_input_requires_email_and_slot():
    extracted = build_rule_based_schedule_tool_input("Book a demo for me", lead_email=None)
    assert "lead_email" in extracted.missing_fields
    assert "slot" in extracted.missing_fields


def test_rule_based_qa_review_rewrites_overclaim():
    decision = DecisionModel.model_validate(
        {
            "stage": "qualify",
            "intent": "pricing",
            "confidence": 0.9,
            "missing_fields": [],
            "next_action": "ask_question",
            "risk_flags": [],
            "predicted_needs": ["price_clarity"],
            "next_best_action": "clarify_budget_then_present_best_plan",
            "win_probability": 0.7,
            "message_to_user": "We guarantee 100% ROI.",
        }
    )
    review = build_rule_based_qa_review(decision, "Need pricing")
    assert review.decision == "revise"
    assert set(review.risk_flags) == {"overclaim", "unverifiable_claim"}
    assert review.rewrite_message_to_user is not None


def test_analyst_switches_to_long_context_model(monkeypatch):
    captured = {}

    async def _fake_structured_invoke_with_fallback(**kwargs):
        captured["model_name"] = kwargs["model_name"]
        captured["fallback_model"] = kwargs["fallback_model"]
        return sales_llm.StructuredAgentResult(
            payload=AnalystSummary(
                summary="ok",
                objection="none",
                missing_fields=[],
                recommended_followup="continue_discovery",
            ),
            provider="openai",
            model_used=kwargs["model_name"],
        )

    monkeypatch.setattr(sales_llm, "_structured_invoke_with_fallback", _fake_structured_invoke_with_fallback)
    monkeypatch.setattr(sales_llm, "_estimate_tokens", lambda *_args: sales_llm.LONG_CONTEXT_THRESHOLD_TOKENS + 1)

    decision = DecisionModel.model_validate(
        {
            "stage": "qualify",
            "intent": "faq",
            "confidence": 0.8,
            "missing_fields": [],
            "next_action": "ask_question",
            "risk_flags": [],
            "predicted_needs": ["general_discovery"],
            "next_best_action": "ask_for_budget_and_timeline",
            "win_probability": 0.4,
            "message_to_user": "Need one more detail.",
        }
    )

    result = asyncio.run(
        summarize_turn_analyst(
            user_message="Summarize this conversation",
            decision=decision,
            retrieval=[{"chunk_id": idx, "text": "x" * 200, "asset_id": idx} for idx in range(5)],
            tool_calls=[],
            qa_review={},
            routing_nodes=["supervisor", "sales", "qa"],
            llm_provider="openai",
            llm_api_key="dummy",
            llm_api_base="https://dashscope.aliyuncs.com/compatible-mode/v1",
            model_name="qwen-plus-latest",
            model_fallback="qwen-turbo-latest",
            long_context_model="qwen-max-latest",
            long_context_fallback="qwen-plus-latest",
        )
    )

    assert result.provider == "openai"
    assert captured["model_name"] == "qwen-max-latest"
    assert captured["fallback_model"] == "qwen-plus-latest"
