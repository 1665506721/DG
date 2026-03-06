import csv
import io
import json
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import (
    AuditLog,
    Conversation,
    Event,
    ExportAuditLog,
    Lead,
    Message,
    Task,
    ToolCallLog,
)

router = APIRouter(prefix="/api/exports", tags=["exports"], dependencies=[Depends(require_admin)])

EXPORT_SPECS = {
    "leads": (Lead, ["id", "visitor_id", "name", "email", "phone", "stage", "score", "tags", "created_at", "updated_at"]),
    "conversations": (Conversation, ["id", "lead_id", "status", "created_at", "updated_at"]),
    "messages": (Message, ["id", "conversation_id", "role", "content", "decision_json", "created_at"]),
    "events": (Event, ["id", "lead_id", "conversation_id", "event_type", "payload", "created_at"]),
    "tasks": (Task, ["id", "lead_id", "title", "status", "due_at", "created_at"]),
    "tool_call_logs": (
        ToolCallLog,
        ["id", "conversation_id", "message_id", "tool_name", "input_json", "output_json", "status", "created_at"],
    ),
    "audit_logs": (
        AuditLog,
        [
            "id",
            "conversation_id",
            "lead_id",
            "user_message",
            "assistant_message",
            "decision_json",
            "routing_json",
            "retrieval_json",
            "tool_calls_json",
            "qa_json",
            "analyst_json",
            "created_at",
        ],
    ),
}


def _serialize(value):
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


@router.get("")
async def list_export_types():
    return {"types": sorted(EXPORT_SPECS.keys())}


@router.get("/{export_type}.csv")
async def export_csv(export_type: str, admin: str = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    spec = EXPORT_SPECS.get(export_type)
    if spec is None:
        raise HTTPException(status_code=404, detail="unsupported export type")

    model, columns = spec
    rows = (await db.execute(select(model).order_by(desc(model.id)))).scalars().all()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(columns)
    for row in rows:
        writer.writerow([_serialize(getattr(row, col)) for col in columns])

    db.add(
        ExportAuditLog(
            exported_by=admin,
            export_type=export_type,
            filters={"scope": "all"},
        )
    )
    await db.commit()

    data = output.getvalue().encode("utf-8-sig")
    filename = f"{export_type}_{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}.csv"
    return StreamingResponse(
        iter([data]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
