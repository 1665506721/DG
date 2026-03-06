from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import (
    auth,
    automations,
    conversations,
    crawlers,
    dashboard,
    exports,
    leads,
    library,
    playbooks,
    qa_logs,
    settings,
    system_events,
    tasks,
    tools,
    widget,
)
from app.core.config import settings as app_settings
from app.db.bootstrap import init_database


def _cors_origins() -> list[str]:
    raw = (app_settings.cors_allowed_origins or "").strip()
    if not raw:
        return []
    return [item.strip() for item in raw.split(",") if item.strip()]


@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_database()
    yield


app = FastAPI(title=app_settings.app_name, version="0.3.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(conversations.router)
app.include_router(widget.router)
app.include_router(crawlers.router)
app.include_router(leads.router)
app.include_router(playbooks.router)
app.include_router(library.router)
app.include_router(tools.router)
app.include_router(automations.router)
app.include_router(tasks.router)
app.include_router(qa_logs.router)
app.include_router(dashboard.router)
app.include_router(settings.router)
app.include_router(exports.router)
app.include_router(system_events.router)


@app.get("/")
async def root() -> dict:
    return {"service": "ai-sales-backend", "env": app_settings.app_env}


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}
