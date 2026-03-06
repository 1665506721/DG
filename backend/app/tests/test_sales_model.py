from app.schemas import DecisionModel
from app.services.sales_llm import compute_lead_score, compute_lead_score_with_breakdown


def _base_payload() -> dict:
    return {
        "stage": "qualify",
        "intent": "pricing",
        "confidence": 0.9,
        "missing_fields": [],
        "next_action": "tool_call",
        "asset_refs": [],
        "tool_calls": [],
        "risk_flags": [],
        "predicted_needs": [],
        "next_best_action": "ask_for_budget_and_timeline",
        "win_probability": 0.5,
        "message_to_user": "Sample",
    }


def test_decision_model_accepts_sales_stage_and_lead_score():
    payload = {
        **_base_payload(),
        "sales_stage": "proposal",
        "lead_score": 88,
    }
    decision = DecisionModel.model_validate(payload)
    assert decision.sales_stage == "proposal"
    assert decision.lead_score == 88


def test_decision_model_backfills_missing_sales_stage_from_legacy_fields():
    payload = {
        **_base_payload(),
        "stage": "followup",
        "intent": "schedule_demo",
        "tool_calls": [{"tool_name": "schedule_meeting", "input": {}, "output": {}}],
    }
    decision = DecisionModel.model_validate(payload)
    assert decision.sales_stage == "closing"
    assert decision.lead_score == 0


def test_compute_lead_score_rule_and_clamp_behavior():
    scored = DecisionModel.model_validate(
        {
            **_base_payload(),
            "sales_stage": "proposal",
            "intent": "pricing_and_schedule",
            "tool_calls": [{"tool_name": "schedule_meeting", "input": {}, "output": {}}],
            "risk_flags": ["compliance"],
            "lead_score": -999,
        }
    )
    assert compute_lead_score(scored) == 50

    negative = DecisionModel.model_validate(
        {
            **_base_payload(),
            "intent": "faq",
            "confidence": 0.2,
            "risk_flags": ["unclear_claim"],
        }
    )
    assert compute_lead_score(negative) == 0


def test_compute_lead_score_respects_weight_override():
    decision = DecisionModel.model_validate(
        {
            **_base_payload(),
            "intent": "pricing",
            "confidence": 0.8,
            "risk_flags": [],
            "sales_stage": "engaged",
        }
    )
    score, breakdown = compute_lead_score_with_breakdown(
        decision,
        {
            "intent_pricing_quote": 13,
            "intent_schedule_or_tool": 0,
            "confidence_high": 7,
            "risk_flags": -5,
            "stage_proposal_closing": 0,
            "confidence_threshold": 0.7,
        },
    )
    assert score == 20
    assert breakdown["final_score"] == 20
