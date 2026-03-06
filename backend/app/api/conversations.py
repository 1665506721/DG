from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.responses import StreamingResponse

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import AuditLog, Conversation, Event, Lead, Meeting, Message
from app.schemas import HandoffRequest, ReleaseRequest, ReplayTurnRequest, UserMessageRequest
from app.services.chat_turn import _decision_event_payload
from app.services.chat_turn import _normalize_decision_json
from app.services.chat_turn import list_recent_messages, process_turn, stream_turn
from app.services.retrieval_snapshot import normalize_retrieval_evidence
from app.agents.runtime import run_agent_turn

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


@router.get("", dependencies=[Depends(require_admin)])
async def list_conversations(db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(Conversation).order_by(Conversation.updated_at.desc()))
    conversations = rows.scalars().all()

    lead_ids = [c.lead_id for c in conversations]
    lead_map: dict[int, Lead] = {}
    if lead_ids:
        lead_rows = await db.execute(select(Lead).where(Lead.id.in_(lead_ids)))
        lead_map = {lead.id: lead for lead in lead_rows.scalars().all()}

    return [
        {
            "id": c.id,
            "lead_id": c.lead_id,
            "status": c.status,
            "assigned_to": c.assigned_to,
            "handoff_reason": c.handoff_reason,
            "lead_name": lead_map.get(c.lead_id).name if lead_map.get(c.lead_id) else None,
            "lead_stage": lead_map.get(c.lead_id).stage if lead_map.get(c.lead_id) else None,
        }
        for c in conversations
    ]


@router.post("", dependencies=[Depends(require_admin)])
async def create_conversation(lead_id: int, db: AsyncSession = Depends(get_db)):
    lead = await db.get(Lead, lead_id)
    if not lead:
        raise HTTPException(status_code=404, detail="lead not found")
        
    conversation = Conversation(lead_id=lead_id, status="open")
    db.add(conversation)
    await db.commit()
    await db.refresh(conversation)
    return {
        "id": conversation.id,
        "lead_id": conversation.lead_id,
        "status": conversation.status,
    }


@router.get("/{conversation_id}", dependencies=[Depends(require_admin)])
async def get_conversation(conversation_id: int, db: AsyncSession = Depends(get_db)):
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="conversation not found")

    messages = await list_recent_messages(db, conversation_id)
    latest_audit = (
        await db.execute(
            select(AuditLog).where(AuditLog.conversation_id == conversation_id).order_by(desc(AuditLog.created_at)).limit(1)
        )
    ).scalar_one_or_none()
    latest_meeting = (
        await db.execute(
            select(Meeting).where(Meeting.conversation_id == conversation_id).order_by(desc(Meeting.created_at)).limit(1)
        )
    ).scalar_one_or_none()
    latest_meeting_payload = None
    if (
        latest_meeting is not None
        and hasattr(latest_meeting, "id")
        and hasattr(latest_meeting, "status")
        and hasattr(latest_meeting, "title")
    ):
        latest_meeting_payload = {
            "id": latest_meeting.id,
            "status": latest_meeting.status,
            "title": latest_meeting.title,
            "start_time": latest_meeting.start_time.isoformat() if latest_meeting.start_time else None,
            "contact": latest_meeting.contact,
        }
    events = (
        await db.execute(
            select(Event).where(Event.conversation_id == conversation_id).order_by(desc(Event.created_at)).limit(40)
        )
    ).scalars().all()
    event_payloads = []
    for item in events:
        if not hasattr(item, "event_type") or not hasattr(item, "payload"):
            continue
        event_payloads.append(
            {
                "id": getattr(item, "id", None),
                "event_type": item.event_type,
                "payload": item.payload,
                "created_at": item.created_at.isoformat() if getattr(item, "created_at", None) else None,
            }
        )
    return {
        "id": conversation.id,
        "lead_id": conversation.lead_id,
        "status": conversation.status,
        "assigned_to": conversation.assigned_to,
        "handoff_reason": conversation.handoff_reason,
        "messages": messages,
        "retrieval": normalize_retrieval_evidence(latest_audit.retrieval_json if latest_audit else None),
        "latest_meeting": latest_meeting_payload,
        "events": event_payloads,
    }


@router.post("/{conversation_id}/messages")
async def post_message(conversation_id: int, payload: UserMessageRequest, db: AsyncSession = Depends(get_db)):
    try:
        result = await process_turn(db, conversation_id=conversation_id, user_message=payload.content)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    decision_payload = _normalize_decision_json(_decision_event_payload(result))
    return {
        "message": result.message_to_user,
        "decision": decision_payload,
        "retrieval": normalize_retrieval_evidence(result.retrieval),
        "tool_calls": {"calls": result.tool_calls},
    }


@router.post("/{conversation_id}/replay", dependencies=[Depends(require_admin)])
async def replay_turn(conversation_id: int, payload: ReplayTurnRequest, db: AsyncSession = Depends(get_db)):
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="conversation not found")
    lead = await db.get(Lead, conversation.lead_id)
    if lead is None:
        raise HTTPException(status_code=404, detail="lead not found")

    if payload.source_message_id is not None:
        source = await db.get(Message, payload.source_message_id)
        if source is None or source.conversation_id != conversation_id or source.role != "user":
            raise HTTPException(status_code=404, detail="source message not found")

    result = await run_agent_turn(
        db,
        conversation_id=conversation_id,
        lead=lead,
        user_message=payload.user_message,
        dry_run=payload.dry_run,
    )
    await db.rollback()

    decision_payload = _normalize_decision_json(_decision_event_payload(result))
    return {
        "replay": True,
        "conversation_id": conversation_id,
        "source_message_id": payload.source_message_id,
        "user_message": payload.user_message,
        "assistant_message": result.message_to_user,
        "decision": decision_payload,
        "retrieval": normalize_retrieval_evidence(result.retrieval),
        "tool_calls": {"calls": result.tool_calls},
        "qa": result.qa,
        "analyst": result.analyst,
        "replay_meta": {
            "dry_run": payload.dry_run,
            "side_effects_blocked": payload.dry_run,
            "note": "Tool calls are simulated and will not persist side effects." if payload.dry_run else "Dry-run disabled.",
        },
    }


@router.get("/{conversation_id}/assistant/stream")
async def stream_assistant_reply(
    conversation_id: int,
    message: str = Query(min_length=1),
    db: AsyncSession = Depends(get_db),
):
    try:
        event_stream = await stream_turn(db, conversation_id=conversation_id, user_message=message)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return StreamingResponse(event_stream, media_type="text/event-stream")


@router.post("/{conversation_id}/handoff", dependencies=[Depends(require_admin)])
async def handoff_conversation(
    conversation_id: int,
    payload: HandoffRequest,
    db: AsyncSession = Depends(get_db),
):
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="conversation not found")

    conversation.status = "human_active"
    conversation.assigned_to = payload.assigned_to
    conversation.handoff_reason = payload.reason or conversation.handoff_reason

    db.add(
        Event(
            lead_id=conversation.lead_id,
            conversation_id=conversation_id,
            event_type="handoff_accepted",
            payload={
                "assigned_to": payload.assigned_to,
                "reason": payload.reason,
            },
        )
    )
    await db.commit()
    return {
        "ok": True,
        "conversation_id": conversation_id,
        "status": conversation.status,
        "assigned_to": conversation.assigned_to,
    }


@router.post("/{conversation_id}/release", dependencies=[Depends(require_admin)])
async def release_conversation(
    conversation_id: int,
    payload: ReleaseRequest,
    db: AsyncSession = Depends(get_db),
):
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="conversation not found")

    previous_assignee = conversation.assigned_to
    conversation.status = "open"
    conversation.assigned_to = None
    conversation.handoff_reason = None

    db.add(
        Event(
            lead_id=conversation.lead_id,
            conversation_id=conversation_id,
            event_type="handoff_released",
            payload={
                "released_by": previous_assignee,
                "reason": payload.reason,
            },
        )
    )
    await db.commit()
    return {
        "ok": True,
        "conversation_id": conversation_id,
        "status": conversation.status,
    }
