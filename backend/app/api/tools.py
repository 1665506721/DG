from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.db.session import get_db
from app.models import ToolDefinition
from app.schemas import ToolTestRequest, ToolToggleRequest
from app.services.tool_registry import execute_tool

router = APIRouter(prefix="/api/tools", tags=["tools"], dependencies=[Depends(require_admin)])


@router.get("")
async def list_tools(db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(ToolDefinition).order_by(ToolDefinition.name.asc()))
    return [
        {
            "id": tool.id,
            "name": tool.name,
            "description": tool.description,
            "input_schema": tool.input_schema,
            "output_schema": tool.output_schema,
            "is_enabled": tool.is_enabled,
            "rate_limit": tool.rate_limit,
            "is_sensitive": tool.is_sensitive,
        }
        for tool in rows.scalars().all()
    ]


@router.patch("/{tool_name}")
async def toggle_tool(tool_name: str, payload: ToolToggleRequest, db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(ToolDefinition).where(ToolDefinition.name == tool_name))
    tool = rows.scalar_one_or_none()
    if tool is None:
        raise HTTPException(status_code=404, detail="tool not found")

    tool.is_enabled = payload.is_enabled
    await db.commit()
    return {"ok": True, "name": tool_name, "is_enabled": tool.is_enabled}


@router.post("/{tool_name}/test")
async def test_tool(tool_name: str, payload: ToolTestRequest, db: AsyncSession = Depends(get_db)):
    rows = await db.execute(select(ToolDefinition).where(ToolDefinition.name == tool_name))
    tool = rows.scalar_one_or_none()
    if tool is None:
        raise HTTPException(status_code=404, detail="tool not found")
    if not tool.is_enabled:
        raise HTTPException(status_code=400, detail="tool disabled")

    result = await execute_tool(
        tool_name,
        payload.input,
        db=db,
        context={
            "conversation_id": payload.input.get("conversation_id") or 0,
            "lead_id": payload.input.get("lead_id"),
            "source": "tools_test_api",
        },
    )
    await db.commit()

    return result.model_dump()
