from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import Task
from app.schemas import TaskPatchRequest

router = APIRouter(prefix="/api/tasks", tags=["tasks"], dependencies=[Depends(require_admin)])


@router.patch("/{task_id}")
async def patch_task(task_id: int, payload: TaskPatchRequest, db: AsyncSession = Depends(get_db)):
    task = await db.get(Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="task not found")

    task.status = payload.status
    await db.commit()
    return {"ok": True, "id": task.id, "status": task.status}
