from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import SystemEvent

router = APIRouter(prefix="/api/system/events", tags=["system-events"], dependencies=[Depends(require_admin)])


@router.get("")
async def list_system_events(
    event_type: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
):
    query = select(SystemEvent).order_by(desc(SystemEvent.created_at)).limit(limit)
    if event_type:
        query = query.where(SystemEvent.event_type == event_type)

    rows = await db.execute(query)
    return [
        {
            "id": item.id,
            "event_type": item.event_type,
            "payload": item.payload,
            "created_at": item.created_at.isoformat(),
        }
        for item in rows.scalars().all()
    ]
