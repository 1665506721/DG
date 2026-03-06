import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.responses import StreamingResponse

from app.core.config import settings
from app.db.session import get_db
from app.models import Conversation, Event, Lead, SystemEvent
from app.schemas import (
    WidgetEventRequest,
    WidgetLeadCaptureRequest,
    WidgetMessageRequest,
    WidgetSessionCreateRequest,
    ProactiveTriggerRequest,
    build_rate_limited_payload,
)
from app.services.chat_turn import process_turn, stream_turn
from app.services.widget_rate_limiter import WIDGET_RATE_LIMITER

router = APIRouter(prefix="/api/widget", tags=["widget"])
logger = logging.getLogger(__name__)


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


async def _log_rate_limited_event(
    db: AsyncSession,
    *,
    lead_id: int | None,
    conversation_id: int | None,
    visitor_id: str | None,
    ip: str,
    path: str,
    limit_policy: str,
    retry_after_seconds: int,
) -> None:
    payload = build_rate_limited_payload(
        visitor_id=visitor_id,
        ip=ip,
        path=path,
        limit_policy=limit_policy,
        retry_after_seconds=retry_after_seconds,
        lead_id=lead_id,
        conversation_id=conversation_id,
    )
    if lead_id is None or conversation_id is None:
        db.add(
            SystemEvent(
                event_type="rate_limited",
                payload=payload,
            )
        )
        await db.commit()
        logger.warning("event_type=rate_limited payload=%s", payload)
        return

    db.add(
        Event(
            lead_id=lead_id,
            conversation_id=conversation_id,
            event_type="rate_limited",
            payload=payload,
        )
    )
    await db.commit()


async def _enforce_rate_limit(
    request: Request,
    db: AsyncSession,
    *,
    visitor_id: str | None,
    lead_id: int | None = None,
    conversation_id: int | None = None,
) -> JSONResponse | None:
    if not settings.widget_rate_limit_enabled:
        return None

    ip = _client_ip(request)
    if visitor_id:
        limit = settings.widget_rate_limit_visitor_per_min
        key = f"widget:visitor:{visitor_id}"
        policy = f"visitor_per_min:{limit}"
    else:
        limit = settings.widget_rate_limit_ip_per_min
        key = f"widget:ip:{ip}"
        policy = f"ip_per_min:{limit}"

    allowed, retry_after = WIDGET_RATE_LIMITER.consume(key=key, limit=limit, window_seconds=60)
    if allowed:
        return None

    await _log_rate_limited_event(
        db,
        lead_id=lead_id,
        conversation_id=conversation_id,
        visitor_id=visitor_id,
        ip=ip,
        path=request.url.path,
        limit_policy=policy,
        retry_after_seconds=retry_after,
    )
    return JSONResponse(
        status_code=429,
        content={
            "error_code": "RATE_LIMITED",
            "retry_after_seconds": retry_after,
            "message": "Too many requests. Please retry later.",
        },
        headers={"Retry-After": str(retry_after)},
    )


@router.post("/sessions")
async def create_widget_session(
    payload: WidgetSessionCreateRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    denied = await _enforce_rate_limit(
        request,
        db,
        visitor_id=payload.visitor_id,
        lead_id=None,
        conversation_id=None,
    )
    if denied is not None:
        return denied

    existing = await db.execute(
        select(Conversation, Lead)
        .join(Lead, Lead.id == Conversation.lead_id)
        .where(Lead.visitor_id == payload.visitor_id, Conversation.status == "open")
        .order_by(desc(Conversation.updated_at))
        .limit(1)
    )
    pair = existing.first()
    if pair is not None:
        conversation, lead = pair
        return {
            "lead_id": lead.id,
            "conversation_id": conversation.id,
            "visitor_id": payload.visitor_id,
            "reused": True,
        }

    lead = Lead(
        visitor_id=payload.visitor_id,
        name=payload.name,
        email=payload.email,
        phone=payload.phone,
        stage="new",
        score=0,
        tags={"visitor_id": payload.visitor_id, "source": "widget"},
    )
    db.add(lead)
    await db.flush()

    conversation = Conversation(lead_id=lead.id, status="open")
    db.add(conversation)
    await db.commit()

    return {
        "lead_id": lead.id,
        "conversation_id": conversation.id,
        "visitor_id": payload.visitor_id,
        "reused": False,
    }


@router.post("/proactive-trigger")
async def widget_proactive_trigger(
    payload: ProactiveTriggerRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    # 1. Reuse or Create session (same logic as /sessions but more compact)
    existing = await db.execute(
        select(Conversation, Lead)
        .join(Lead, Lead.id == Conversation.lead_id)
        .where(Lead.visitor_id == payload.visitor_id, Conversation.status == "open")
        .order_by(desc(Conversation.updated_at))
        .limit(1)
    )
    pair = existing.first()
    if pair is not None:
        conversation, lead = pair
    else:
        lead = Lead(
            visitor_id=payload.visitor_id,
            stage="new",
            score=0,
            tags={"visitor_id": payload.visitor_id, "source": "proactive_widget"},
        )
        db.add(lead)
        await db.flush()
        conversation = Conversation(lead_id=lead.id, status="open")
        db.add(conversation)
        await db.flush()

    # Rate limiting
    denied = await _enforce_rate_limit(
        request,
        db,
        visitor_id=payload.visitor_id,
        lead_id=lead.id,
        conversation_id=conversation.id,
    )
    if denied is not None:
        return denied

    # 2. Check if we already sent a proactive message recently to avoid spam
    recent_proactive = await db.execute(
        select(Event)
        .where(
            Event.conversation_id == conversation.id,
            Event.event_type == "proactive_trigger",
        )
        .order_by(desc(Event.created_at))
        .limit(1)
    )
    if recent_proactive.scalar_one_or_none():
        return {"ok": True, "skipped": "already_triggered"}

    # 3. Generate proactive greeting
    greeting = _generate_proactive_greeting(payload.trigger_type, payload.context)

    # 4. Save message and event
    from app.models import Message
    from datetime import datetime
    
    db.add(
        Message(
            conversation_id=conversation.id,
            role="assistant",
            content=greeting,
            decision_json={"intent": "proactive_greeting", "stage": lead.stage},
        )
    )
    db.add(
        Event(
            lead_id=lead.id,
            conversation_id=conversation.id,
            event_type="proactive_trigger",
            payload={"trigger_type": payload.trigger_type, "context": payload.context},
        )
    )
    await db.commit()

    return {
        "ok": True,
        "conversation_id": conversation.id,
        "message": greeting,
    }


def _generate_proactive_greeting(trigger_type: str, context: dict) -> str:
    """Simple logic to generate a greeting. In production, this would call an LLM."""
    if trigger_type == "pricing_dwell":
        return "\u770b\u5230\u60a8\u5728\u5173\u6ce8\u4ef7\u683c\u65b9\u6848\uff0c\u9700\u8981\u6211\u4e3a\u60a8\u4ecb\u7ecd\u4e0d\u540c\u7248\u672c\u7684\u6838\u5fc3\u5dee\u5f02\u5417\uff1f"
    if trigger_type == "repeat_visit":
        return "\u6b22\u8fce\u56de\u6765\uff01\u5f88\u9ad8\u5174\u518d\u6b21\u89c1\u5230\u60a8\uff0c\u6709\u4ec0\u4e48\u6211\u53ef\u4ee5\u5e2e\u60a8\u7684\u5417\uff1f"
    if trigger_type == "cart_abandon":
        return "\u60a8\u7684\u8d2d\u7269\u8f66\u8fd8\u6709\u672a\u7ed3\u7b97\u7684\u9879\u76ee\uff0c\u73b0\u5728\u4e0b\u5355\u53ef\u4eab\u53d7\u9650\u65f6\u6298\u6263\u3002"
    return "\u60a8\u597d\uff01\u6211\u662f\u60a8\u7684\u667a\u80fd\u9500\u552e\u52a9\u7406\uff0c\u6709\u4ec0\u4e48\u53ef\u4ee5\u5e2e\u60a8\u7684\uff1f"


@router.post("/conversations/{conversation_id}/messages")
async def widget_send_message(
    conversation_id: int,
    payload: WidgetMessageRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    conversation = await db.get(Conversation, conversation_id)
    lead = await db.get(Lead, conversation.lead_id) if conversation else None
    denied = await _enforce_rate_limit(
        request,
        db,
        visitor_id=lead.visitor_id if lead else None,
        lead_id=lead.id if lead else None,
        conversation_id=conversation.id if conversation else None,
    )
    if denied is not None:
        return denied

    try:
        result = await process_turn(db, conversation_id=conversation_id, user_message=payload.content)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return {
        "message": result.message_to_user,
        "decision": result.decision.model_dump(),
    }


@router.get("/conversations/{conversation_id}/stream")
async def widget_stream_reply(
    conversation_id: int,
    request: Request,
    message: str = Query(min_length=1),
    db: AsyncSession = Depends(get_db),
):
    conversation = await db.get(Conversation, conversation_id)
    lead = await db.get(Lead, conversation.lead_id) if conversation else None
    denied = await _enforce_rate_limit(
        request,
        db,
        visitor_id=lead.visitor_id if lead else None,
        lead_id=lead.id if lead else None,
        conversation_id=conversation.id if conversation else None,
    )
    if denied is not None:
        return denied

    try:
        event_stream = await stream_turn(db, conversation_id=conversation_id, user_message=message)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    return StreamingResponse(event_stream, media_type="text/event-stream")


@router.post("/events")
async def widget_event(payload: WidgetEventRequest, db: AsyncSession = Depends(get_db)):
    db.add(
        Event(
            lead_id=payload.lead_id,
            conversation_id=payload.conversation_id,
            event_type=payload.event_type,
            payload=payload.payload,
        )
    )
    await db.commit()
    return {"ok": True}


@router.patch("/leads/{lead_id}/capture")
async def widget_capture_lead(
    lead_id: int,
    payload: WidgetLeadCaptureRequest,
    db: AsyncSession = Depends(get_db),
):
    lead = await db.get(Lead, lead_id)
    if lead is None:
        raise HTTPException(status_code=404, detail="lead not found")

    if payload.name is not None:
        lead.name = payload.name
    if payload.email is not None:
        lead.email = payload.email
    if payload.phone is not None:
        lead.phone = payload.phone

    convo_rows = await db.execute(
        select(Conversation).where(Conversation.lead_id == lead_id).order_by(desc(Conversation.updated_at)).limit(1)
    )
    conversation = convo_rows.scalar_one_or_none()

    if conversation is not None:
        db.add(
            Event(
                lead_id=lead_id,
                conversation_id=conversation.id,
                event_type="lead_captured",
                payload={"has_name": bool(lead.name), "has_email": bool(lead.email), "has_phone": bool(lead.phone)},
            )
        )

    await db.commit()
    return {
        "ok": True,
        "lead_id": lead.id,
        "name": lead.name,
        "email": lead.email,
        "phone": lead.phone,
    }


@router.get("/conversations/{conversation_id}/meta")
async def widget_conversation_meta(conversation_id: int, db: AsyncSession = Depends(get_db)):
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="conversation not found")

    lead = await db.get(Lead, conversation.lead_id)
    return {
        "conversation_id": conversation.id,
        "status": conversation.status,
        "lead": {
            "id": lead.id if lead else None,
            "stage": lead.stage if lead else None,
            "score": lead.score if lead else None,
            "name": lead.name if lead else None,
            "email": lead.email if lead else None,
            "phone": lead.phone if lead else None,
        },
    }
