from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, TypedDict

from langgraph.graph import END, START, StateGraph
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models import Lead, Playbook, PlaybookVersion, Setting
from app.schemas import DecisionModel, ToolCallRef
from app.services.model_config import resolve_model_settings
from app.services.rag import retrieve_top_k
from app.services.sales_llm import (
    build_rule_based_pricing_tool_input,
    build_rule_based_schedule_tool_input,
    build_rule_based_supervisor_decision,
    classify_supervisor_decision,
    compute_lead_score_with_breakdown,
    default_scoring_weights,
    extract_pricing_tool_input,
    extract_schedule_tool_input,
    generate_sales_decision,
    review_sales_decision,
    summarize_turn_analyst,
)
from app.services.tool_registry import execute_tool


class AgentState(TypedDict, total=False):
    conversation_id: int
    lead_id: int
    user_message: str
    stage: str
    intent: str
    asset_type: str
    needs_rag: bool
    needs_tool: bool
    routing: list[str]
    retrieval_sources: list[dict]
    retrieval_meta: dict[str, Any]
    tool_calls: list[dict]
    tool_requirements: list[str]
    candidate_message: str
    decision: dict
    sales_provider: str
    stream_strategy: str
    qa: dict
    analyst: dict
    agent_models: dict[str, str]
    agent_model_fallbacks: dict[str, str]
    agent_runs: dict[str, dict[str, Any]]
    scoring_weights: dict[str, float]
    score_breakdown: dict[str, Any]
    playbook_context: dict[str, Any]


@dataclass
class AgentTurnResult:
    message_to_user: str
    decision: DecisionModel
    routing: dict[str, Any]
    retrieval: dict[str, Any]
    retrieval_meta: dict[str, Any]
    tool_calls: list[dict]
    qa: dict[str, Any]
    analyst: dict[str, Any]
    sales_provider: str
    stream_strategy: str
    agent_models: dict[str, str]
    agent_model_fallbacks: dict[str, str]
    agent_runs: dict[str, dict[str, Any]]
    playbook_meta: dict[str, Any] = field(default_factory=dict)
    score_breakdown: dict[str, Any] = field(default_factory=dict)

def _resolve_playbook_stage_label(config: dict[str, Any], stage: str) -> str | None:
    stages = config.get("stages")
    if not isinstance(stages, list):
        return None
    for item in stages:
        if not isinstance(item, dict):
            continue
        key = str(item.get("key", "")).strip().lower()
        if key == stage.strip().lower():
            label = item.get("label")
            if isinstance(label, str) and label.strip():
                return label.strip()
    return None


def _build_playbook_meta(playbook_context: dict[str, Any], stage: str) -> dict[str, Any]:
    config = dict(playbook_context.get("config") or {})
    return {
        "playbook_id": playbook_context.get("playbook_id"),
        "version": playbook_context.get("version"),
        "stage_label": _resolve_playbook_stage_label(config, stage) or stage,
    }

async def _load_active_playbook_context(db: AsyncSession) -> dict[str, Any]:
    default = {"playbook_id": None, "version": None, "config": {}, "playbook_applied": False}
    if not hasattr(db, "scalar"):
        return default

    try:
        playbook = await db.scalar(
            select(Playbook).where(Playbook.is_active.is_(True)).order_by(Playbook.created_at.desc(), Playbook.id.desc()).limit(1)
        )
    except Exception:
        return default
    if playbook is None:
        return default

    try:
        version = await db.scalar(
            select(PlaybookVersion)
            .where(PlaybookVersion.playbook_id == playbook.id)
            .order_by(PlaybookVersion.version.desc(), PlaybookVersion.published_at.desc())
            .limit(1)
        )
    except Exception:
        version = None

    config_json = dict(version.config_json) if version is not None and isinstance(version.config_json, dict) else {}
    return {
        "playbook_id": playbook.id,
        "version": version.version if version is not None else None,
        "config": config_json,
        "playbook_applied": version is not None,
    }


async def _load_agent_runtime_config(db: AsyncSession) -> dict[str, Any]:
    defaults = resolve_model_settings(None)
    if not hasattr(db, "scalar"):
        return {
            "llm_provider": defaults["effective_llm_provider"],
            "llm_api_key": defaults["effective_llm_api_key"],
            "llm_api_base": defaults["effective_llm_api_base"],
            "embedding_provider": defaults["effective_embedding_provider"],
            "embedding_model": defaults["effective_embedding_model"],
            "routing": defaults["effective_routing"],
            "agent_models": defaults["effective_agent_models"],
            "agent_model_fallbacks": defaults["effective_agent_model_fallbacks"],
            "scoring_weights": default_scoring_weights(),
        }

    try:
        record = await db.scalar(select(Setting).limit(1))
    except Exception:
        record = None
    if record is None:
        resolved = defaults
        raw_weights = default_scoring_weights()
    else:
        resolved = resolve_model_settings(record.model_config_json)
        raw_weights = record.scoring_weights if isinstance(record.scoring_weights, dict) else default_scoring_weights()

    return {
        "llm_provider": resolved["effective_llm_provider"],
        "llm_api_key": resolved["effective_llm_api_key"],
        "llm_api_base": resolved["effective_llm_api_base"],
        "embedding_provider": resolved["effective_embedding_provider"],
        "embedding_model": resolved["effective_embedding_model"],
        "routing": resolved["effective_routing"],
        "agent_models": resolved["effective_agent_models"],
        "agent_model_fallbacks": resolved["effective_agent_model_fallbacks"],
        "scoring_weights": dict(raw_weights),
    }


def _build_retrieval_meta(
    *,
    sources: list[dict[str, Any]],
    requested_provider: str,
    requested_model: str | None,
    llm_api_key: str | None,
    llm_api_base: str | None,
) -> dict[str, Any]:
    provider_block = dict((sources[0] or {}).get("provider") or {}) if sources else {}
    query_provider = provider_block.get("query_embedding_provider")
    ranking_provider = provider_block.get("ranking_embedding_provider")
    strategy = provider_block.get("strategy")
    fallback_reason = provider_block.get("fallback_reason")

    if not fallback_reason and requested_provider == "openai":
        if not (llm_api_key or "").strip():
            fallback_reason = "embedding_api_key_missing"
        elif not (llm_api_base or "").strip():
            fallback_reason = "embedding_api_base_missing"
        elif query_provider == "hash":
            fallback_reason = "hash_vector_search_fallback"
        elif ranking_provider == "hash":
            fallback_reason = "missing_openai_chunk_embeddings"

    return {
        "requested_provider": requested_provider,
        "requested_model": requested_model,
        "query_provider": query_provider or requested_provider,
        "ranking_provider": ranking_provider or requested_provider,
        "strategy": strategy or ("hash_vector_search" if requested_provider == "hash" else "openai_vector_search"),
        "fallback_reason": fallback_reason,
    }


def _build_agent_run(
    *,
    agent: str,
    provider: str,
    model_used: str | None,
    fallback_model: str | None,
    fallback_reason: str | None,
) -> dict[str, Any]:
    return {
        "agent": agent,
        "provider": provider,
        "model_used": model_used,
        "fallback_model": fallback_model,
        "fallback_reason": fallback_reason,
    }


SUPPORTED_INTENTS = {"pricing", "schedule", "complaint", "refund", "comparison", "case", "faq"}


def _merge_supervisor_decision(raw_payload: dict[str, Any], user_message: str) -> dict[str, Any]:
    fallback = build_rule_based_supervisor_decision(user_message).model_dump()
    intent = str(raw_payload.get("intent") or "").strip().lower()
    if intent not in SUPPORTED_INTENTS:
        intent = fallback["intent"]
    return {
        "intent": intent,
        "needs_rag": bool(raw_payload.get("needs_rag")) or bool(fallback["needs_rag"]),
        "needs_tool": bool(raw_payload.get("needs_tool")) or bool(fallback["needs_tool"]),
        "asset_type": raw_payload.get("asset_type") or fallback.get("asset_type"),
        "confidence": float(raw_payload.get("confidence") or fallback["confidence"]),
    }


def _merge_pricing_tool_input(raw_payload: dict[str, Any], user_message: str) -> dict[str, Any]:
    fallback = build_rule_based_pricing_tool_input(user_message).model_dump()
    merged = {
        "plan": raw_payload.get("plan") or fallback.get("plan"),
        "seats": raw_payload.get("seats") or fallback.get("seats"),
        "discount": raw_payload.get("discount") if raw_payload.get("discount") is not None else fallback.get("discount"),
    }
    missing_fields: list[str] = []
    if not merged["plan"]:
        missing_fields.append("plan")
    if not merged["seats"]:
        missing_fields.append("seats")
    merged["missing_fields"] = missing_fields
    return merged


def _merge_schedule_tool_input(raw_payload: dict[str, Any], user_message: str, lead_email: str | None) -> dict[str, Any]:
    fallback = build_rule_based_schedule_tool_input(user_message, lead_email=lead_email).model_dump()
    merged = {
        "lead_email": raw_payload.get("lead_email") or fallback.get("lead_email"),
        "slot": raw_payload.get("slot") or fallback.get("slot"),
        "title": raw_payload.get("title") or fallback.get("title") or "Product demo",
    }
    missing_fields: list[str] = []
    if not merged["lead_email"]:
        missing_fields.append("lead_email")
    if not merged["slot"]:
        missing_fields.append("slot")
    merged["missing_fields"] = missing_fields
    return merged


def infer_intent(user_message: str) -> str:
    text = user_message.lower()
    # pricing — 价格/报价/费用相关
    if any(word in text for word in [
        "price", "pricing", "quote", "cost", "discount",
        "价格", "报价", "费用", "多少钱", "收费", "优惠", "折扣", "套餐",
    ]):
        return "pricing"
    # schedule — 预约/会议/演示
    if any(word in text for word in [
        "schedule", "meeting", "demo", "appointment", "book",
        "预约", "约", "安排", "会议", "演示", "demo", "见面",
    ]):
        return "schedule"
    # complaint — 投诉/不满
    if any(word in text for word in [
        "complaint", "complain", "terrible", "awful", "angry", "unacceptable",
        "投诉", "不满", "差评", "太差", "垃圾", "骗人", "欺骗", "举报",
    ]):
        return "complaint"
    # refund — 退款/取消
    if any(word in text for word in [
        "refund", "cancel", "return", "chargeback",
        "退款", "取消", "退货", "退钱", "不想要",
    ]):
        return "refund"
    # comparison — 竞品对比
    if any(word in text for word in [
        "compare", "comparison", "competitor", "vs", "versus", "alternative",
        "对比", "比较", "竞品", "竞争", "哪个好", "区别", "差异",
    ]):
        return "comparison"
    # case — 案例/成功故事
    if any(word in text for word in [
        "case", "example", "success", "story", "testimonial",
        "案例", "成功", "客户故事", "效果", "谁在用",
    ]):
        return "case"
    return "faq"


async def run_agent_turn(
    db: AsyncSession,
    conversation_id: int,
    lead: Lead,
    user_message: str,
    stream_callback: Callable[[str], Awaitable[None]] | None = None,
    dry_run: bool = False,
) -> AgentTurnResult:
    runtime_config = await _load_agent_runtime_config(db)
    playbook_context = await _load_active_playbook_context(db)
    agent_models_config = runtime_config["agent_models"]
    agent_model_fallbacks_config = runtime_config["agent_model_fallbacks"]
    scoring_weights = runtime_config["scoring_weights"]

    async def supervisor_node(state: AgentState) -> AgentState:
        supervisor_result = await classify_supervisor_decision(
            user_message=state["user_message"],
            llm_provider=runtime_config["llm_provider"],
            llm_api_key=runtime_config["llm_api_key"],
            llm_api_base=runtime_config["llm_api_base"],
            model_name=agent_models_config.get("supervisor"),
            model_fallback=agent_model_fallbacks_config.get("supervisor"),
        )
        supervisor_payload = _merge_supervisor_decision(
            supervisor_result.payload.model_dump(),
            state["user_message"],
        )
        agent_runs = {
            **dict(state.get("agent_runs", {})),
            "supervisor": _build_agent_run(
                agent="supervisor",
                provider=supervisor_result.provider,
                model_used=supervisor_result.model_used,
                fallback_model=supervisor_result.fallback_model,
                fallback_reason=supervisor_result.fallback_reason,
            ),
        }
        routing = state.get("routing", []) + [f"supervisor:{supervisor_result.provider}"]
        return {
            **state,
            "intent": supervisor_payload["intent"],
            "needs_rag": supervisor_payload["needs_rag"],
            "needs_tool": supervisor_payload["needs_tool"],
            "asset_type": supervisor_payload.get("asset_type"),
            "routing": routing,
            "stage": lead.stage,
            "agent_models": agent_models_config,
            "agent_model_fallbacks": agent_model_fallbacks_config,
            "agent_runs": agent_runs,
            "scoring_weights": scoring_weights,
            "playbook_context": playbook_context,
        }

    async def retriever_node(state: AgentState) -> AgentState:
        requested_model = state.get("agent_models", {}).get("retriever")
        sources = await retrieve_top_k(
            db,
            conversation_id=state["conversation_id"],
            query=state["user_message"],
            k=settings.rag_top_k,
            embedding_provider=runtime_config["embedding_provider"],
            embedding_model=requested_model,
            llm_api_key=runtime_config["llm_api_key"],
            llm_api_base=runtime_config["llm_api_base"],
            asset_type=state.get("asset_type"),
        )
        retrieval_meta = _build_retrieval_meta(
            sources=sources,
            requested_provider=runtime_config["embedding_provider"],
            requested_model=requested_model,
            llm_api_key=runtime_config["llm_api_key"],
            llm_api_base=runtime_config["llm_api_base"],
        )
        routing = state.get("routing", []) + ["retriever"]
        return {**state, "retrieval_sources": sources, "retrieval_meta": retrieval_meta, "routing": routing}

    async def tool_node(state: AgentState) -> AgentState:
        tool_calls: list[ToolCallRef] = []
        tool_requirements: list[str] = []
        intent = state["intent"]
        if intent == "pricing":
            extraction = await extract_pricing_tool_input(
                user_message=state["user_message"],
                llm_provider=runtime_config["llm_provider"],
                llm_api_key=runtime_config["llm_api_key"],
                llm_api_base=runtime_config["llm_api_base"],
                model_name=state.get("agent_models", {}).get("supervisor"),
                model_fallback=state.get("agent_model_fallbacks", {}).get("supervisor"),
            )
            extraction_payload = _merge_pricing_tool_input(
                extraction.payload.model_dump(),
                state["user_message"],
            )
            tool_requirements = list(extraction_payload.get("missing_fields") or [])
            if not tool_requirements:
                quote = await execute_tool(
                    "calc_quote",
                    {
                        "plan": extraction_payload["plan"],
                        "seats": extraction_payload["seats"],
                        "discount": extraction_payload.get("discount") or 0.0,
                    },
                    db=db,
                    context={"conversation_id": state["conversation_id"], "lead_id": state["lead_id"]},
                    dry_run=dry_run,
                )
                tool_calls.append(quote)
                tool_calls.append(
                    await execute_tool(
                        "create_checkout_link",
                        {"lead_id": state["lead_id"], "amount": quote.output["total"]},
                        db=db,
                        context={"conversation_id": state["conversation_id"], "lead_id": state["lead_id"]},
                        dry_run=dry_run,
                    )
                )
        elif intent == "schedule":
            extraction = await extract_schedule_tool_input(
                user_message=state["user_message"],
                lead_email=lead.email,
                llm_provider=runtime_config["llm_provider"],
                llm_api_key=runtime_config["llm_api_key"],
                llm_api_base=runtime_config["llm_api_base"],
                model_name=state.get("agent_models", {}).get("supervisor"),
                model_fallback=state.get("agent_model_fallbacks", {}).get("supervisor"),
            )
            extraction_payload = _merge_schedule_tool_input(
                extraction.payload.model_dump(),
                state["user_message"],
                lead.email,
            )
            tool_requirements = list(extraction_payload.get("missing_fields") or [])
            if not tool_requirements:
                tool_calls.append(
                    await execute_tool(
                        "schedule_meeting",
                        {
                            "lead_email": extraction_payload["lead_email"],
                            "slot": extraction_payload["slot"],
                            "title": extraction_payload.get("title") or "Product demo",
                        },
                        db=db,
                        context={"conversation_id": state["conversation_id"], "lead_id": state["lead_id"]},
                        dry_run=dry_run,
                    )
                )

        routing = state.get("routing", []) + ["tool_executor"]
        return {
            **state,
            "tool_calls": [item.model_dump() for item in tool_calls],
            "tool_requirements": tool_requirements,
            "routing": routing,
        }

    async def sales_node(state: AgentState) -> AgentState:
        retrieval = state.get("retrieval_sources", [])
        tool_calls = state.get("tool_calls", [])
        intent = state["intent"]
        sales_result = await generate_sales_decision(
            user_message=state["user_message"],
            lead_stage=lead.stage,
            intent=intent,
            retrieval=retrieval,
            tool_calls=tool_calls,
            llm_provider=runtime_config["llm_provider"],
            llm_api_key=runtime_config["llm_api_key"],
            llm_api_base=runtime_config["llm_api_base"],
            model_name=state.get("agent_models", {}).get("sales"),
            model_fallback=state.get("agent_model_fallbacks", {}).get("sales"),
            scoring_weights=state.get("scoring_weights"),
            playbook_context=state.get("playbook_context"),
            stream_callback=stream_callback,
            tool_requirements=state.get("tool_requirements"),
        )
        decision = sales_result.decision

        routing = state.get("routing", []) + [f"sales:{sales_result.provider}"]
        agent_models = dict(state.get("agent_models", {}))
        agent_runs = {
            **dict(state.get("agent_runs", {})),
            "sales": _build_agent_run(
                agent="sales",
                provider=sales_result.provider,
                model_used=sales_result.model_used,
                fallback_model=sales_result.fallback_model,
                fallback_reason=sales_result.fallback_reason,
            ),
        }
        if sales_result.model_used:
            agent_models["sales"] = sales_result.model_used
        return {
            **state,
            "candidate_message": decision.message_to_user,
            "decision": decision.model_dump(),
            "sales_provider": sales_result.provider,
            "stream_strategy": sales_result.stream_strategy,
            "agent_models": agent_models,
            "agent_runs": agent_runs,
            "routing": routing,
        }

    async def qa_node(state: AgentState) -> AgentState:
        decision_payload = dict(state["decision"])
        decision_model = DecisionModel.model_validate(decision_payload)
        qa_result = await review_sales_decision(
            decision=decision_model,
            user_message=state["user_message"],
            llm_provider=runtime_config["llm_provider"],
            llm_api_key=runtime_config["llm_api_key"],
            llm_api_base=runtime_config["llm_api_base"],
            model_name=state.get("agent_models", {}).get("qa"),
            model_fallback=state.get("agent_model_fallbacks", {}).get("qa"),
        )
        qa = qa_result.payload.model_dump()
        decision_payload["risk_flags"] = qa["risk_flags"]
        if qa["decision"] != "approve" and qa.get("rewrite_message_to_user"):
            decision_payload["message_to_user"] = qa["rewrite_message_to_user"]
        decision_model = DecisionModel.model_validate(decision_payload)
        lead_score, score_breakdown = compute_lead_score_with_breakdown(
            decision_model,
            state.get("scoring_weights"),
        )
        decision_payload = decision_model.model_copy(update={"lead_score": lead_score}).model_dump()

        routing = state.get("routing", []) + ["qa"]
        agent_runs = {
            **dict(state.get("agent_runs", {})),
            "qa": _build_agent_run(
                agent="qa",
                provider=qa_result.provider,
                model_used=qa_result.model_used,
                fallback_model=qa_result.fallback_model,
                fallback_reason=qa_result.fallback_reason,
            ),
        }
        return {
            **state,
            "qa": qa,
            "decision": decision_payload,
            "score_breakdown": score_breakdown,
            "agent_runs": agent_runs,
            "routing": routing,
        }

    async def analyst_node(state: AgentState) -> AgentState:
        decision_payload = DecisionModel.model_validate(state["decision"])
        decision_stage = str(decision_payload.stage or lead.stage)
        playbook_meta = _build_playbook_meta(state.get("playbook_context", {}), decision_stage)
        analyst_result = await summarize_turn_analyst(
            user_message=state["user_message"],
            decision=decision_payload,
            retrieval=state.get("retrieval_sources", []),
            tool_calls=state.get("tool_calls", []),
            qa_review=state.get("qa", {}),
            routing_nodes=state.get("routing", []),
            llm_provider=runtime_config["llm_provider"],
            llm_api_key=runtime_config["llm_api_key"],
            llm_api_base=runtime_config["llm_api_base"],
            model_name=state.get("agent_models", {}).get("analyst"),
            model_fallback=state.get("agent_model_fallbacks", {}).get("analyst"),
            long_context_model=runtime_config["routing"].get("model_long_context"),
            long_context_fallback=runtime_config["routing"].get("model_long_context_fallback"),
        )
        analyst_payload = analyst_result.payload.model_dump()
        analyst = {
            **analyst_payload,
            "agent_models": state.get("agent_models", {}),
            "playbook_applied": bool(state.get("playbook_context", {}).get("playbook_applied")),
            "playbook": playbook_meta,
            "score_breakdown": state.get("score_breakdown", {}),
        }
        routing = state.get("routing", []) + ["analyst"]
        agent_runs = {
            **dict(state.get("agent_runs", {})),
            "analyst": _build_agent_run(
                agent="analyst",
                provider=analyst_result.provider,
                model_used=analyst_result.model_used,
                fallback_model=analyst_result.fallback_model,
                fallback_reason=analyst_result.fallback_reason,
            ),
        }
        return {**state, "analyst": analyst, "agent_runs": agent_runs, "routing": routing}

    def route_after_supervisor(state: AgentState) -> str:
        if state.get("needs_rag"):
            return "retriever"
        if state.get("needs_tool"):
            return "tool_executor"
        return "sales"

    def route_after_retriever(state: AgentState) -> str:
        if state.get("needs_tool"):
            return "tool_executor"
        return "sales"

    graph = StateGraph(AgentState)
    graph.add_node("supervisor", supervisor_node)
    graph.add_node("retriever", retriever_node)
    graph.add_node("tool_executor", tool_node)
    graph.add_node("sales", sales_node)
    graph.add_node("qa", qa_node)
    graph.add_node("analyst", analyst_node)

    graph.add_edge(START, "supervisor")
    graph.add_conditional_edges(
        "supervisor",
        route_after_supervisor,
        {"retriever": "retriever", "tool_executor": "tool_executor", "sales": "sales"},
    )
    graph.add_conditional_edges(
        "retriever",
        route_after_retriever,
        {"tool_executor": "tool_executor", "sales": "sales"},
    )
    graph.add_edge("tool_executor", "sales")
    graph.add_edge("sales", "qa")
    graph.add_edge("qa", "analyst")
    graph.add_edge("analyst", END)

    app = graph.compile()
    final_state = await app.ainvoke(
        {
            "conversation_id": conversation_id,
            "lead_id": lead.id,
            "user_message": user_message,
            "agent_runs": {},
        }
    )

    decision = DecisionModel.model_validate(final_state["decision"])
    playbook_meta = _build_playbook_meta(final_state.get("playbook_context", {}), decision.stage)
    score_breakdown = final_state.get("score_breakdown", {})
    routing_nodes = final_state.get("routing", [])
    return AgentTurnResult(
        message_to_user=decision.message_to_user,
        decision=decision,
        routing={
            "nodes": routing_nodes,
            "playbook_applied": bool(final_state.get("playbook_context", {}).get("playbook_applied")),
            "playbook_version": playbook_meta.get("version"),
        },
        retrieval={"sources": final_state.get("retrieval_sources", [])},
        retrieval_meta=final_state.get("retrieval_meta", {}),
        tool_calls=final_state.get("tool_calls", []),
        qa=final_state.get("qa", {}),
        analyst=final_state.get("analyst", {}),
        sales_provider=final_state.get("sales_provider", "unknown"),
        stream_strategy=final_state.get("stream_strategy", "none"),
        agent_models=final_state.get("agent_models", {}),
        agent_model_fallbacks=final_state.get("agent_model_fallbacks", {}),
        agent_runs=final_state.get("agent_runs", {}),
        playbook_meta=playbook_meta,
        score_breakdown=score_breakdown if isinstance(score_breakdown, dict) else {},
    )
