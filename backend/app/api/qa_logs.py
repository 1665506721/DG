from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import AuditLog
from app.services.chat_turn import _normalize_decision_json
from app.services.retrieval_snapshot import normalize_retrieval_evidence

router = APIRouter(prefix="/api/qa/logs", tags=["qa-logs"], dependencies=[Depends(require_admin)])


@router.get("")
async def list_audit_logs(
    conversation_id: int | None = None,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
):
    limit = max(1, min(limit, 500))
    query = select(AuditLog).order_by(desc(AuditLog.created_at)).limit(limit)
    if conversation_id is not None:
        query = query.where(AuditLog.conversation_id == conversation_id)

    rows = await db.execute(query)
    return [
        {
            "id": item.id,
            "conversation_id": item.conversation_id,
            "lead_id": item.lead_id,
            "user_message": item.user_message,
            "assistant_message": item.assistant_message,
            "routing": item.routing_json,
            "retrieval": normalize_retrieval_evidence(item.retrieval_json),
            "tool_calls": item.tool_calls_json,
            "qa": item.qa_json,
            "decision": _normalize_decision_json(item.decision_json),
            "analyst": item.analyst_json,
            "created_at": item.created_at.isoformat(),
        }
        for item in rows.scalars().all()
    ]


@router.get("/{log_id}")
async def get_audit_log(log_id: int, db: AsyncSession = Depends(get_db)):
    log = await db.get(AuditLog, log_id)
    if log is None:
        raise HTTPException(status_code=404, detail="log not found")

    return {
        "id": log.id,
        "conversation_id": log.conversation_id,
        "lead_id": log.lead_id,
        "user_message": log.user_message,
        "assistant_message": log.assistant_message,
        "decision": _normalize_decision_json(log.decision_json),
        "routing": log.routing_json,
        "retrieval": normalize_retrieval_evidence(log.retrieval_json),
        "tool_calls": log.tool_calls_json,
        "qa": log.qa_json,
        "analyst": log.analyst_json,
        "created_at": log.created_at.isoformat(),
    }
