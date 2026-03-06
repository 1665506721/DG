from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings as app_settings
from app.models import Event, Lead, Task
from app.models import Setting
from app.schemas import DecisionModel


AUTOMATION_RULES = [
    {
        "id": "high_win_probability",
        "name": "High Win Probability Follow-up",
        "condition": "decision.win_probability >= 0.75",
        "action": "create_task",
    },
    {
        "id": "need_social_proof",
        "name": "Need Social Proof",
        "condition": "'social_proof' in decision.predicted_needs",
        "action": "create_task",
    },
    {
        "id": "need_risk_control",
        "name": "Need Risk Control",
        "condition": "'risk_control' in decision.predicted_needs",
        "action": "create_task",
    },
]


def _in_quiet_hours(local_hour: int, start: int, end: int) -> bool:
    if start == end:
        return False
    if start < end:
        return start <= local_hour < end
    return local_hour >= start or local_hour < end


async def _load_automation_limits(db: AsyncSession) -> tuple[str, int, int, int]:
    setting = await db.scalar(select(Setting).limit(1))
    if setting is None:
        return app_settings.admin_timezone, 22, 8, 3

    model_config = setting.model_config_json or {}
    max_per_day = model_config.get("max_automation_per_day", 3)
    if not isinstance(max_per_day, int) or max_per_day < 1:
        max_per_day = 3
    return setting.timezone, setting.quiet_hours_start, setting.quiet_hours_end, max_per_day


async def _count_triggered_today(
    db: AsyncSession,
    *,
    lead_id: int,
    timezone_name: str,
    now_utc: datetime,
) -> int:
    try:
        tz = ZoneInfo(timezone_name)
    except Exception:
        tz = ZoneInfo("UTC")
    local_now = now_utc.astimezone(tz)
    local_start = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    local_end = local_start + timedelta(days=1)
    start_utc = local_start.astimezone(timezone.utc)
    end_utc = local_end.astimezone(timezone.utc)
    return int(
        await db.scalar(
            select(func.count(Event.id)).where(
                Event.lead_id == lead_id,
                Event.event_type == "automation_triggered",
                Event.created_at >= start_utc,
                Event.created_at < end_utc,
            )
        )
        or 0
    )


async def _create_task_if_missing(
    db: AsyncSession,
    *,
    lead_id: int,
    title: str,
    due_at: datetime | None = None,
) -> tuple[bool, int | None]:
    exists = await db.execute(
        select(Task)
        .where(Task.lead_id == lead_id, Task.title == title, Task.status == "pending")
        .limit(1)
    )
    row = exists.scalar_one_or_none()
    if row is not None:
        return False, row.id

    task = Task(lead_id=lead_id, title=title, status="pending", due_at=due_at)
    db.add(task)
    await db.flush()
    return True, task.id


async def evaluate_automations(
    db: AsyncSession,
    *,
    lead: Lead,
    conversation_id: int,
    decision: DecisionModel,
) -> list[dict]:
    actions: list[dict] = []
    now = datetime.now(timezone.utc)
    timezone_name, quiet_start, quiet_end, max_per_day = await _load_automation_limits(db)
    try:
        local_hour = now.astimezone(ZoneInfo(timezone_name)).hour
    except Exception:
        timezone_name = "UTC"
        local_hour = now.hour
    if _in_quiet_hours(local_hour, quiet_start, quiet_end):
        skipped = {"status": "skipped", "reason": "quiet_hours", "timezone": timezone_name}
        db.add(
            Event(
                lead_id=lead.id,
                conversation_id=conversation_id,
                event_type="automation_skipped",
                payload=skipped,
            )
        )
        return [skipped]

    triggered_today = await _count_triggered_today(
        db,
        lead_id=lead.id,
        timezone_name=timezone_name,
        now_utc=now,
    )
    if triggered_today >= max_per_day:
        skipped = {
            "status": "skipped",
            "reason": "daily_limit",
            "max_automation_per_day": max_per_day,
        }
        db.add(
            Event(
                lead_id=lead.id,
                conversation_id=conversation_id,
                event_type="automation_skipped",
                payload=skipped,
            )
        )
        return [skipped]

    if decision.win_probability >= 0.75:
        created, task_id = await _create_task_if_missing(
            db,
            lead_id=lead.id,
            title="High intent outreach within 2 hours",
            due_at=now + timedelta(hours=2),
        )
        if created:
            actions.append({"rule_id": "high_win_probability", "task_id": task_id})

    if "social_proof" in decision.predicted_needs:
        created, task_id = await _create_task_if_missing(
            db,
            lead_id=lead.id,
            title="Share relevant case study pack",
            due_at=now + timedelta(hours=12),
        )
        if created:
            actions.append({"rule_id": "need_social_proof", "task_id": task_id})

    if "risk_control" in decision.predicted_needs:
        created, task_id = await _create_task_if_missing(
            db,
            lead_id=lead.id,
            title="Send policy clarification and objection handling",
            due_at=now + timedelta(hours=6),
        )
        if created:
            actions.append({"rule_id": "need_risk_control", "task_id": task_id})

    for action in actions:
        db.add(
            Event(
                lead_id=lead.id,
                conversation_id=conversation_id,
                event_type="automation_triggered",
                payload=action,
            )
        )

    return actions
