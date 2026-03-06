from collections import Counter

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import AuditLog, Conversation, Lead, Task

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"], dependencies=[Depends(require_admin)])


@router.get("/kpis")
async def get_kpis(db: AsyncSession = Depends(get_db)):
    leads = await db.scalar(select(func.count(Lead.id)))
    conversations = await db.scalar(select(func.count(Conversation.id)))
    pending_tasks = await db.scalar(select(func.count(Task.id)).where(Task.status == "pending"))

    qualified = await db.scalar(select(func.count(Lead.id)).where(Lead.stage.in_(["qualify", "recommend", "close"])))
    conversion = 0 if not leads else round((qualified / leads) * 100, 2)

    return {
        "leads": leads,
        "conversations": conversations,
        "pending_followups": pending_tasks,
        "conversion_rate": conversion,
    }


@router.get("/funnel")
async def get_funnel(db: AsyncSession = Depends(get_db)):
    total = await db.scalar(select(func.count(Lead.id)))
    qualify = await db.scalar(select(func.count(Lead.id)).where(Lead.stage == "qualify"))
    recommend = await db.scalar(select(func.count(Lead.id)).where(Lead.stage == "recommend"))
    close = await db.scalar(select(func.count(Lead.id)).where(Lead.stage == "close"))

    return {
        "visit": total,
        "chat": total,
        "lead_captured": total,
        "high_intent": qualify + recommend,
        "closed": close,
    }


@router.get("/predictions")
async def get_prediction_summary(db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(500))
    logs = rows.scalars().all()

    if not logs:
        return {
            "high_win_count": 0,
            "avg_win_probability": 0,
            "needs_distribution": {},
        }

    needs_counter: Counter[str] = Counter()
    win_values: list[float] = []
    high_win_count = 0

    for log in logs:
        decision = log.decision_json or {}
        win = float(decision.get("win_probability", 0))
        win_values.append(win)
        if win >= 0.75:
            high_win_count += 1

        needs = decision.get("predicted_needs", [])
        if isinstance(needs, list):
            for item in needs:
                needs_counter[str(item)] += 1

    avg_win = round(sum(win_values) / len(win_values), 4) if win_values else 0
    return {
        "high_win_count": high_win_count,
        "avg_win_probability": avg_win,
        "needs_distribution": dict(needs_counter),
    }
