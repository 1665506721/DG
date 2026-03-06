from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

StageLiteral = Literal["new", "qualify", "recommend", "objection", "close", "followup", "lost"]
SalesStageLiteral = Literal["cold", "engaged", "qualified", "proposal", "closing", "won", "lost"]
NextActionLiteral = Literal[
    "ask_question",
    "show_asset",
    "collect_lead",
    "tool_call",
    "schedule_followup",
    "handoff",
]

_SALES_STAGE_ORDER = {
    "cold": 0,
    "engaged": 1,
    "qualified": 2,
    "proposal": 3,
    "closing": 4,
    "won": 5,
    "lost": 6,
}

_LEGACY_STAGE_TO_SALES: dict[str, SalesStageLiteral] = {
    "new": "cold",
    "qualify": "engaged",
    "recommend": "qualified",
    "objection": "proposal",
    "close": "closing",
    "followup": "engaged",
    "lost": "lost",
}


def _coerce_sales_stage(value: Any) -> SalesStageLiteral | None:
    if isinstance(value, str):
        candidate = value.strip().lower()
        if candidate in _SALES_STAGE_ORDER:
            return candidate  # type: ignore[return-value]
    return None


def _extract_tool_names(tool_calls: Any) -> set[str]:
    names: set[str] = set()
    if not isinstance(tool_calls, list):
        return names

    for call in tool_calls:
        if isinstance(call, dict):
            raw_name = call.get("tool_name")
        else:
            raw_name = getattr(call, "tool_name", None)
        if isinstance(raw_name, str) and raw_name.strip():
            names.add(raw_name.strip().lower())
    return names


def _promote_sales_stage(current: SalesStageLiteral, target: SalesStageLiteral) -> SalesStageLiteral:
    return target if _SALES_STAGE_ORDER[target] > _SALES_STAGE_ORDER[current] else current


def infer_sales_stage(
    *,
    stage: Any,
    intent: Any,
    tool_calls: Any,
) -> SalesStageLiteral:
    base_stage: SalesStageLiteral = "cold"
    if isinstance(stage, str):
        mapped = _LEGACY_STAGE_TO_SALES.get(stage.strip().lower())
        if mapped:
            base_stage = mapped

    normalized_intent = intent.strip().lower() if isinstance(intent, str) else ""
    tool_names = _extract_tool_names(tool_calls)

    inferred = base_stage
    if "schedule" in normalized_intent or "schedule_meeting" in tool_names:
        inferred = _promote_sales_stage(inferred, "closing")
    if any(token in normalized_intent for token in ("pricing", "quote")):
        inferred = _promote_sales_stage(inferred, "qualified")
    if "comparison" in normalized_intent:
        inferred = _promote_sales_stage(inferred, "engaged")
    if any(token in normalized_intent for token in ("refund", "cancel")):
        inferred = "lost"
    if "complaint" in normalized_intent:
        inferred = _promote_sales_stage(inferred, "engaged")
    return inferred


class CtaModel(BaseModel):
    type: str
    label: str
    url: str | None = None


class ToolCallRef(BaseModel):
    tool_name: str
    input: dict
    output: dict


class SupervisorDecision(BaseModel):
    intent: str
    needs_rag: bool
    needs_tool: bool
    asset_type: str | None = None
    confidence: float = Field(default=0.5, ge=0, le=1)


class QAReview(BaseModel):
    decision: Literal["approve", "revise"]
    risk_flags: list[str] = Field(default_factory=list)
    notes: str = ""
    rewrite_message_to_user: str | None = None


class AnalystSummary(BaseModel):
    summary: str
    objection: str = "none"
    missing_fields: list[str] = Field(default_factory=list)
    recommended_followup: str = "continue_discovery"


class PricingToolInput(BaseModel):
    plan: str | None = None
    seats: int | None = Field(default=None, ge=1)
    discount: float | None = Field(default=None, ge=0, le=1)
    missing_fields: list[str] = Field(default_factory=list)


class ScheduleToolInput(BaseModel):
    lead_email: str | None = None
    slot: str | None = None
    title: str | None = None
    missing_fields: list[str] = Field(default_factory=list)


class DecisionModel(BaseModel):
    schema_version: str = "1"
    stage: StageLiteral
    sales_stage: SalesStageLiteral = "cold"
    intent: str
    lead_score: int = Field(default=0, ge=0, le=100)
    confidence: float = Field(ge=0, le=1)
    missing_fields: list[str] = Field(default_factory=list)
    next_action: NextActionLiteral
    cta: CtaModel | None = None
    asset_refs: list[int] = Field(default_factory=list)
    tool_calls: list[ToolCallRef] = Field(default_factory=list)
    risk_flags: list[str] = Field(default_factory=list)
    predicted_needs: list[str] = Field(default_factory=list)
    next_best_action: str = "ask_for_budget_and_timeline"
    win_probability: float = Field(default=0.5, ge=0, le=1)
    message_to_user: str

    @model_validator(mode="before")
    @classmethod
    def ensure_schema_version(cls, value):
        if not isinstance(value, dict):
            return value

        next_value = dict(value)
        schema_version = next_value.get("schema_version")
        if schema_version is None:
            next_value["schema_version"] = "1"
        else:
            schema_version_str = str(schema_version).strip()
            next_value["schema_version"] = schema_version_str or "1"

        sales_stage = _coerce_sales_stage(next_value.get("sales_stage"))
        if sales_stage is None:
            sales_stage = infer_sales_stage(
                stage=next_value.get("stage"),
                intent=next_value.get("intent"),
                tool_calls=next_value.get("tool_calls"),
            )
        next_value["sales_stage"] = sales_stage

        raw_lead_score = next_value.get("lead_score")
        if raw_lead_score in (None, ""):
            normalized_score = 0
        else:
            try:
                normalized_score = int(float(raw_lead_score))
            except (TypeError, ValueError):
                normalized_score = 0
        next_value["lead_score"] = max(0, min(100, normalized_score))
        return next_value


class LoginRequest(BaseModel):
    username: str
    password: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class LeadOut(BaseModel):
    id: int
    name: str | None
    email: str | None
    phone: str | None
    stage: str
    score: float


class LeadCreateRequest(BaseModel):
    name: str | None = None
    email: str | None = None
    phone: str | None = None
    stage: StageLiteral = "new"
    tags: dict[str, Any] = Field(default_factory=dict)


class LeadPatchRequest(BaseModel):
    name: str | None = None
    email: str | None = None
    phone: str | None = None
    stage: StageLiteral | None = None
    score: int | None = Field(default=None, ge=0, le=100)
    tags: dict[str, Any] | None = None


class ConversationOut(BaseModel):
    id: int
    lead_id: int
    status: str
    assigned_to: str | None = None
    handoff_reason: str | None = None


class HandoffRequest(BaseModel):
    assigned_to: str
    reason: str = ""


class ReleaseRequest(BaseModel):
    reason: str = ""


class MessageOut(BaseModel):
    id: int
    conversation_id: int
    role: str
    content: str
    created_at: datetime


class UserMessageRequest(BaseModel):
    content: str


class ReplayTurnRequest(BaseModel):
    user_message: str
    source_message_id: int | None = None
    dry_run: bool = True


class WidgetSessionCreateRequest(BaseModel):
    visitor_id: str
    name: str | None = None
    email: str | None = None
    phone: str | None = None


class ProactiveTriggerRequest(BaseModel):
    visitor_id: str
    trigger_type: str  # e.g. "pricing_dwell", "cart_abandon", "repeat_visit"
    context: dict = Field(default_factory=dict)



class WidgetMessageRequest(BaseModel):
    content: str


class WidgetEventRequest(BaseModel):
    lead_id: int
    conversation_id: int
    event_type: str
    payload: dict = Field(default_factory=dict)


class RateLimitedPayload(BaseModel):
    path: str
    limit_policy: str
    retry_after_seconds: int = Field(ge=0)
    timestamp: str
    ip: str | None = None
    visitor_id: str | None = None
    conversation_id: int | None = None
    lead_id: int | None = None


def build_rate_limited_payload(
    *,
    path: str,
    limit_policy: str,
    retry_after_seconds: int,
    ip: str | None = None,
    visitor_id: str | None = None,
    conversation_id: int | None = None,
    lead_id: int | None = None,
) -> dict:
    return RateLimitedPayload(
        path=path,
        limit_policy=limit_policy,
        retry_after_seconds=retry_after_seconds,
        timestamp=datetime.now(timezone.utc).isoformat(),
        ip=ip,
        visitor_id=visitor_id,
        conversation_id=conversation_id,
        lead_id=lead_id,
    ).model_dump()


class WidgetLeadCaptureRequest(BaseModel):
    name: str | None = None
    email: str | None = None
    phone: str | None = None


class LibraryIngestRequest(BaseModel):
    title: str
    source: str = "manual"
    content: str
    asset_id: int | None = None


class LibraryAssetCreateRequest(BaseModel):
    asset_type: str = "faq"
    title: str
    content: str
    version: int = Field(default=1, ge=1)
    is_enabled: bool = True


class LibraryAssetPatchRequest(BaseModel):
    asset_type: str | None = None
    title: str | None = None
    content: str | None = None
    version: int | None = Field(default=None, ge=1)
    is_enabled: bool | None = None


class ToolToggleRequest(BaseModel):
    is_enabled: bool


class ToolTestRequest(BaseModel):
    input: dict


class PlaybookPublishRequest(BaseModel):
    config_json: dict


class PlaybookCreateRequest(BaseModel):
    name: str
    is_active: bool = False
    config_json: dict | None = None


class PlaybookPatchRequest(BaseModel):
    name: str | None = None
    is_active: bool | None = None


class SettingPatchRequest(BaseModel):
    timezone: str | None = None
    quiet_hours_start: int | None = None
    quiet_hours_end: int | None = None
    scoring_weights: dict | None = None
    max_automation_per_day: int | None = Field(default=None, ge=1, le=50)
    llm_provider: str | None = None
    llm_api_base: str | None = None
    llm_api_key: str | None = None
    embedding_provider: Literal["hash", "openai"] | None = None
    embedding_model: str | None = None
    agent_models: dict[str, str] | None = None
    agent_model_fallbacks: dict[str, str] | None = None
    model_profile: str | None = None
    model_main: str | None = None
    model_main_fallback: str | None = None
    model_fast: str | None = None
    model_fast_fallback: str | None = None
    model_long_context: str | None = None
    model_long_context_fallback: str | None = None
    model_reasoning: str | None = None
    model_reasoning_fallback: str | None = None


class TaskPatchRequest(BaseModel):
    status: Literal["pending", "completed", "cancelled"]


class CrawlRunCreateRequest(BaseModel):
    platform: str
    target: str
    max_comments: int = Field(default=50, ge=1, le=500)
    is_auto_ingest: bool = False


class AuditLogOut(BaseModel):
    id: int
    conversation_id: int
    lead_id: int
    assistant_message: str
    decision_json: dict
    routing_json: dict
    retrieval_json: dict
    tool_calls_json: dict
    qa_json: dict
    analyst_json: dict
    created_at: datetime
