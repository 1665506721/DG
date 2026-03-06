import asyncio
import sys
import types
from types import SimpleNamespace

import pytest
from sqlalchemy.types import UserDefinedType


class _Vector(UserDefinedType):
    def __init__(self, *args, **kwargs):
        super().__init__()
        self.args = args
        self.kwargs = kwargs

    def get_col_spec(self, **_kwargs):
        return "VECTOR"


if "pgvector" not in sys.modules:
    pgvector_module = types.ModuleType("pgvector")
    pgvector_sqlalchemy_module = types.ModuleType("pgvector.sqlalchemy")
    pgvector_sqlalchemy_module.Vector = _Vector
    pgvector_module.sqlalchemy = pgvector_sqlalchemy_module
    sys.modules["pgvector"] = pgvector_module
    sys.modules["pgvector.sqlalchemy"] = pgvector_sqlalchemy_module

if "app.db.session" not in sys.modules:
    db_session_module = types.ModuleType("app.db.session")

    async def _fake_get_db():
        if False:
            yield None

    db_session_module.get_db = _fake_get_db
    sys.modules["app.db.session"] = db_session_module

jobs_module = sys.modules.get("app.tasks.jobs")
if jobs_module is None:
    jobs_module = types.ModuleType("app.tasks.jobs")
    sys.modules["app.tasks.jobs"] = jobs_module
if not hasattr(jobs_module, "crawl_comments_task"):
    jobs_module.crawl_comments_task = SimpleNamespace(delay=lambda *_args, **_kwargs: SimpleNamespace(id="task-1"))


from app.api import crawlers, settings as settings_api  # noqa: E402
from app.core.config import settings  # noqa: E402
from app.models import CrawlRun, Setting  # noqa: E402
from app.schemas import CrawlRunCreateRequest, SettingPatchRequest  # noqa: E402


class _FakeSettingsDB:
    def __init__(self):
        self.record = None
        self.added = []

    async def scalar(self, _stmt):
        return self.record

    def add(self, obj):
        self.added.append(obj)
        if isinstance(obj, Setting):
            self.record = obj

    async def commit(self):
        return None


class _FakeCrawlerDB:
    def __init__(self):
        self.runs = []
        self._run_id = 1

    def add(self, obj):
        if isinstance(obj, CrawlRun):
            if obj.id is None:
                obj.id = self._run_id
                self._run_id += 1
            self.runs.append(obj)

    async def flush(self):
        return None

    async def commit(self):
        return None


def test_get_settings_returns_agent_model_fallback_defaults():
    payload = asyncio.run(settings_api.get_settings(db=_FakeSettingsDB()))
    assert payload["model_main"] == settings.model_main
    assert payload["agent_models"]["sales"] == settings.model_main
    assert payload["agent_model_fallbacks"]["sales"] == settings.model_main_fallback
    assert payload["agent_model_fallbacks"]["supervisor"] == settings.model_fast
    assert payload["effective_llm_provider"] == settings.model_provider
    assert payload["effective_embedding_provider"] == settings.embedding_provider
    assert payload["effective_agent_models"]["sales"] == settings.model_main


def test_patch_settings_persists_agent_model_fallbacks_and_routing():
    db = _FakeSettingsDB()
    asyncio.run(
        settings_api.patch_settings(
            payload=SettingPatchRequest(
                llm_provider="openai",
                llm_api_base="https://dashscope.aliyuncs.com/compatible-mode/v1",
                llm_api_key="demo-key",
                model_main="qwen-max-latest",
                model_main_fallback="qwen-plus-latest",
                model_reasoning="qwen-plus-latest",
                model_reasoning_fallback="qwen-turbo-latest",
                agent_models={"supervisor": "qwen-plus-latest", "sales": "qwen-max-latest"},
                agent_model_fallbacks={"supervisor": "qwen-turbo-latest", "sales": "qwen-plus-latest"},
            ),
            db=db,
        )
    )

    assert db.record is not None
    model_config = db.record.model_config_json
    assert model_config["routing"]["model_main"] == "qwen-max-latest"
    assert model_config["routing"]["model_reasoning_fallback"] == "qwen-turbo-latest"
    assert model_config["agent_models"]["supervisor"] == "qwen-plus-latest"
    assert model_config["agent_model_fallbacks"]["sales"] == "qwen-plus-latest"

    response = asyncio.run(settings_api.get_settings(db=db))
    assert response["agent_models"]["sales"] == "qwen-max-latest"
    assert response["agent_model_fallbacks"]["supervisor"] == "qwen-turbo-latest"
    assert response["effective_llm_api_base"] == "https://dashscope.aliyuncs.com/compatible-mode/v1"
    assert response["effective_agent_models"]["supervisor"] == "qwen-plus-latest"


def test_get_settings_effective_values_fall_back_to_env_for_blank_db_fields(monkeypatch):
    monkeypatch.setattr(settings, "openai_api_key", "env-key")
    monkeypatch.setattr(settings, "openai_api_base", "https://dashscope.aliyuncs.com/compatible-mode/v1")
    monkeypatch.setattr(settings, "embedding_provider", "openai")
    monkeypatch.setattr(settings, "openai_embedding_model", "text-embedding-v4")

    db = _FakeSettingsDB()
    db.record = Setting(
        timezone="Asia/Shanghai",
        quiet_hours_start=22,
        quiet_hours_end=8,
        scoring_weights={},
        model_config_json={
            "llm": {"provider": "openai", "api_base": "", "api_key": ""},
            "embedding": {"provider": "", "model": ""},
            "routing": {"model_main": "", "model_main_fallback": ""},
            "agent_models": {"sales": "", "qa": ""},
            "agent_model_fallbacks": {"sales": ""},
        },
    )

    payload = asyncio.run(settings_api.get_settings(db=db))
    assert payload["llm_api_key"] == ""
    assert payload["embedding_provider"] == ""
    assert payload["model_main"] == ""
    assert payload["agent_models"]["sales"] == ""
    assert payload["effective_llm_api_base"] == "https://dashscope.aliyuncs.com/compatible-mode/v1"
    assert payload["effective_embedding_provider"] == "openai"
    assert payload["effective_embedding_model"] == "text-embedding-v4"
    assert payload["effective_agent_models"]["sales"] == settings.model_main
    assert payload["effective_agent_model_fallbacks"]["sales"] == settings.model_main_fallback


def test_create_run_rejects_removed_platform():
    db = _FakeCrawlerDB()
    with pytest.raises(Exception) as exc_info:
        asyncio.run(
            crawlers.create_run(
                payload=CrawlRunCreateRequest(platform="weibo", target="https://weibo.com/detail/123", max_comments=5),
                db=db,
            )
        )
    assert getattr(exc_info.value, "status_code", None) == 400
    assert "unsupported platform" in str(getattr(exc_info.value, "detail", ""))


def test_create_run_allows_supported_platform(monkeypatch):
    monkeypatch.setattr(crawlers, "crawl_comments_task", SimpleNamespace(delay=lambda *_args, **_kwargs: SimpleNamespace(id="task-123")))
    db = _FakeCrawlerDB()
    response = asyncio.run(
        crawlers.create_run(
            payload=CrawlRunCreateRequest(platform="reddit", target="https://www.reddit.com/comments/abc123", max_comments=5),
            db=db,
        )
    )
    assert response["ok"] is True
    assert response["status"] == "queued"
    assert response["task_id"] == "task-123"
    assert len(db.runs) == 1


def test_create_run_allows_webpage_platform_and_normalizes_target(monkeypatch):
    monkeypatch.setattr(crawlers, "crawl_comments_task", SimpleNamespace(delay=lambda *_args, **_kwargs: SimpleNamespace(id="task-web")) )
    db = _FakeCrawlerDB()
    response = asyncio.run(
        crawlers.create_run(
            payload=CrawlRunCreateRequest(platform="webpage", target="https://example.com/article", max_comments=8),
            db=db,
        )
    )
    assert response["ok"] is True
    assert response["task_id"] == "task-web"
    assert len(db.runs) == 1
    assert db.runs[0].platform == "webpage"
    assert db.runs[0].target == "https://example.com/article"
