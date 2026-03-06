from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import CrawlRun
from app.schemas import CrawlRunCreateRequest
from app.services.crawler_registry import list_supported_platforms, validate_crawl_target
from app.tasks.jobs import crawl_comments_task

router = APIRouter(prefix="/api/crawlers", tags=["crawlers"], dependencies=[Depends(require_admin)])


@router.get("/platforms")
async def get_platforms():
    return list_supported_platforms()


@router.get("/runs")
async def list_runs(db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(CrawlRun).order_by(desc(CrawlRun.created_at)).limit(100))
    return [
        {
            "id": item.id,
            "platform": item.platform,
            "target": item.target,
            "status": item.status,
            "fetched_count": item.fetched_count,
            "document_id": item.document_id,
            "asset_id": item.asset_id,
            "is_auto_ingest": item.is_auto_ingest,
            "error_message": item.error_message,
            "created_at": item.created_at.isoformat(),
            "finished_at": item.finished_at.isoformat() if item.finished_at else None,
        }
        for item in rows.scalars().all()
    ]


@router.post("/runs")
async def create_run(payload: CrawlRunCreateRequest, db: AsyncSession = Depends(get_db)):
    platforms = {item["platform"]: item for item in list_supported_platforms()}
    platform_key = payload.platform.strip().lower()
    if platform_key not in platforms:
        raise HTTPException(status_code=400, detail=f"unsupported platform: {payload.platform}")
    platform_meta = platforms[platform_key]
    if platform_meta.get("disabled"):
        raise HTTPException(status_code=422, detail=platform_meta.get("disabled_reason") or "platform disabled")
    if not payload.target.strip():
        raise HTTPException(status_code=400, detail="target cannot be empty")
    try:
        normalized_target = validate_crawl_target(platform_key, payload.target)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    run = CrawlRun(
        platform=platform_key,
        target=normalized_target,
        status="queued",
        is_auto_ingest=payload.is_auto_ingest,
    )
    db.add(run)
    await db.flush()
    await db.commit()

    task = crawl_comments_task.delay(run.id, platform_key, normalized_target, payload.max_comments)
    return {
        "ok": True,
        "run_id": run.id,
        "task_id": task.id,
        "status": "queued",
    }
