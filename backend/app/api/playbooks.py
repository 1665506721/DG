from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import Playbook, PlaybookVersion
from app.schemas import PlaybookCreateRequest, PlaybookPatchRequest, PlaybookPublishRequest

router = APIRouter(prefix="/api/playbooks", tags=["playbooks"], dependencies=[Depends(require_admin)])


@router.get("")
async def list_playbooks(db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(Playbook).order_by(Playbook.created_at.desc()))
    return [{"id": p.id, "name": p.name, "is_active": p.is_active} for p in rows.scalars().all()]


@router.post("")
async def create_playbook(payload: PlaybookCreateRequest, db: AsyncSession = Depends(get_db)):
    existing = await db.scalar(select(Playbook).where(Playbook.name == payload.name).limit(1))
    if existing is not None:
        raise HTTPException(status_code=409, detail="playbook name already exists")

    if payload.is_active:
        active_rows = await db.execute(select(Playbook).where(Playbook.is_active.is_(True)))
        for row in active_rows.scalars().all():
            row.is_active = False

    playbook = Playbook(name=payload.name, is_active=payload.is_active)
    db.add(playbook)
    await db.flush()

    first_version = None
    if payload.config_json is not None:
        first_version = PlaybookVersion(playbook_id=playbook.id, version=1, config_json=payload.config_json)
        db.add(first_version)

    await db.commit()
    return {
        "id": playbook.id,
        "name": playbook.name,
        "is_active": playbook.is_active,
        "latest_version": first_version.version if first_version is not None else None,
    }


@router.get("/{playbook_id}")
async def get_playbook(playbook_id: int, db: AsyncSession = Depends(get_db)):
    playbook = await db.get(Playbook, playbook_id)
    if playbook is None:
        raise HTTPException(status_code=404, detail="playbook not found")

    versions = await db.execute(
        select(PlaybookVersion)
        .where(PlaybookVersion.playbook_id == playbook_id)
        .order_by(PlaybookVersion.version.desc())
    )
    return {
        "id": playbook.id,
        "name": playbook.name,
        "is_active": playbook.is_active,
        "versions": [
            {
                "id": item.id,
                "version": item.version,
                "config_json": item.config_json,
                "published_at": item.published_at.isoformat(),
            }
            for item in versions.scalars().all()
        ],
    }


@router.patch("/{playbook_id}")
async def patch_playbook(
    playbook_id: int,
    payload: PlaybookPatchRequest,
    db: AsyncSession = Depends(get_db),
):
    playbook = await db.get(Playbook, playbook_id)
    if playbook is None:
        raise HTTPException(status_code=404, detail="playbook not found")

    if payload.name is not None:
        duplicated = await db.scalar(
            select(Playbook).where(Playbook.name == payload.name, Playbook.id != playbook_id).limit(1)
        )
        if duplicated is not None:
            raise HTTPException(status_code=409, detail="playbook name already exists")
        playbook.name = payload.name

    if payload.is_active is not None:
        if payload.is_active:
            active_rows = await db.execute(
                select(Playbook).where(Playbook.is_active.is_(True), Playbook.id != playbook_id)
            )
            for row in active_rows.scalars().all():
                row.is_active = False
        playbook.is_active = payload.is_active

    await db.commit()
    return {"ok": True, "id": playbook.id, "name": playbook.name, "is_active": playbook.is_active}


@router.post("/{playbook_id}/publish")
async def publish_playbook(
    playbook_id: int,
    payload: PlaybookPublishRequest,
    db: AsyncSession = Depends(get_db),
):
    playbook = await db.get(Playbook, playbook_id)
    if playbook is None:
        raise HTTPException(status_code=404, detail="playbook not found")

    head = await db.scalar(
        select(PlaybookVersion)
        .where(PlaybookVersion.playbook_id == playbook_id)
        .order_by(PlaybookVersion.version.desc())
        .limit(1)
    )
    next_version = 1 if head is None else head.version + 1

    record = PlaybookVersion(playbook_id=playbook_id, version=next_version, config_json=payload.config_json)
    db.add(record)
    await db.commit()

    return {"ok": True, "version": next_version}
