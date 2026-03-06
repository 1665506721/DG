import pytest
from pydantic import ValidationError

from app.schemas import DecisionModel


def test_decision_schema_validates_required_fields():
    payload = {
        "stage": "qualify",
        "intent": "pricing",
        "confidence": 0.9,
        "missing_fields": ["budget"],
        "next_action": "tool_call",
        "cta": {"type": "link", "label": "Checkout", "url": "https://example.com"},
        "asset_refs": [1],
        "tool_calls": [],
        "risk_flags": [],
        "message_to_user": "Sample",
    }

    decision = DecisionModel.model_validate(payload)
    assert decision.stage == "qualify"
    assert decision.schema_version == "1"


def test_decision_schema_rejects_invalid_stage():
    payload = {
        "stage": "unknown",
        "intent": "pricing",
        "confidence": 0.9,
        "missing_fields": [],
        "next_action": "tool_call",
        "asset_refs": [],
        "tool_calls": [],
        "risk_flags": [],
        "message_to_user": "Sample",
    }

    with pytest.raises(ValidationError):
        DecisionModel.model_validate(payload)


def test_decision_schema_accepts_explicit_schema_version_and_keeps_dump_value():
    payload = {
        "schema_version": "1",
        "stage": "qualify",
        "intent": "pricing",
        "confidence": 0.9,
        "missing_fields": [],
        "next_action": "tool_call",
        "asset_refs": [],
        "tool_calls": [],
        "risk_flags": [],
        "message_to_user": "Sample",
    }

    decision = DecisionModel.model_validate(payload)
    dumped = decision.model_dump()
    assert dumped["schema_version"] == "1"
