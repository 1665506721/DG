from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import AuditLog, Conversation, Event, Lead, Task
from app.schemas import LeadCreateRequest, LeadPatchRequest

router = APIRouter(prefix="/api/leads", tags=["leads"], dependencies=[Depends(require_admin)])


@router.get("")
async def list_leads(db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(Lead).order_by(Lead.updated_at.desc()))
    return [
        {
            "id": lead.id,
            "name": lead.name,
            "email": lead.email,
            "phone": lead.phone,
            "stage": lead.stage,
            "score": lead.score,
            "tags": lead.tags,
        }
        for lead in rows.scalars().all()
    ]


@router.post("")
async def create_lead(payload: LeadCreateRequest, db: AsyncSession = Depends(get_db)):
    lead = Lead(
        name=payload.name,
        email=payload.email,
        phone=payload.phone,
        stage=payload.stage,
        score=0,
        tags=payload.tags,
    )
    db.add(lead)
    await db.flush()
    await db.commit()
    return {
        "id": lead.id,
        "name": lead.name,
        "email": lead.email,
        "phone": lead.phone,
        "stage": lead.stage,
        "score": lead.score,
        "tags": lead.tags,
    }


@router.patch("/{lead_id}")
async def patch_lead(lead_id: int, payload: LeadPatchRequest, db: AsyncSession = Depends(get_db)):
    lead = await db.get(Lead, lead_id)
    if lead is None:
        raise HTTPException(status_code=404, detail="lead not found")

    if payload.name is not None:
        lead.name = payload.name
    if payload.email is not None:
        lead.email = payload.email
    if payload.phone is not None:
        lead.phone = payload.phone
    if payload.stage is not None:
        lead.stage = payload.stage
    if payload.score is not None:
        lead.score = payload.score
    if payload.tags is not None:
        lead.tags = payload.tags

    await db.commit()
    return {
        "id": lead.id,
        "name": lead.name,
        "email": lead.email,
        "phone": lead.phone,
        "stage": lead.stage,
        "score": lead.score,
        "tags": lead.tags,
    }


@router.get("/{lead_id}")
async def get_lead(lead_id: int, db: AsyncSession = Depends(get_db)):
    lead = await db.get(Lead, lead_id)
    if lead is None:
        raise HTTPException(status_code=404, detail="lead not found")

    conversations = (
        await db.execute(
            select(Conversation).where(Conversation.lead_id == lead_id).order_by(desc(Conversation.created_at))
        )
    ).scalars().all()
    tasks = (
        await db.execute(select(Task).where(Task.lead_id == lead_id).order_by(desc(Task.created_at)).limit(20))
    ).scalars().all()
    events = (
        await db.execute(select(Event).where(Event.lead_id == lead_id).order_by(desc(Event.created_at)).limit(40))
    ).scalars().all()
    latest_audit = (
        await db.execute(
            select(AuditLog).where(AuditLog.lead_id == lead_id).order_by(desc(AuditLog.created_at)).limit(1)
        )
    ).scalar_one_or_none()

    return {
        "id": lead.id,
        "name": lead.name,
        "email": lead.email,
        "phone": lead.phone,
        "stage": lead.stage,
        "score": lead.score,
        "tags": lead.tags,
        "conversations": [
            {
                "id": item.id,
                "status": item.status,
                "created_at": item.created_at.isoformat(),
            }
            for item in conversations
        ],
        "tasks": [
            {
                "id": item.id,
                "title": item.title,
                "status": item.status,
                "due_at": item.due_at.isoformat() if item.due_at else None,
                "created_at": item.created_at.isoformat(),
            }
            for item in tasks
        ],
        "events": [
            {
                "id": item.id,
                "event_type": item.event_type,
                "payload": item.payload,
                "created_at": item.created_at.isoformat(),
            }
            for item in events
        ],
        "latest_decision": latest_audit.decision_json if latest_audit else None,
    }
