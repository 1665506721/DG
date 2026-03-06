from __future__ import annotations

from datetime import datetime, timedelta, timezone
from time import perf_counter
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Event, Meeting, ToolCallLog
from app.schemas import ToolCallRef


def calc_quote(plan: str, seats: int, discount: float = 0.0, tax_rate: float = 0.06) -> dict[str, Any]:
    unit_price = {"starter": 99, "growth": 299, "pro": 699}.get(plan, 199)
    subtotal = unit_price * max(seats, 1)
    discounted = subtotal * max(0.0, 1 - discount)
    tax = discounted * max(tax_rate, 0.0)
    total = round(discounted + tax, 2)
    return {
        "plan": plan,
        "seats": seats,
        "subtotal": subtotal,
        "discount": discount,
        "tax": round(tax, 2),
        "total": total,
        "currency": "USD",
    }


def create_checkout_link(lead_id: int, amount: float) -> dict[str, Any]:
    return {
        "lead_id": lead_id,
        "amount": amount,
        "currency": "USD",
        "checkout_url": f"https://checkout.local/mock?lead={lead_id}&amount={amount}",
        "expires_at": (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat(),
    }


def schedule_meeting(lead_email: str, slot: str) -> dict[str, Any]:
    return {
        "lead_email": lead_email,
        "slot": slot,
        "meeting_url": f"https://calendar.local/mock?email={lead_email}&slot={slot}",
        "status": "booked",
    }


TOOL_REGISTRY: dict[str, dict[str, Any]] = {
    "calc_quote": {
        "description": "Calculate quote based on plan and seats.",
        "input_schema": {
            "type": "object",
            "properties": {
                "plan": {"type": "string"},
                "seats": {"type": "integer", "minimum": 1},
                "discount": {"type": "number", "minimum": 0, "maximum": 1},
                "tax_rate": {"type": "number", "minimum": 0},
            },
            "required": ["plan", "seats"],
        },
        "output_schema": {
            "type": "object",
            "properties": {
                "total": {"type": "number"},
                "currency": {"type": "string"},
            },
            "required": ["total", "currency"],
        },
        "executor": calc_quote,
        "is_sensitive": False,
        "rate_limit": 120,
    },
    "create_checkout_link": {
        "description": "Create a mock checkout link.",
        "input_schema": {
            "type": "object",
            "properties": {
                "lead_id": {"type": "integer"},
                "amount": {"type": "number"},
            },
            "required": ["lead_id", "amount"],
        },
        "output_schema": {
            "type": "object",
            "properties": {
                "checkout_url": {"type": "string"},
            },
            "required": ["checkout_url"],
        },
        "executor": create_checkout_link,
        "is_sensitive": True,
        "rate_limit": 60,
    },
    "schedule_meeting": {
        "description": "Create a mock meeting booking.",
        "input_schema": {
            "type": "object",
            "properties": {
                "lead_email": {"type": "string"},
                "slot": {"type": "string"},
                "title": {"type": "string"},
            },
            "required": ["lead_email", "slot"],
        },
        "output_schema": {
            "type": "object",
            "properties": {
                "meeting_url": {"type": "string"},
                "meeting_id": {"type": "integer"},
                "status": {"type": "string"},
            },
            "required": ["meeting_url", "status"],
        },
        "executor": schedule_meeting,
        "is_sensitive": False,
        "rate_limit": 60,
    },
}


class ToolExecutionError(Exception):
    def __init__(self, error_code: str, message: str):
        super().__init__(message)
        self.error_code = error_code
        self.message = message


def _parse_slot(slot_raw: str | None) -> datetime:
    if slot_raw is None or not str(slot_raw).strip():
        raise ToolExecutionError("INVALID_TOOL_INPUT", "slot is required")

    slot = str(slot_raw).strip()
    normalized = slot[:-1] + "+00:00" if slot.endswith("Z") else slot
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise ToolExecutionError("INVALID_TOOL_INPUT", "slot must be a valid ISO-8601 datetime") from exc

    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


async def _schedule_meeting_in_db(
    db: AsyncSession,
    input_payload: dict[str, Any],
    context: dict[str, Any],
) -> dict[str, Any]:
    lead_email = str(input_payload.get("lead_email", "")).strip()
    if not lead_email:
        raise ToolExecutionError("INVALID_TOOL_INPUT", "lead_email is required")

    start_time = _parse_slot(input_payload.get("slot"))
    title = str(input_payload.get("title") or "Sales consultation").strip() or "Sales consultation"

    lead_id = context.get("lead_id")
    conversation_id = context.get("conversation_id")

    existing_query = select(Meeting).where(
        Meeting.contact == lead_email,
        Meeting.start_time == start_time,
        Meeting.status == "booked",
    )
    if conversation_id is not None:
        existing_query = existing_query.where(Meeting.conversation_id == int(conversation_id))
    elif lead_id is not None:
        existing_query = existing_query.where(Meeting.lead_id == int(lead_id))

    existing = (await db.execute(existing_query.order_by(Meeting.id.desc()).limit(1))).scalar_one_or_none()
    if existing is not None:
        return {
            "meeting_id": existing.id,
            "status": existing.status,
            "meeting_url": f"/workbench/conversations?meeting_id={existing.id}",
            "start_time": existing.start_time.isoformat() if existing.start_time else None,
            "contact": existing.contact,
            "already_created": True,
        }

    meeting = Meeting(
        lead_id=int(lead_id) if lead_id is not None else None,
        conversation_id=int(conversation_id) if conversation_id is not None else None,
        title=title,
        start_time=start_time,
        contact=lead_email,
        status="booked",
    )
    db.add(meeting)
    await db.flush()

    if meeting.lead_id is not None and meeting.conversation_id is not None:
        db.add(
            Event(
                lead_id=meeting.lead_id,
                conversation_id=meeting.conversation_id,
                event_type="meeting_scheduled",
                payload={
                    "meeting_id": meeting.id,
                    "status": meeting.status,
                    "start_time": meeting.start_time.isoformat() if meeting.start_time else None,
                    "contact": meeting.contact,
                },
            )
        )

    return {
        "meeting_id": meeting.id,
        "status": meeting.status,
        "meeting_url": f"/workbench/conversations?meeting_id={meeting.id}",
        "start_time": meeting.start_time.isoformat() if meeting.start_time else None,
        "contact": meeting.contact,
        "already_created": False,
    }


async def _build_schedule_meeting_plan(
    db: AsyncSession | None,
    input_payload: dict[str, Any],
    context: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any], bool]:
    lead_email = str(input_payload.get("lead_email", "")).strip()
    if not lead_email:
        raise ToolExecutionError("INVALID_TOOL_INPUT", "lead_email is required")

    start_time = _parse_slot(input_payload.get("slot"))
    title = str(input_payload.get("title") or "Sales consultation").strip() or "Sales consultation"
    lead_id = context.get("lead_id")
    conversation_id = context.get("conversation_id")

    planned_payload = {
        "lead_id": int(lead_id) if lead_id is not None else None,
        "conversation_id": int(conversation_id) if conversation_id is not None else None,
        "title": title,
        "start_time": start_time.isoformat(),
        "contact": lead_email,
        "status": "booked",
    }

    existing = None
    if db is not None:
        existing_query = select(Meeting).where(
            Meeting.contact == lead_email,
            Meeting.start_time == start_time,
            Meeting.status == "booked",
        )
        if conversation_id is not None:
            existing_query = existing_query.where(Meeting.conversation_id == int(conversation_id))
        elif lead_id is not None:
            existing_query = existing_query.where(Meeting.lead_id == int(lead_id))
        existing = (await db.execute(existing_query.order_by(Meeting.id.desc()).limit(1))).scalar_one_or_none()

    if existing is not None:
        output = {
            "meeting_id": existing.id,
            "status": existing.status,
            "meeting_url": f"/workbench/conversations?meeting_id={existing.id}",
            "start_time": existing.start_time.isoformat() if existing.start_time else None,
            "contact": existing.contact,
            "already_created": True,
        }
        return output, planned_payload, True

    output = {
        "meeting_id": None,
        "status": "booked",
        "meeting_url": "/workbench/conversations?meeting_preview=true",
        "start_time": start_time.isoformat(),
        "contact": lead_email,
        "already_created": False,
    }
    return output, planned_payload, False


def _attach_simulation_metadata(
    output: dict[str, Any],
    *,
    planned_payload: dict[str, Any],
    would_create: dict[str, Any] | None = None,
    would_update: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        **output,
        "simulated": True,
        "would_create": would_create or {},
        "would_update": would_update or {},
        "planned_payload": planned_payload,
    }


def _build_error_output(exc: ToolExecutionError | Exception) -> dict[str, Any]:
    if isinstance(exc, ToolExecutionError):
        return {"error_code": exc.error_code, "message": exc.message}
    return {"error_code": "TOOL_EXECUTION_FAILED", "message": str(exc)}


async def execute_tool(
    tool_name: str,
    input_payload: dict[str, Any],
    *,
    db: AsyncSession | None = None,
    context: dict[str, Any] | None = None,
    dry_run: bool = False,
) -> ToolCallRef:
    tool = TOOL_REGISTRY.get(tool_name)
    if tool is None:
        raise ValueError(f"tool not found: {tool_name}")

    context = context or {}
    started = perf_counter()
    success = False
    status = "error"
    output: dict[str, Any]

    try:
        if tool_name == "schedule_meeting":
            if dry_run:
                output, planned_payload, already_exists = await _build_schedule_meeting_plan(db, input_payload, context)
                output = _attach_simulation_metadata(
                    output,
                    planned_payload=planned_payload,
                    would_create={
                        "meeting": not already_exists,
                        "event_meeting_scheduled": not already_exists
                        and planned_payload.get("lead_id") is not None
                        and planned_payload.get("conversation_id") is not None,
                    },
                )
            else:
                if db is None:
                    raise ToolExecutionError("DB_REQUIRED", "schedule_meeting requires database session")
                output = await _schedule_meeting_in_db(db, input_payload, context)
        else:
            output = tool["executor"](**input_payload)
            if dry_run:
                output = _attach_simulation_metadata(
                    output,
                    planned_payload={"tool_name": tool_name, "input": input_payload},
                    would_create={"virtual_result_only": True},
                )

        success = True
        status = "ok"
    except Exception as exc:
        output = _build_error_output(exc)
        if dry_run:
            output = _attach_simulation_metadata(
                output,
                planned_payload={"tool_name": tool_name, "input": input_payload},
            )

    elapsed_ms = int((perf_counter() - started) * 1000)
    output = {**output, "success": success, "elapsed_ms": elapsed_ms}

    if db is not None and not dry_run:
        input_for_log = dict(input_payload)
        if context:
            input_for_log["_context"] = context
        db.add(
            ToolCallLog(
                conversation_id=int(context.get("conversation_id", 0)),
                message_id=context.get("message_id"),
                tool_name=tool_name,
                input_json=input_for_log,
                output_json=output,
                status=status,
            )
        )

    return ToolCallRef(tool_name=tool_name, input=input_payload, output=output)
