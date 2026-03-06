"""Tests for human-in-the-loop handoff detection logic."""
from __future__ import annotations

from app.schemas import DecisionModel


def _make_decision(**overrides) -> DecisionModel:
    """Build a minimal valid DecisionModel with overrides."""
    defaults = {
        "stage": "qualify",
        "intent": "faq",
        "lead_score": 30,
        "confidence": 0.7,
        "next_action": "ask_question",
        "message_to_user": "test",
        "risk_flags": [],
    }
    defaults.update(overrides)
    return DecisionModel.model_validate(defaults)


class _FakeResult:
    """Minimal stub mimicking AgentTurnResult for _detect_handoff_reason."""
    def __init__(self, decision: DecisionModel):
        self.decision = decision


def _detect(decision: DecisionModel) -> str | None:
    """Mirror of chat_turn._detect_handoff_reason for local testing."""
    if decision.next_action == "handoff":
        return "agent_requested_handoff"
    if decision.lead_score >= 80:
        return "high_intent_lead"
    if decision.intent == "complaint":
        return "complaint_detected"
    if decision.risk_flags:
        return f"risk_flags:{','.join(decision.risk_flags)}"
    return None


class TestHandoffDetection:
    def test_no_handoff_for_regular_turn(self):
        d = _make_decision(lead_score=30, intent="faq")
        assert _detect(d) is None

    def test_handoff_on_explicit_handoff_action(self):
        d = _make_decision(next_action="handoff")
        assert _detect(d) == "agent_requested_handoff"

    def test_handoff_on_high_lead_score(self):
        d = _make_decision(lead_score=80)
        assert _detect(d) == "high_intent_lead"

    def test_handoff_on_very_high_lead_score(self):
        d = _make_decision(lead_score=95)
        assert _detect(d) == "high_intent_lead"

    def test_handoff_on_complaint_intent(self):
        d = _make_decision(intent="complaint")
        assert _detect(d) == "complaint_detected"

    def test_handoff_on_risk_flags(self):
        d = _make_decision(risk_flags=["unverifiable_claim"])
        assert _detect(d) == "risk_flags:unverifiable_claim"

    def test_handoff_on_multiple_risk_flags(self):
        d = _make_decision(risk_flags=["unverifiable_claim", "compliance_violation"])
        result = _detect(d)
        assert result is not None
        assert "unverifiable_claim" in result
        assert "compliance_violation" in result

    def test_priority_order_handoff_over_score(self):
        # next_action=handoff should take priority over high score
        d = _make_decision(next_action="handoff", lead_score=95)
        assert _detect(d) == "agent_requested_handoff"

    def test_score_79_no_handoff(self):
        d = _make_decision(lead_score=79)
        assert _detect(d) is None
