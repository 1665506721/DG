from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_admin
from app.core.config import settings
from app.db.session import get_db
from app.models import Setting
from app.schemas import SettingPatchRequest
from app.services.model_config import (
    agent_model_fallbacks_from_routing,
    agent_models_from_routing,
    resolve_model_settings,
    routing_defaults,
    weights_default,
)

router = APIRouter(prefix="/api/settings", tags=["settings"], dependencies=[Depends(require_admin)])

@router.get("")
async def get_settings(db: AsyncSession = Depends(get_db)):
    record = await db.scalar(select(Setting).limit(1))
    timezone = settings.admin_timezone
    quiet_hours_start = 22
    quiet_hours_end = 8
    scoring_weights = weights_default()

    if record is None:
        model_config = resolve_model_settings(None)
    else:
        timezone = record.timezone
        quiet_hours_start = record.quiet_hours_start
        quiet_hours_end = record.quiet_hours_end
        scoring_weights = record.scoring_weights
        model_config = resolve_model_settings(record.model_config_json)

    return {
        "timezone": timezone,
        "quiet_hours_start": quiet_hours_start,
        "quiet_hours_end": quiet_hours_end,
        "scoring_weights": scoring_weights,
        "max_automation_per_day": model_config["max_automation_per_day"],
        "provider": model_config["llm_provider"],
        "llm_provider": model_config["llm_provider"],
        "llm_api_base": model_config["llm_api_base"],
        "llm_api_key": model_config["llm_api_key"],
        "embedding_provider": model_config["embedding_provider"],
        "embedding_model": model_config["embedding_model"],
        "agent_models": model_config["agent_models"],
        "agent_model_fallbacks": model_config["agent_model_fallbacks"],
        "model_profile": model_config["routing"]["model_profile"],
        "model_main": model_config["routing"]["model_main"],
        "model_main_fallback": model_config["routing"]["model_main_fallback"],
        "model_fast": model_config["routing"]["model_fast"],
        "model_fast_fallback": model_config["routing"]["model_fast_fallback"],
        "model_long_context": model_config["routing"]["model_long_context"],
        "model_long_context_fallback": model_config["routing"]["model_long_context_fallback"],
        "model_reasoning": model_config["routing"]["model_reasoning"],
        "model_reasoning_fallback": model_config["routing"]["model_reasoning_fallback"],
        "effective_llm_provider": model_config["effective_llm_provider"],
        "effective_llm_api_base": model_config["effective_llm_api_base"],
        "effective_embedding_provider": model_config["effective_embedding_provider"],
        "effective_embedding_model": model_config["effective_embedding_model"],
        "effective_agent_models": model_config["effective_agent_models"],
        "effective_agent_model_fallbacks": model_config["effective_agent_model_fallbacks"],
    }


@router.patch("")
async def patch_settings(payload: SettingPatchRequest, db: AsyncSession = Depends(get_db)):
    record = await db.scalar(select(Setting).limit(1))
    if record is None:
        routing = routing_defaults()
        if payload.model_profile is not None:
            routing["model_profile"] = payload.model_profile
        if payload.model_main is not None:
            routing["model_main"] = payload.model_main
        if payload.model_main_fallback is not None:
            routing["model_main_fallback"] = payload.model_main_fallback
        if payload.model_fast is not None:
            routing["model_fast"] = payload.model_fast
        if payload.model_fast_fallback is not None:
            routing["model_fast_fallback"] = payload.model_fast_fallback
        if payload.model_long_context is not None:
            routing["model_long_context"] = payload.model_long_context
        if payload.model_long_context_fallback is not None:
            routing["model_long_context_fallback"] = payload.model_long_context_fallback
        if payload.model_reasoning is not None:
            routing["model_reasoning"] = payload.model_reasoning
        if payload.model_reasoning_fallback is not None:
            routing["model_reasoning_fallback"] = payload.model_reasoning_fallback

        auto_agent_models = agent_models_from_routing(routing)
        auto_agent_model_fallbacks = agent_model_fallbacks_from_routing(routing)
        next_config = {
            "max_automation_per_day": payload.max_automation_per_day or 3,
            "provider": payload.llm_provider or settings.model_provider,
            "llm": {
                "provider": payload.llm_provider or settings.model_provider,
                "api_base": payload.llm_api_base or settings.openai_api_base,
                "api_key": payload.llm_api_key or settings.openai_api_key,
            },
            "embedding": {
                "provider": payload.embedding_provider or settings.embedding_provider,
                "model": payload.embedding_model or settings.openai_embedding_model,
            },
            "routing": routing,
            "agent_models": {**auto_agent_models, **(payload.agent_models or {})},
            "agent_model_fallbacks": {
                **auto_agent_model_fallbacks,
                **(payload.agent_model_fallbacks or {}),
            },
        }
        record = Setting(
            timezone=payload.timezone or settings.admin_timezone,
            quiet_hours_start=payload.quiet_hours_start or 22,
            quiet_hours_end=payload.quiet_hours_end or 8,
            scoring_weights=payload.scoring_weights or weights_default(),
            model_config_json=next_config,
        )
        db.add(record)
    else:
        if payload.timezone is not None:
            record.timezone = payload.timezone
        if payload.quiet_hours_start is not None:
            record.quiet_hours_start = payload.quiet_hours_start
        if payload.quiet_hours_end is not None:
            record.quiet_hours_end = payload.quiet_hours_end
        if payload.scoring_weights is not None:
            record.scoring_weights = payload.scoring_weights
        next_config = dict(record.model_config_json or {})
        llm = dict(next_config.get("llm") or {})
        embedding = dict(next_config.get("embedding") or {})
        routing = {**routing_defaults(), **dict(next_config.get("routing") or {})}
        if payload.model_profile is not None:
            routing["model_profile"] = payload.model_profile
        if payload.model_main is not None:
            routing["model_main"] = payload.model_main
        if payload.model_main_fallback is not None:
            routing["model_main_fallback"] = payload.model_main_fallback
        if payload.model_fast is not None:
            routing["model_fast"] = payload.model_fast
        if payload.model_fast_fallback is not None:
            routing["model_fast_fallback"] = payload.model_fast_fallback
        if payload.model_long_context is not None:
            routing["model_long_context"] = payload.model_long_context
        if payload.model_long_context_fallback is not None:
            routing["model_long_context_fallback"] = payload.model_long_context_fallback
        if payload.model_reasoning is not None:
            routing["model_reasoning"] = payload.model_reasoning
        if payload.model_reasoning_fallback is not None:
            routing["model_reasoning_fallback"] = payload.model_reasoning_fallback

        agent_models = {**agent_models_from_routing(routing), **dict(next_config.get("agent_models") or {})}
        agent_model_fallbacks = {
            **agent_model_fallbacks_from_routing(routing),
            **dict(next_config.get("agent_model_fallbacks") or {}),
        }

        if payload.max_automation_per_day is not None:
            next_config["max_automation_per_day"] = payload.max_automation_per_day
        if payload.llm_provider is not None:
            llm["provider"] = payload.llm_provider
        if payload.llm_api_base is not None:
            llm["api_base"] = payload.llm_api_base
        if payload.llm_api_key is not None:
            llm["api_key"] = payload.llm_api_key
        if payload.embedding_provider is not None:
            embedding["provider"] = payload.embedding_provider
        if payload.embedding_model is not None:
            embedding["model"] = payload.embedding_model
        if payload.agent_models is not None:
            agent_models.update(payload.agent_models)
        if payload.agent_model_fallbacks is not None:
            agent_model_fallbacks.update(payload.agent_model_fallbacks)

        next_config["llm"] = llm
        if "provider" in llm:
            next_config["provider"] = llm["provider"]
        next_config["embedding"] = embedding
        next_config["routing"] = routing
        next_config["agent_models"] = agent_models
        next_config["agent_model_fallbacks"] = agent_model_fallbacks
        record.model_config_json = next_config

    await db.commit()
    return {"ok": True}
