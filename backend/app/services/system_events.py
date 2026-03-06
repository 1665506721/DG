from __future__ import annotations

from typing import Any

from app.models import SystemEvent


async def append_system_event(db, *, event_type: str, payload: dict[str, Any] | None = None, flush: bool = False) -> SystemEvent:
    record = SystemEvent(
        event_type=event_type,
        payload=dict(payload or {}),
    )
    db.add(record)
    if flush and hasattr(db, "flush"):
        await db.flush()
    return record
