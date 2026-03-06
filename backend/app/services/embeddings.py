from __future__ import annotations

import hashlib
import logging
import math

from openai import OpenAI

from app.core.config import settings

LOGGER = logging.getLogger(__name__)


def _hash_embed(text: str, dims: int) -> list[float]:
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    values = []
    for idx in range(dims):
        raw = digest[idx] / 255.0
        values.append((raw * 2.0) - 1.0)

    norm = math.sqrt(sum(v * v for v in values)) or 1.0
    return [v / norm for v in values]


def _openai_embed(
    text: str,
    *,
    model: str | None = None,
    api_key: str | None = None,
    api_base: str | None = None,
) -> list[float]:
    model_name = model or settings.openai_embedding_model
    embedding_client = OpenAI(
        api_key=api_key or settings.openai_api_key,
        base_url=api_base or None,
    )
    response = embedding_client.embeddings.create(model=model_name, input=text)
    vector = list(response.data[0].embedding)
    expected_dims = settings.embedding_openai_dimensions
    if len(vector) != expected_dims:
        # Keep the pipeline available even when provider/model dims mismatch.
        LOGGER.warning(
            "openai embedding dims mismatch model=%s expected=%s got=%s",
            model_name,
            expected_dims,
            len(vector),
        )
        if len(vector) > expected_dims:
            return vector[:expected_dims]
        return vector + [0.0] * (expected_dims - len(vector))
    return vector


def embed_text_with_provider(
    text: str,
    provider: str | None = None,
    *,
    openai_api_key: str | None = None,
    openai_embedding_model: str | None = None,
    openai_api_base: str | None = None,
) -> tuple[list[float], str]:
    active_provider = (provider or settings.embedding_provider).strip().lower()
    if active_provider == "hash":
        return _hash_embed(text, settings.embedding_dimensions), "hash"

    if active_provider == "openai":
        api_key = openai_api_key or settings.openai_api_key
        if not api_key:
            LOGGER.warning("embedding provider=openai but OPENAI_API_KEY is empty; fallback to hash")
            return _hash_embed(text, settings.embedding_dimensions), "hash"
        try:
            return _openai_embed(
                text,
                model=openai_embedding_model,
                api_key=api_key,
                api_base=openai_api_base,
            ), "openai"
        except Exception:
            LOGGER.warning("embedding provider=openai call failed; fallback to hash", exc_info=True)
            return _hash_embed(text, settings.embedding_dimensions), "hash"

    LOGGER.warning("unknown embedding provider=%s; fallback to hash", active_provider)
    return _hash_embed(text, settings.embedding_dimensions), "hash"


def embed_text(
    text: str,
    provider: str | None = None,
    *,
    openai_api_key: str | None = None,
    openai_embedding_model: str | None = None,
    openai_api_base: str | None = None,
) -> list[float]:
    vector, _ = embed_text_with_provider(
        text,
        provider=provider,
        openai_api_key=openai_api_key,
        openai_embedding_model=openai_embedding_model,
        openai_api_base=openai_api_base,
    )
    return vector
