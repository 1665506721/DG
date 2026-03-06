from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, TypeVar

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from pydantic import BaseModel

from app.core.config import settings
from app.schemas import AnalystSummary, DecisionModel, PricingToolInput, QAReview, ScheduleToolInput, SupervisorDecision

VALID_STAGES = {"new", "qualify", "recommend", "objection", "close", "followup", "lost"}
DEFAULT_SCORING_WEIGHTS: dict[str, float] = {
    "intent_pricing_quote": 20,
    "intent_schedule_or_tool": 30,
    "confidence_high": 10,
    "risk_flags": -20,
    "stage_proposal_closing": 10,
    "confidence_threshold": 0.7,
}
LONG_CONTEXT_THRESHOLD_TOKENS = 12000
StructuredModelT = TypeVar("StructuredModelT", bound=BaseModel)

_PRICE_ZH = ["\u4ef7\u683c", "\u62a5\u4ef7", "\u8d39\u7528", "\u591a\u5c11\u94b1", "\u6536\u8d39", "\u4f18\u60e0", "\u6298\u6263", "\u5957\u9910"]
_SCHEDULE_ZH = ["\u9884\u7ea6", "\u7ea6", "\u5b89\u6392", "\u4f1a\u8bae", "\u6f14\u793a", "\u89c1\u9762"]
_COMPLAINT_ZH = ["\u6295\u8bc9", "\u4e0d\u6ee1", "\u5dee\u8bc4", "\u592a\u5dee", "\u5783\u573e", "\u9a97\u4eba", "\u6b3a\u9a97", "\u4e3e\u62a5"]
_REFUND_ZH = ["\u9000\u6b3e", "\u53d6\u6d88", "\u9000\u8d27", "\u9000\u94b1", "\u4e0d\u60f3\u8981"]
_COMPARE_ZH = ["\u5bf9\u6bd4", "\u6bd4\u8f83", "\u7ade\u54c1", "\u7ade\u4e89", "\u54ea\u4e2a\u597d", "\u533a\u522b", "\u5dee\u5f02"]
_CASE_ZH = ["\u6848\u4f8b", "\u6210\u529f", "\u5ba2\u6237\u6545\u4e8b", "\u6548\u679c", "\u8c01\u5728\u7528"]


@dataclass
class SalesDecisionResult:
    decision: DecisionModel
    provider: str
    stream_strategy: str = "none"
    model_used: str | None = None
    fallback_model: str | None = None
    fallback_reason: str | None = None


@dataclass
class StructuredAgentResult:
    payload: BaseModel
    provider: str
    model_used: str | None = None
    fallback_model: str | None = None
    fallback_reason: str | None = None


def default_scoring_weights() -> dict[str, float]:
    return dict(DEFAULT_SCORING_WEIGHTS)


def _coerce_float(raw: Any, fallback: float) -> float:
    if isinstance(raw, (int, float)):
        return float(raw)
    if isinstance(raw, str):
        try:
            return float(raw.strip())
        except ValueError:
            return fallback
    return fallback


def normalize_scoring_weights(raw: dict[str, Any] | None) -> dict[str, float]:
    normalized = default_scoring_weights()
    if not isinstance(raw, dict):
        return normalized
    for key, fallback in DEFAULT_SCORING_WEIGHTS.items():
        normalized[key] = _coerce_float(raw.get(key), fallback)
    return normalized


def compute_lead_score_with_breakdown(decision: DecisionModel, scoring_weights: dict[str, Any] | None = None) -> tuple[int, dict]:
    weights = normalize_scoring_weights(scoring_weights)
    score = 0.0
    intent = decision.intent.lower()
    has_schedule_tool = any(call.tool_name == "schedule_meeting" for call in decision.tool_calls)
    confidence_threshold = weights["confidence_threshold"]
    items = []

    pricing_or_quote = "pricing" in intent or "quote" in intent
    delta = weights["intent_pricing_quote"] if pricing_or_quote else 0.0
    score += delta
    items.append({"key": "intent_pricing_quote", "applied": pricing_or_quote, "delta": round(delta, 4)})

    schedule_or_tool = "schedule" in intent or has_schedule_tool
    delta = weights["intent_schedule_or_tool"] if schedule_or_tool else 0.0
    score += delta
    items.append({"key": "intent_schedule_or_tool", "applied": schedule_or_tool, "delta": round(delta, 4)})

    confidence_high = decision.confidence > confidence_threshold
    delta = weights["confidence_high"] if confidence_high else 0.0
    score += delta
    items.append({"key": "confidence_high", "applied": confidence_high, "delta": round(delta, 4), "threshold": confidence_threshold})

    has_risk = bool(decision.risk_flags)
    delta = weights["risk_flags"] if has_risk else 0.0
    score += delta
    items.append({"key": "risk_flags", "applied": has_risk, "delta": round(delta, 4)})

    late_stage = decision.sales_stage in {"proposal", "closing"}
    delta = weights["stage_proposal_closing"] if late_stage else 0.0
    score += delta
    items.append({"key": "stage_proposal_closing", "applied": late_stage, "delta": round(delta, 4)})

    final_score = max(0, min(100, int(round(score))))
    return final_score, {"weights": weights, "items": items, "final_score": final_score}


def compute_lead_score(decision: DecisionModel, scoring_weights: dict[str, Any] | None = None) -> int:
    score, _ = compute_lead_score_with_breakdown(decision, scoring_weights)
    return score


def _contains_any(text: str, keywords: list[str]) -> bool:
    return any(keyword in text for keyword in keywords)


def _default_asset_type(intent: str) -> str | None:
    return {
        "comparison": "competitor_comparison",
        "complaint": "objection_handling",
        "refund": "objection_handling",
        "case": "case",
        "schedule": "sales_sop",
        "pricing": "faq",
        "faq": "faq",
    }.get(intent)


def infer_intent(user_message: str) -> str:
    text = user_message.lower()
    if _contains_any(text, ["price", "pricing", "quote", "cost", "discount", *_PRICE_ZH]):
        return "pricing"
    if _contains_any(text, ["schedule", "meeting", "demo", "appointment", "book", *_SCHEDULE_ZH]):
        return "schedule"
    if _contains_any(text, ["complaint", "complain", "terrible", "awful", "angry", "unacceptable", *_COMPLAINT_ZH]):
        return "complaint"
    if _contains_any(text, ["refund", "cancel", "return", "chargeback", *_REFUND_ZH]):
        return "refund"
    if _contains_any(text, ["compare", "comparison", "competitor", "vs", "versus", "alternative", *_COMPARE_ZH]):
        return "comparison"
    if _contains_any(text, ["case", "example", "success", "story", "testimonial", *_CASE_ZH]):
        return "case"
    return "faq"


def build_rule_based_supervisor_decision(user_message: str) -> SupervisorDecision:
    intent = infer_intent(user_message)
    return SupervisorDecision(
        intent=intent,
        needs_rag=intent in {"pricing", "faq", "case", "refund", "complaint", "comparison"},
        needs_tool=intent in {"pricing", "schedule"},
        asset_type=_default_asset_type(intent),
        confidence=0.74,
    )


_PRICE_PLAN_KEYWORDS = {
    "starter": ["starter", "solo", "\u4e2a\u4eba\u7248", "\u57fa\u7840\u7248", "\u5165\u95e8\u7248"],
    "growth": ["growth", "team", "\u56e2\u961f\u7248", "\u6210\u957f\u7248", "\u4e09\u4eba\u7248", "3\u4eba\u7248", "\u591a\u4eba\u7248"],
    "pro": ["pro", "enterprise", "\u4e13\u4e1a\u7248", "\u4f01\u4e1a\u7248", "\u9ad8\u7ea7\u7248"],
}


def build_rule_based_pricing_tool_input(user_message: str) -> PricingToolInput:
    text = user_message.lower()
    plan = next((candidate for candidate, keywords in _PRICE_PLAN_KEYWORDS.items() if _contains_any(text, keywords)), None)
    seats = None
    seats_match = re.search(r"(\d+)\s*(?:seats?|users?|people|persons?)", text)
    if seats_match:
        seats = int(seats_match.group(1))
    else:
        for label, value in {"\u4e00": 1, "\u4e8c": 2, "\u4e24": 2, "\u4e09": 3, "\u56db": 4, "\u4e94": 5, "\u516d": 6, "\u4e03": 7, "\u516b": 8, "\u4e5d": 9, "\u5341": 10}.items():
            if f"{label}\u4eba" in user_message or f"{label}\u4e2a\u5ea7\u5e2d" in user_message:
                seats = value
                break

    discount = None
    discount_match = re.search(r"(\d+(?:\.\d+)?)\s*%", text)
    if discount_match:
        discount = max(0.0, min(1.0, float(discount_match.group(1)) / 100.0))
    else:
        basis_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:off|discount)", text)
        if basis_match:
            raw = float(basis_match.group(1))
            discount = raw / 100.0 if raw > 1 else raw

    missing_fields = []
    if not plan:
        missing_fields.append("plan")
    if seats is None:
        missing_fields.append("seats")
    return PricingToolInput(plan=plan, seats=seats, discount=discount, missing_fields=missing_fields)


_EMAIL_RE = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.IGNORECASE)
_ISO_SLOT_RE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})")


def build_rule_based_schedule_tool_input(user_message: str, lead_email: str | None = None) -> ScheduleToolInput:
    email = lead_email.strip() if isinstance(lead_email, str) and lead_email.strip() else None
    match = _EMAIL_RE.search(user_message)
    if match:
        email = match.group(0)
    slot = None
    slot_match = _ISO_SLOT_RE.search(user_message)
    if slot_match:
        slot = slot_match.group(0)
    title = "Product demo"
    lowered = user_message.lower()
    if "onboarding" in lowered or "\u57f9\u8bad" in user_message:
        title = "Onboarding call"
    elif "quote" in lowered or "\u62a5\u4ef7" in user_message:
        title = "Pricing consultation"
    missing_fields = []
    if not email:
        missing_fields.append("lead_email")
    if not slot:
        missing_fields.append("slot")
    return ScheduleToolInput(lead_email=email, slot=slot, title=title, missing_fields=missing_fields)


def _infer_predicted_needs(intent: str, user_text: str, tool_calls: list[dict]) -> list[str]:
    text = user_text.lower()
    needs: list[str] = []
    if intent == "pricing" or _contains_any(text, ["price", "quote", "cost", "budget", *_PRICE_ZH]):
        needs.append("price_clarity")
    if intent == "case" or _contains_any(text, ["case", "example", "proof", *_CASE_ZH]):
        needs.append("social_proof")
    if intent == "schedule" or _contains_any(text, ["demo", "meeting", "call", *_SCHEDULE_ZH]):
        needs.append("human_assurance")
    if intent == "comparison" or _contains_any(text, ["compare", "difference", "vs", *_COMPARE_ZH]):
        needs.extend(["plan_comparison", "competitor_analysis"])
    if intent == "complaint" or _contains_any(text, ["complaint", "angry", *_COMPLAINT_ZH]):
        needs.append("complaint_resolution")
    if _contains_any(text, ["refund", "policy", "contract", "\u9000\u6b3e", "\u5408\u540c", "\u653f\u7b56"]):
        needs.append("risk_control")
    if tool_calls:
        needs.append("purchase_intent")
    return needs or ["general_discovery"]


def _infer_next_best_action(predicted_needs: list[str]) -> str:
    if "purchase_intent" in predicted_needs:
        return "send_checkout_or_booking_cta"
    if "price_clarity" in predicted_needs:
        return "clarify_budget_then_present_best_plan"
    if "social_proof" in predicted_needs:
        return "share_relevant_case_study"
    if "risk_control" in predicted_needs:
        return "explain_policy_and_reduce_risk"
    return "ask_for_budget_and_timeline"


def _infer_win_probability(intent: str, predicted_needs: list[str], tool_calls: list[dict]) -> float:
    score = 0.35
    if intent in {"pricing", "schedule"}:
        score += 0.2
    if "purchase_intent" in predicted_needs:
        score += 0.2
    if "risk_control" in predicted_needs:
        score -= 0.05
    if tool_calls:
        score += 0.1
    return max(0.05, min(0.95, round(score, 2)))


def build_rule_based_decision(*, lead_stage: str, intent: str, retrieval: list[dict], tool_calls: list[dict], scoring_weights: dict[str, Any] | None = None, tool_requirements: list[str] | None = None) -> DecisionModel:
    stage = lead_stage if lead_stage in VALID_STAGES else "qualify"
    evidence_line = f"Source #{retrieval[0]['chunk_id']}: {retrieval[0]['text'][:120]}" if retrieval else ""
    tool_line = f"Tool {tool_calls[0]['tool_name']} result: {tool_calls[0]['output']}" if tool_calls else ""
    missing_fields = ["budget", "timeline"]
    if tool_requirements:
        missing_fields = sorted(set(missing_fields + [field for field in tool_requirements if field]))
    next_action = "tool_call" if tool_calls else "ask_question"
    if tool_requirements and not tool_calls:
        next_action = "ask_question"
    message = ("Thanks for your question. Based on your needs, here is a recommended next step. " f"{evidence_line} {tool_line}").strip()
    if tool_requirements and not tool_calls:
        message = "I can help with that. Before I proceed, please share: " + ", ".join(tool_requirements) + "."
    user_text_hint = f"{intent} {evidence_line} {tool_line}"
    predicted_needs = _infer_predicted_needs(intent, user_text_hint, tool_calls)
    decision = DecisionModel(
        stage=stage,
        intent=intent,
        confidence=0.82,
        missing_fields=missing_fields,
        next_action=next_action,
        cta={"type": "link", "label": "Book a demo" if intent == "schedule" else "Checkout", "url": (tool_calls[-1].get("output", {}).get("meeting_url") if intent == "schedule" else tool_calls[-1].get("output", {}).get("checkout_url"))} if tool_calls else None,
        asset_refs=[item["asset_id"] for item in retrieval if item.get("asset_id")],
        tool_calls=tool_calls,
        risk_flags=[],
        predicted_needs=predicted_needs,
        next_best_action=_infer_next_best_action(predicted_needs),
        win_probability=_infer_win_probability(intent, predicted_needs, tool_calls),
        message_to_user=message,
    )
    return decision.model_copy(update={"lead_score": compute_lead_score(decision, scoring_weights)})

def build_rule_based_qa_review(decision: DecisionModel, user_message: str) -> QAReview:
    candidate = decision.message_to_user.lower()
    risk_flags: list[str] = []
    approved = True
    for token, risk in {"guaranteed": "unverifiable_claim", "guarantee": "unverifiable_claim", "promise": "unverifiable_claim", "\u4fdd\u8bc1": "unverifiable_claim", "100%": "overclaim", "\u4e00\u5b9a": "overclaim"}.items():
        if token in candidate:
            risk_flags.append(risk)
            approved = False
    rewrite_message = None if approved else "I need one more detail to provide a compliant recommendation."
    return QAReview(decision="approve" if approved else "revise", risk_flags=sorted(set(risk_flags)), notes=f"rule fallback review for: {user_message[:80]}", rewrite_message_to_user=rewrite_message)


def build_rule_based_analyst_summary(*, decision: DecisionModel, retrieval: list[dict], tool_calls: list[dict]) -> AnalystSummary:
    objection = "none"
    if decision.intent in {"complaint", "refund"}:
        objection = decision.intent
    elif decision.risk_flags:
        objection = "compliance_risk"
    return AnalystSummary(
        summary=f"Intent={decision.intent}; next_action={decision.next_action}; retrieval_sources={len(retrieval)}; tool_calls={len(tool_calls)}.",
        objection=objection,
        missing_fields=decision.missing_fields,
        recommended_followup=decision.next_best_action,
    )


def _extract_stream_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
        return "".join(parts)
    return ""


async def _emit_simulated_stream(text: str, *, stream_callback: Callable[[str], Awaitable[None]] | None, chunk_size: int = 16, delay_seconds: float = 0.01) -> None:
    if stream_callback is None:
        return
    for idx in range(0, len(text), chunk_size):
        chunk = text[idx : idx + chunk_size]
        if chunk:
            await stream_callback(chunk)
            await asyncio.sleep(delay_seconds)


def _estimate_tokens(*parts: Any) -> int:
    return max(1, len("\n".join(str(part) for part in parts if part not in (None, ""))) // 4)


def _chat_model(model_name: str, api_key: str, api_base: str | None = None) -> ChatOpenAI:
    return ChatOpenAI(
        model=model_name,
        api_key=api_key,
        base_url=api_base or None,
        temperature=0,
        timeout=settings.llm_request_timeout_seconds,
        max_retries=1,
    )


async def _ainvoke_with_timeout(runnable: Any, messages: list[Any]) -> Any:
    return await asyncio.wait_for(
        runnable.ainvoke(messages),
        timeout=settings.llm_request_timeout_seconds,
    )


async def _astream_with_timeout(llm: ChatOpenAI, messages: list[Any], stream_callback: Callable[[str], Awaitable[None]]) -> list[str]:
    parts: list[str] = []
    async with asyncio.timeout(settings.llm_request_timeout_seconds):
        async for chunk in llm.astream(messages):
            text = _extract_stream_text(getattr(chunk, "content", ""))
            if text:
                parts.append(text)
                await stream_callback(text)
    return parts


async def _structured_invoke_with_fallback(*, schema: type[StructuredModelT], system_prompt: str, user_prompt: str, llm_provider: str | None, llm_api_key: str | None, llm_api_base: str | None, model_name: str | None, fallback_model: str | None, rule_fallback: StructuredModelT) -> StructuredAgentResult:
    active_provider = (llm_provider or settings.model_provider).strip().lower()
    active_api_key = (llm_api_key or settings.openai_api_key).strip()
    if active_provider != "openai" or not active_api_key:
        return StructuredAgentResult(payload=rule_fallback, provider="rule_fallback", fallback_reason="missing_llm_credentials")

    model_candidates: list[str] = []
    for candidate in [model_name, fallback_model]:
        if isinstance(candidate, str) and candidate.strip() and candidate not in model_candidates:
            model_candidates.append(candidate)

    last_error: str | None = None
    primary_model = model_candidates[0] if model_candidates else None
    for index, model_candidate in enumerate(model_candidates):
        try:
            llm = _chat_model(model_candidate, active_api_key, llm_api_base)
            structured = llm.with_structured_output(schema)
            raw_result = await _ainvoke_with_timeout(
                structured,
                [SystemMessage(content=system_prompt), HumanMessage(content=user_prompt)],
            )
            payload = raw_result if isinstance(raw_result, schema) else schema.model_validate(raw_result)
            return StructuredAgentResult(payload=payload, provider="openai", model_used=model_candidate, fallback_model=primary_model if index > 0 else fallback_model, fallback_reason=last_error if index > 0 else None)
        except Exception as exc:
            last_error = f"{type(exc).__name__}: {exc}"
    return StructuredAgentResult(payload=rule_fallback, provider="rule_fallback", fallback_model=primary_model, fallback_reason=last_error or "structured_output_failed")


async def classify_supervisor_decision(*, user_message: str, llm_provider: str | None, llm_api_key: str | None, llm_api_base: str | None, model_name: str | None, model_fallback: str | None) -> StructuredAgentResult:
    return await _structured_invoke_with_fallback(
        schema=SupervisorDecision,
        system_prompt="You are the supervisor/router in a sales multi-agent system. Return valid JSON only as SupervisorDecision.",
        user_prompt=(f"user_message: {user_message}\nintent must be concise lowercase. needs_rag means retrieving knowledge helps. needs_tool means a downstream business tool should execute now. asset_type should be null or one of: faq, case, objection_handling, sales_sop, competitor_comparison."),
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_api_base=llm_api_base,
        model_name=model_name,
        fallback_model=model_fallback,
        rule_fallback=build_rule_based_supervisor_decision(user_message),
    )


async def extract_pricing_tool_input(*, user_message: str, llm_provider: str | None, llm_api_key: str | None, llm_api_base: str | None, model_name: str | None, model_fallback: str | None) -> StructuredAgentResult:
    return await _structured_invoke_with_fallback(
        schema=PricingToolInput,
        system_prompt="Extract pricing tool inputs. Return valid JSON only as PricingToolInput. Normalize plan to starter, growth, or pro.",
        user_prompt=f"user_message: {user_message}\nIdentify plan, seats, and discount when present. If a field is missing, include it in missing_fields.",
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_api_base=llm_api_base,
        model_name=model_name,
        fallback_model=model_fallback,
        rule_fallback=build_rule_based_pricing_tool_input(user_message),
    )


async def extract_schedule_tool_input(*, user_message: str, lead_email: str | None, llm_provider: str | None, llm_api_key: str | None, llm_api_base: str | None, model_name: str | None, model_fallback: str | None) -> StructuredAgentResult:
    return await _structured_invoke_with_fallback(
        schema=ScheduleToolInput,
        system_prompt="Extract meeting booking fields. Return valid JSON only as ScheduleToolInput. slot must be ISO-8601 if present.",
        user_prompt=f"user_message: {user_message}\nknown_lead_email: {lead_email or ''}\nFill lead_email, slot, and title when possible. Add missing required fields to missing_fields.",
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_api_base=llm_api_base,
        model_name=model_name,
        fallback_model=model_fallback,
        rule_fallback=build_rule_based_schedule_tool_input(user_message, lead_email=lead_email),
    )


async def review_sales_decision(*, decision: DecisionModel, user_message: str, llm_provider: str | None, llm_api_key: str | None, llm_api_base: str | None, model_name: str | None, model_fallback: str | None) -> StructuredAgentResult:
    return await _structured_invoke_with_fallback(
        schema=QAReview,
        system_prompt="You are the QA reviewer. Return valid JSON only as QAReview. Revise claims that sound guaranteed, unverifiable, or risky.",
        user_prompt=f"user_message: {user_message}\ndecision: {decision.model_dump()}\nIf compliant set decision=approve, else set revise and provide rewrite_message_to_user.",
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_api_base=llm_api_base,
        model_name=model_name,
        fallback_model=model_fallback,
        rule_fallback=build_rule_based_qa_review(decision, user_message),
    )


async def summarize_turn_analyst(*, user_message: str, decision: DecisionModel, retrieval: list[dict], tool_calls: list[dict], qa_review: dict[str, Any], routing_nodes: list[str], llm_provider: str | None, llm_api_key: str | None, llm_api_base: str | None, model_name: str | None, model_fallback: str | None, long_context_model: str | None, long_context_fallback: str | None) -> StructuredAgentResult:
    prompt_payload = {"user_message": user_message, "decision": decision.model_dump(), "retrieval": retrieval, "tool_calls": tool_calls, "qa_review": qa_review, "routing_nodes": routing_nodes}
    preferred_model = model_name
    preferred_fallback = model_fallback
    if _estimate_tokens(prompt_payload) >= LONG_CONTEXT_THRESHOLD_TOKENS and long_context_model:
        preferred_model = long_context_model
        preferred_fallback = long_context_fallback or preferred_fallback
    return await _structured_invoke_with_fallback(
        schema=AnalystSummary,
        system_prompt="You are the analyst node. Return valid JSON only as AnalystSummary. Summarize what happened, the main objection, missing fields, and best follow-up.",
        user_prompt=f"turn_payload: {prompt_payload}",
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_api_base=llm_api_base,
        model_name=preferred_model,
        fallback_model=preferred_fallback,
        rule_fallback=build_rule_based_analyst_summary(decision=decision, retrieval=retrieval, tool_calls=tool_calls),
    )

async def generate_sales_decision(*, user_message: str, lead_stage: str, intent: str, retrieval: list[dict], tool_calls: list[dict], llm_provider: str | None = None, llm_api_key: str | None = None, llm_api_base: str | None = None, model_name: str | None = None, model_fallback: str | None = None, scoring_weights: dict[str, Any] | None = None, playbook_context: dict[str, Any] | None = None, stream_callback: Callable[[str], Awaitable[None]] | None = None, tool_requirements: list[str] | None = None) -> SalesDecisionResult:
    fallback = build_rule_based_decision(
        lead_stage=lead_stage,
        intent=intent,
        retrieval=retrieval,
        tool_calls=tool_calls,
        scoring_weights=scoring_weights,
        tool_requirements=tool_requirements,
    )
    active_provider = (llm_provider or settings.model_provider).strip().lower()
    active_api_key = (llm_api_key or settings.openai_api_key).strip()
    active_model_name = model_name or settings.openai_model
    fallback_model_name = model_fallback or settings.model_main_fallback

    if active_provider != "openai" or not active_api_key:
        await _emit_simulated_stream(fallback.message_to_user, stream_callback=stream_callback)
        return SalesDecisionResult(decision=fallback, provider="rule_fallback", stream_strategy="simulated_stream" if stream_callback else "none", model_used=None, fallback_reason="missing_llm_credentials")

    model_candidates: list[str] = [active_model_name]
    if fallback_model_name and fallback_model_name not in model_candidates:
        model_candidates.append(fallback_model_name)

    retrieval_summary = [{"chunk_id": item.get("chunk_id"), "asset_id": item.get("asset_id"), "score": item.get("score"), "text": item.get("text", "")[:300]} for item in retrieval]
    stage_hint = ""
    if isinstance(playbook_context, dict):
        config = playbook_context.get("config")
        if isinstance(config, dict) and isinstance(config.get("stages"), list):
            for item in config["stages"]:
                if isinstance(item, dict) and str(item.get("key", "")).strip().lower() == lead_stage.lower():
                    stage_hint = (
                        f"\nplaybook_stage_label: {item.get('label', lead_stage)}"
                        f"\nplaybook_stage_goal: {item.get('goal', '')}"
                        f"\nplaybook_required_fields: {item.get('required_fields') if isinstance(item.get('required_fields'), list) else []}"
                        f"\nplaybook_recommended_assets: {item.get('recommended_assets') if isinstance(item.get('recommended_assets'), list) else []}"
                    )
                    break

    system_prompt = "You are the Sales Agent in a multi-agent system. Return valid JSON only as a DecisionModel-compliant object. Keep stage in fixed enum and keep response concise, factual, and compliant. You must include predicted_needs, next_best_action and win_probability."
    stream_system_prompt = "You are the Sales Agent in a multi-agent system. Reply with only the final customer-facing message content, concise and factual."
    user_prompt = (
        f"user_message: {user_message}\n"
        f"intent: {intent}\n"
        f"lead_stage: {lead_stage}\n"
        f"retrieval_sources: {retrieval_summary}\n"
        f"tool_calls: {tool_calls}\n"
        f"tool_requirements: {tool_requirements or []}\n"
        f"{stage_hint}\n"
        "If there are tool calls, prefer next_action='tool_call'. If required tool fields are missing, ask for the missing fields instead of pretending the tool succeeded."
    )

    streamed_message_parts: list[str] = []
    last_error: str | None = None
    primary_model = model_candidates[0] if model_candidates else None
    for index, model_candidate in enumerate(model_candidates):
        try:
            streaming_llm = _chat_model(model_candidate, active_api_key, llm_api_base)
            structured = streaming_llm.with_structured_output(DecisionModel)
            if stream_callback is not None:
                streamed_message_parts = await _astream_with_timeout(
                    streaming_llm,
                    [SystemMessage(content=stream_system_prompt), HumanMessage(content=user_prompt)],
                    stream_callback,
                )

            raw_result = await _ainvoke_with_timeout(
                structured,
                [SystemMessage(content=system_prompt), HumanMessage(content=user_prompt)],
            )
            payload = raw_result.model_dump() if isinstance(raw_result, DecisionModel) else dict(raw_result)
            payload["stage"] = lead_stage if lead_stage in VALID_STAGES else payload.get("stage", "qualify")
            payload["intent"] = intent
            payload["asset_refs"] = [item["asset_id"] for item in retrieval if item.get("asset_id")]
            payload["tool_calls"] = tool_calls
            if tool_calls and payload.get("next_action") == "ask_question":
                payload["next_action"] = "tool_call"
            if tool_requirements and not tool_calls:
                payload["missing_fields"] = sorted(set(list(payload.get("missing_fields") or []) + list(tool_requirements)))
                payload["next_action"] = "ask_question"
            if not payload.get("predicted_needs"):
                payload["predicted_needs"] = fallback.predicted_needs
            if not payload.get("next_best_action"):
                payload["next_best_action"] = fallback.next_best_action
            if payload.get("win_probability") is None:
                payload["win_probability"] = fallback.win_probability
            streamed_message = "".join(streamed_message_parts).strip()
            if streamed_message:
                payload["message_to_user"] = streamed_message
            elif not payload.get("message_to_user"):
                payload["message_to_user"] = fallback.message_to_user
            decision = DecisionModel.model_validate(payload)
            decision = decision.model_copy(update={"lead_score": compute_lead_score(decision, scoring_weights)})
            return SalesDecisionResult(decision=decision, provider="openai", stream_strategy="openai_token_stream" if stream_callback else "none", model_used=model_candidate, fallback_model=primary_model if index > 0 else fallback_model_name, fallback_reason=last_error if index > 0 else None)
        except Exception as exc:
            last_error = f"{type(exc).__name__}: {exc}"
            if streamed_message_parts:
                break

    streamed_message = "".join(streamed_message_parts).strip()
    if streamed_message:
        fallback = fallback.model_copy(update={"message_to_user": streamed_message})
    else:
        await _emit_simulated_stream(fallback.message_to_user, stream_callback=stream_callback)
    return SalesDecisionResult(decision=fallback, provider="rule_fallback", stream_strategy="simulated_stream" if stream_callback else "none", model_used=None, fallback_model=primary_model, fallback_reason=last_error or "structured_output_failed")

