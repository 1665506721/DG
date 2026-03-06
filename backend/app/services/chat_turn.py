from __future__ import annotations

import asyncio
import json
import logging
from contextlib import suppress
from typing import AsyncIterator

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.runtime import AgentTurnResult, run_agent_turn
from app.models import AuditLog, Conversation, Event, Lead, Message
from app.schemas import DecisionModel
from app.services.automation_engine import evaluate_automations
from app.services.system_events import append_system_event

LOGGER = logging.getLogger(__name__)


def _score_delta(intent: str) -> int:
    score_map = {
        "pricing": 20,
        "schedule": 15,
        "case": 10,
        "comparison": 8,
        "faq": 5,
        "refund": -20,
        "complaint": -15,
    }
    return score_map.get(intent, 0)


def _normalize_decision_json(payload):
    if payload is None or not isinstance(payload, dict):
        return payload

    meta = payload.get("_meta")
    try:
        normalized = DecisionModel.model_validate(payload).model_dump()
        if isinstance(meta, dict):
            normalized["_meta"] = meta
        return normalized
    except Exception:
        LOGGER.warning("failed to normalize decision_json", exc_info=True)
        return payload


def _decision_event_payload(result: AgentTurnResult) -> dict:
    payload = result.decision.model_dump()
    sales_run = result.agent_runs.get("sales", {})
    meta = {
        "provider": result.sales_provider,
        "model_used": sales_run.get("model_used"),
        "fallback_model": sales_run.get("fallback_model"),
        "fallback_reason": sales_run.get("fallback_reason"),
        "stream_strategy": result.stream_strategy,
        "agent_models": result.agent_models,
        "agent_model_fallbacks": result.agent_model_fallbacks,
        "agent_runs": result.agent_runs,
    }
    if result.playbook_meta:
        meta["playbook"] = result.playbook_meta
    if result.score_breakdown:
        meta["score_breakdown"] = result.score_breakdown
    if result.retrieval_meta:
        meta["retrieval"] = result.retrieval_meta
    payload["_meta"] = meta
    return payload


async def _load_turn_context(db: AsyncSession, conversation_id: int) -> tuple[Conversation, Lead]:
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None:
        raise ValueError("conversation not found")

    lead = await db.get(Lead, conversation.lead_id)
    if lead is None:
        raise ValueError("lead not found")
    return conversation, lead


def _detect_handoff_reason(result: AgentTurnResult) -> str | None:
    """Return a reason string if the turn should trigger a handoff, else None."""
    decision = result.decision

    if decision.next_action == "handoff":
        return "agent_requested_handoff"

    if decision.lead_score >= 80:
        return "high_intent_lead"

    if decision.intent == "complaint":
        return "complaint_detected"

    if decision.risk_flags:
        return f"risk_flags:{','.join(decision.risk_flags)}"

    return None


async def _persist_turn_result(
    db: AsyncSession,
    *,
    conversation_id: int,
    lead: Lead,
    user_message: str,
    result: AgentTurnResult,
) -> None:
    decision_payload = result.decision.model_dump()
    decision_payload["_meta"] = _decision_event_payload(result)["_meta"]

    assistant_message = Message(
        conversation_id=conversation_id,
        role="assistant",
        content=result.message_to_user,
        decision_json=decision_payload,
    )
    db.add(assistant_message)
    await db.flush()

    lead.stage = result.decision.stage
    lead.score = max(0, min(100, lead.score + _score_delta(result.decision.intent)))
    automation_actions = await evaluate_automations(
        db,
        lead=lead,
        conversation_id=conversation_id,
        decision=result.decision,
    )
    result.analyst["automations"] = automation_actions
    result.analyst.setdefault("playbook", result.playbook_meta)
    result.analyst.setdefault("score_breakdown", result.score_breakdown)

    db.add(
        AuditLog(
            conversation_id=conversation_id,
            lead_id=lead.id,
            user_message=user_message,
            assistant_message=result.message_to_user,
            decision_json=decision_payload,
            routing_json=result.routing,
            retrieval_json=result.retrieval,
            tool_calls_json={"calls": result.tool_calls},
            qa_json=result.qa,
            analyst_json=result.analyst,
        )
    )

    for agent_name, agent_run in result.agent_runs.items():
        provider = str(agent_run.get("provider") or "")
        fallback_reason = agent_run.get("fallback_reason")
        if provider == "openai" and not fallback_reason:
            continue
        await append_system_event(
            db,
            event_type="agent.fallback",
            payload={
                "conversation_id": conversation_id,
                "lead_id": lead.id,
                "agent": agent_name,
                "provider": provider,
                "model_used": agent_run.get("model_used"),
                "fallback_model": agent_run.get("fallback_model"),
                "fallback_reason": fallback_reason or "non_openai_provider",
            },
        )

    for call in result.tool_calls:
        output = call.get("output") if isinstance(call, dict) else None
        if not isinstance(output, dict) or output.get("success") is not False:
            continue
        await append_system_event(
            db,
            event_type="tool.execution_failed",
            payload={
                "conversation_id": conversation_id,
                "lead_id": lead.id,
                "tool_name": call.get("tool_name"),
                "error_code": output.get("error_code"),
                "message": output.get("message"),
            },
        )

    # ── Handoff detection ──
    handoff_reason = _detect_handoff_reason(result)
    if handoff_reason:
        conversation = await db.get(Conversation, conversation_id)
        if conversation is not None:
            conversation.status = "pending_handoff"
            conversation.handoff_reason = handoff_reason
        db.add(
            Event(
                lead_id=lead.id,
                conversation_id=conversation_id,
                event_type="handoff_requested",
                payload={
                    "reason": handoff_reason,
                    "lead_score": result.decision.lead_score,
                    "intent": result.decision.intent,
                    "risk_flags": result.decision.risk_flags,
                },
            )
        )

    await db.commit()


async def process_turn(
    db: AsyncSession,
    conversation_id: int,
    user_message: str,
) -> AgentTurnResult:
    _, lead = await _load_turn_context(db, conversation_id)

    db.add(Message(conversation_id=conversation_id, role="user", content=user_message))
    await db.flush()

    result = await run_agent_turn(db, conversation_id=conversation_id, lead=lead, user_message=user_message)
    await _persist_turn_result(
        db,
        conversation_id=conversation_id,
        lead=lead,
        user_message=user_message,
        result=result,
    )
    return result


async def stream_result(result: AgentTurnResult):
    text = result.message_to_user
    for idx in range(0, len(text), 20):
        chunk = text[idx : idx + 20]
        payload = {"type": "chunk", "value": chunk}
        yield f"event: chunk\ndata: {json.dumps(payload)}\n\n"
        await asyncio.sleep(0.02)

    yield f"event: decision\ndata: {json.dumps(_decision_event_payload(result))}\n\n"
    yield "event: done\ndata: {\"ok\": true}\n\n"


async def stream_turn(
    db: AsyncSession,
    *,
    conversation_id: int,
    user_message: str,
    dry_run: bool = False,
) -> AsyncIterator[str]:
    _, lead = await _load_turn_context(db, conversation_id)

    db.add(Message(conversation_id=conversation_id, role="user", content=user_message))
    await db.flush()

    queue: asyncio.Queue[str] = asyncio.Queue()

    async def on_chunk(chunk: str) -> None:
        if chunk:
            await queue.put(chunk)

    async def event_stream() -> AsyncIterator[str]:
        task = asyncio.create_task(
            run_agent_turn(
                db,
                conversation_id=conversation_id,
                lead=lead,
                user_message=user_message,
                stream_callback=on_chunk,
                dry_run=dry_run,
            )
        )
        try:
            while True:
                if task.done() and queue.empty():
                    break
                try:
                    chunk = await asyncio.wait_for(queue.get(), timeout=0.1)
                except asyncio.TimeoutError:
                    continue
                payload = {"type": "chunk", "value": chunk}
                yield f"event: chunk\ndata: {json.dumps(payload)}\n\n"

            result = await task
            await _persist_turn_result(
                db,
                conversation_id=conversation_id,
                lead=lead,
                user_message=user_message,
                result=result,
            )

            yield f"event: decision\ndata: {json.dumps(_decision_event_payload(result))}\n\n"
            yield "event: done\ndata: {\"ok\": true}\n\n"
        except Exception:
            if not task.done():
                task.cancel()
                with suppress(Exception):
                    await task
            await db.rollback()
            raise

    return event_stream()


async def list_recent_messages(db: AsyncSession, conversation_id: int) -> list[dict]:
    rows = await db.execute(
        select(Message).where(Message.conversation_id == conversation_id).order_by(Message.created_at.asc())
    )
    return [
        {
            "id": item.id,
            "role": item.role,
            "content": item.content,
            "created_at": item.created_at.isoformat(),
            "decision_json": _normalize_decision_json(item.decision_json),
        }
        for item in rows.scalars().all()
    ]
