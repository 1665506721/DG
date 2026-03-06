from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import Asset, Chunk, ChunkEmbedding, Document, Setting, SystemEvent
from app.schemas import LibraryAssetCreateRequest, LibraryAssetPatchRequest, LibraryIngestRequest
from app.services.model_config import resolve_model_settings
from app.services.system_events import append_system_event
from app.tasks.jobs import backfill_openai_embeddings_task, ingest_document_task

router = APIRouter(prefix="/api/library", tags=["library"], dependencies=[Depends(require_admin)])


@router.get("/assets")
async def list_assets(db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(Asset).order_by(Asset.created_at.desc()))
    return [
        {
            "id": item.id,
            "type": item.asset_type,
            "title": item.title,
            "version": item.version,
            "is_enabled": item.is_enabled,
        }
        for item in rows.scalars().all()
    ]


@router.post("/assets")
async def create_asset(payload: LibraryAssetCreateRequest, db: AsyncSession = Depends(get_db)):
    record = Asset(
        asset_type=payload.asset_type,
        title=payload.title,
        content=payload.content,
        version=payload.version,
        is_enabled=payload.is_enabled,
    )
    db.add(record)
    await db.flush()
    await db.commit()
    return {
        "id": record.id,
        "type": record.asset_type,
        "title": record.title,
        "version": record.version,
        "is_enabled": record.is_enabled,
    }


@router.patch("/assets/{asset_id}")
async def patch_asset(asset_id: int, payload: LibraryAssetPatchRequest, db: AsyncSession = Depends(get_db)):
    record = await db.get(Asset, asset_id)
    if record is None:
        raise HTTPException(status_code=404, detail="asset not found")

    if payload.asset_type is not None:
        record.asset_type = payload.asset_type
    if payload.title is not None:
        record.title = payload.title
    if payload.content is not None:
        record.content = payload.content
    if payload.version is not None:
        record.version = payload.version
    if payload.is_enabled is not None:
        record.is_enabled = payload.is_enabled

    await db.commit()
    return {
        "id": record.id,
        "type": record.asset_type,
        "title": record.title,
        "version": record.version,
        "is_enabled": record.is_enabled,
    }


@router.get("/documents")
async def list_documents(db: AsyncSession = Depends(get_db)):
    chunk_counts = select(Chunk.document_id, func.count(Chunk.id).label("chunk_count")).group_by(Chunk.document_id).subquery()
    openai_counts = (
        select(Chunk.document_id, func.count(ChunkEmbedding.id).label("openai_embedding_count"))
        .join(ChunkEmbedding, and_(ChunkEmbedding.chunk_id == Chunk.id, ChunkEmbedding.provider == "openai"))
        .group_by(Chunk.document_id)
        .subquery()
    )
    rows = await db.execute(
        select(Document, chunk_counts.c.chunk_count, openai_counts.c.openai_embedding_count)
        .outerjoin(chunk_counts, chunk_counts.c.document_id == Document.id)
        .outerjoin(openai_counts, openai_counts.c.document_id == Document.id)
        .order_by(Document.created_at.desc())
    )

    return [
        {
            "id": doc.id,
            "title": doc.title,
            "source": doc.source,
            "status": doc.status,
            "chunk_count": int(chunk_count or 0),
            "openai_embedding_count": int(openai_embedding_count or 0),
            "embedding_status": (
                "complete"
                if int(chunk_count or 0) > 0 and int(openai_embedding_count or 0) >= int(chunk_count or 0)
                else "partial"
                if int(openai_embedding_count or 0) > 0
                else "pending"
                if int(chunk_count or 0) > 0
                else "empty"
            ),
            "created_at": doc.created_at.isoformat(),
        }
        for doc, chunk_count, openai_embedding_count in rows.all()
    ]


@router.get("/embeddings/status")
async def get_embedding_status(db: AsyncSession = Depends(get_db)):
    setting = await db.scalar(select(Setting).limit(1))
    resolved = resolve_model_settings(setting.model_config_json if setting is not None else None)
    total_chunks = await db.scalar(select(func.count(Chunk.id))) or 0
    openai_embeddings = await db.scalar(
        select(func.count(ChunkEmbedding.id)).where(ChunkEmbedding.provider == "openai")
    ) or 0
    missing_openai = max(0, int(total_chunks) - int(openai_embeddings))
    latest_backfill = await db.scalar(
        select(SystemEvent)
        .where(SystemEvent.event_type.in_((
            "library.embedding_backfill.queued",
            "library.embedding_backfill.started",
            "library.embedding_backfill.completed",
            "library.embedding_backfill.failed",
        )))
        .order_by(SystemEvent.created_at.desc())
        .limit(1)
    )
    return {
        "embedding_provider": resolved["effective_embedding_provider"],
        "embedding_model": resolved["effective_embedding_model"],
        "total_chunks": int(total_chunks),
        "openai_embeddings": int(openai_embeddings),
        "missing_openai_embeddings": int(missing_openai),
        "latest_backfill_event": None
        if latest_backfill is None
        else {
            "event_type": latest_backfill.event_type,
            "payload": latest_backfill.payload,
            "created_at": latest_backfill.created_at.isoformat(),
        },
    }


@router.post("/embeddings/backfill")
async def backfill_embeddings(
    document_id: int | None = Query(default=None),
    chunk_limit: int | None = Query(default=None, ge=1),
    db: AsyncSession = Depends(get_db),
):
    await append_system_event(
        db,
        event_type="library.embedding_backfill.queued",
        payload={
            "requested_document_id": document_id,
            "chunk_limit": chunk_limit,
        },
    )
    await db.commit()
    task = backfill_openai_embeddings_task.delay(document_id, chunk_limit)
    return {
        "ok": True,
        "task_id": task.id,
        "status": "queued",
        "document_id": document_id,
        "chunk_limit": chunk_limit,
    }


@router.post("/ingest")
async def ingest_document(payload: LibraryIngestRequest, db: AsyncSession = Depends(get_db)):
    doc = Document(title=payload.title, source=payload.source, status="queued")
    db.add(doc)
    await db.flush()
    await db.commit()

    task = ingest_document_task.delay(doc.id, payload.asset_id, payload.content)
    return {
        "ok": True,
        "document_id": doc.id,
        "task_id": task.id,
        "status": "queued",
    }


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    asset_id: int | None = None,
    db: AsyncSession = Depends(get_db)
):
    content = await file.read()
    try:
        text_content = content.decode("utf-8")
    except UnicodeDecodeError:
        # Fallback for binary files if needed, or error out
        # For now, we only support text-decodable files or basic PDF extraction
        raise HTTPException(status_code=400, detail="Only text-based files are supported for now")

    doc = Document(title=file.filename or "uploaded_file", source="upload", status="queued")
    db.add(doc)
    await db.flush()
    await db.commit()

    task = ingest_document_task.delay(doc.id, asset_id, text_content)
    return {
        "ok": True,
        "document_id": doc.id,
        "task_id": task.id,
        "status": "queued",
        "filename": file.filename,
    }
