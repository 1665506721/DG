from fastapi import APIRouter, Depends
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import Task
from app.services.automation_engine import AUTOMATION_RULES

router = APIRouter(prefix="/api/automations", tags=["automations"], dependencies=[Depends(require_admin)])


@router.get("/rules")
async def list_automation_rules():
    return AUTOMATION_RULES


@router.get("/tasks")
async def list_automation_tasks(db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(Task).order_by(desc(Task.created_at)).limit(200))
    return [
        {
            "id": task.id,
            "lead_id": task.lead_id,
            "title": task.title,
            "status": task.status,
            "due_at": task.due_at.isoformat() if task.due_at else None,
            "created_at": task.created_at.isoformat(),
        }
        for task in rows.scalars().all()
    ]
