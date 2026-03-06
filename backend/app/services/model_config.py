from __future__ import annotations

from typing import Any

from app.core.config import settings

ROUTING_KEYS = (
    "model_profile",
    "model_main",
    "model_main_fallback",
    "model_fast",
    "model_fast_fallback",
    "model_long_context",
    "model_long_context_fallback",
    "model_reasoning",
    "model_reasoning_fallback",
)

AGENT_KEYS = ("supervisor", "sales", "retriever", "qa", "analyst")


def _text_or_none(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        trimmed = value.strip()
        return trimmed or None
    return str(value)


def weights_default() -> dict[str, float]:
    return {
        "intent_pricing_quote": 20,
        "intent_schedule_or_tool": 30,
        "confidence_high": 10,
        "risk_flags": -20,
        "stage_proposal_closing": 10,
        "confidence_threshold": 0.7,
    }


def max_automation_per_day(raw_model_config: dict | None) -> int:
    if not raw_model_config:
        return 3
    value = raw_model_config.get("max_automation_per_day")
    if not isinstance(value, int) or value < 1:
        return 3
    return value


def routing_defaults() -> dict[str, str]:
    return {
        "model_profile": settings.model_profile,
        "model_main": settings.model_main,
        "model_main_fallback": settings.model_main_fallback,
        "model_fast": settings.model_fast,
        "model_fast_fallback": settings.model_fast_fallback,
        "model_long_context": settings.model_long_context,
        "model_long_context_fallback": settings.model_long_context_fallback,
        "model_reasoning": settings.model_reasoning,
        "model_reasoning_fallback": settings.model_reasoning_fallback,
    }


def agent_models_from_routing(routing: dict[str, str]) -> dict[str, str]:
    return {
        "supervisor": routing.get("model_reasoning") or settings.model_reasoning,
        "sales": routing.get("model_main") or settings.model_main,
        "retriever": settings.openai_embedding_model,
        "qa": routing.get("model_reasoning") or settings.model_reasoning,
        "analyst": routing.get("model_reasoning") or settings.model_reasoning,
    }


def agent_model_fallbacks_from_routing(routing: dict[str, str]) -> dict[str, str]:
    return {
        "supervisor": routing.get("model_fast") or settings.model_fast,
        "sales": routing.get("model_main_fallback") or settings.model_main_fallback,
        "retriever": settings.openai_embedding_model,
        "qa": routing.get("model_fast") or settings.model_fast,
        "analyst": routing.get("model_fast") or settings.model_fast,
    }


def _merge_display_values(defaults: dict[str, str], raw_values: dict[str, Any]) -> dict[str, str]:
    merged = dict(defaults)
    for key, value in raw_values.items():
        if key not in merged:
            continue
        if value is None:
            continue
        merged[key] = str(value)
    return merged


def _merge_effective_values(defaults: dict[str, str], raw_values: dict[str, Any]) -> dict[str, str]:
    merged = dict(defaults)
    for key, value in raw_values.items():
        if key not in merged:
            continue
        normalized = _text_or_none(value)
        if normalized is not None:
            merged[key] = normalized
    return merged


def resolve_model_settings(model_config_json: dict | None) -> dict[str, Any]:
    model_config = dict(model_config_json or {})
    llm = dict(model_config.get("llm") or {})
    embedding = dict(model_config.get("embedding") or {})
    raw_routing = dict(model_config.get("routing") or {})
    routing_display = _merge_display_values(routing_defaults(), raw_routing)
    routing_effective = _merge_effective_values(routing_defaults(), raw_routing)

    raw_agent_models = dict(model_config.get("agent_models") or {})
    raw_agent_model_fallbacks = dict(model_config.get("agent_model_fallbacks") or {})
    agent_models_display = _merge_display_values(agent_models_from_routing(routing_display), raw_agent_models)
    agent_model_fallbacks_display = _merge_display_values(
        agent_model_fallbacks_from_routing(routing_display),
        raw_agent_model_fallbacks,
    )
    agent_models_effective = _merge_effective_values(agent_models_from_routing(routing_effective), raw_agent_models)
    agent_model_fallbacks_effective = _merge_effective_values(
        agent_model_fallbacks_from_routing(routing_effective),
        raw_agent_model_fallbacks,
    )

    raw_provider = _text_or_none(llm.get("provider"))
    raw_api_base = _text_or_none(llm.get("api_base"))
    raw_api_key = _text_or_none(llm.get("api_key"))
    raw_embedding_provider = _text_or_none(embedding.get("provider"))
    raw_embedding_model = _text_or_none(embedding.get("model"))

    return {
        "provider": raw_provider if "provider" in llm else model_config.get("provider") or settings.model_provider,
        "llm_provider": raw_provider if raw_provider is not None else settings.model_provider,
        "llm_api_base": str(llm.get("api_base")) if "api_base" in llm and llm.get("api_base") is not None else settings.openai_api_base,
        "llm_api_key": str(llm.get("api_key")) if "api_key" in llm and llm.get("api_key") is not None else settings.openai_api_key,
        "embedding_provider": (
            str(embedding.get("provider"))
            if "provider" in embedding and embedding.get("provider") is not None
            else settings.embedding_provider
        ),
        "embedding_model": (
            str(embedding.get("model"))
            if "model" in embedding and embedding.get("model") is not None
            else settings.openai_embedding_model
        ),
        "routing": routing_display,
        "agent_models": agent_models_display,
        "agent_model_fallbacks": agent_model_fallbacks_display,
        "effective_llm_provider": raw_provider or settings.model_provider,
        "effective_llm_api_base": raw_api_base or settings.openai_api_base,
        "effective_llm_api_key": raw_api_key or settings.openai_api_key,
        "effective_embedding_provider": raw_embedding_provider or settings.embedding_provider,
        "effective_embedding_model": raw_embedding_model or settings.openai_embedding_model,
        "effective_routing": routing_effective,
        "effective_agent_models": agent_models_effective,
        "effective_agent_model_fallbacks": agent_model_fallbacks_effective,
        "max_automation_per_day": max_automation_per_day(model_config),
    }
