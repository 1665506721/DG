import asyncio
import sys
import types
from datetime import datetime, timezone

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

    class _FakeAsyncSessionLocal:
        async def __aenter__(self):
            return None

        async def __aexit__(self, exc_type, exc, tb):
            return False

    db_session_module.get_db = _fake_get_db
    db_session_module.AsyncSessionLocal = _FakeAsyncSessionLocal
    sys.modules["app.db.session"] = db_session_module

if "app.tasks.jobs" not in sys.modules:
    jobs_module = types.ModuleType("app.tasks.jobs")
    jobs_module.ingest_document_task = types.SimpleNamespace(delay=lambda *_args, **_kwargs: types.SimpleNamespace(id="task-1"))
    jobs_module.backfill_openai_embeddings_task = types.SimpleNamespace(
        delay=lambda *_args, **_kwargs: types.SimpleNamespace(id="task-backfill-1")
    )
    sys.modules["app.tasks.jobs"] = jobs_module


from app.api import library, playbooks  # noqa: E402
from app.models import Asset, Playbook, PlaybookVersion, SystemEvent  # noqa: E402
from app.schemas import (  # noqa: E402
    LibraryAssetCreateRequest,
    LibraryAssetPatchRequest,
    PlaybookCreateRequest,
    PlaybookPatchRequest,
    PlaybookPublishRequest,
)


class _FakeExecResult:
    def __init__(self, rows):
        self._rows = rows

    def scalars(self):
        return self

    def all(self):
        return self._rows


class _FakeAdminDB:
    def __init__(self):
        self.playbooks: list[Playbook] = []
        self.playbook_versions: list[PlaybookVersion] = []
        self.assets: list[Asset] = []
        self.system_events: list[SystemEvent] = []
        self._playbook_id = 1
        self._playbook_version_id = 1
        self._asset_id = 1
        self._system_event_id = 1

    def add(self, obj):
        if isinstance(obj, Playbook):
            if obj.id is None:
                obj.id = self._playbook_id
                self._playbook_id += 1
            if obj.created_at is None:
                obj.created_at = datetime.now(timezone.utc)
            self.playbooks.append(obj)
        elif isinstance(obj, PlaybookVersion):
            if obj.id is None:
                obj.id = self._playbook_version_id
                self._playbook_version_id += 1
            if obj.published_at is None:
                obj.published_at = datetime.now(timezone.utc)
            self.playbook_versions.append(obj)
        elif isinstance(obj, Asset):
            if obj.id is None:
                obj.id = self._asset_id
                self._asset_id += 1
            if obj.created_at is None:
                obj.created_at = datetime.now(timezone.utc)
            self.assets.append(obj)
        elif isinstance(obj, SystemEvent):
            if obj.id is None:
                obj.id = self._system_event_id
                self._system_event_id += 1
            if obj.created_at is None:
                obj.created_at = datetime.now(timezone.utc)
            self.system_events.append(obj)

    async def flush(self):
        return None

    async def commit(self):
        return None

    async def get(self, model, obj_id):
        if model.__name__ == "Playbook":
            return next((item for item in self.playbooks if item.id == obj_id), None)
        if model.__name__ == "Asset":
            return next((item for item in self.assets if item.id == obj_id), None)
        return None

    async def scalar(self, stmt):
        sql = str(stmt)
        params = stmt.compile().params
        if "count(chunks.id)" in sql:
            return 4
        if "count(chunk_embeddings.id)" in sql:
            return 2
        if "FROM system_events" in sql:
            rows = [item for item in self.system_events if item.event_type.startswith("library.embedding_backfill.")]
            rows = sorted(rows, key=lambda item: item.created_at, reverse=True)
            return rows[0] if rows else None
        if "FROM playbooks" in sql and "playbook_versions" not in sql:
            name = params.get("name_1")
            exclude_id = params.get("id_1")
            rows = self.playbooks
            if isinstance(name, str):
                rows = [item for item in rows if item.name == name]
            if isinstance(exclude_id, int):
                rows = [item for item in rows if item.id != exclude_id]
            return rows[0] if rows else None
        if "FROM playbook_versions" in sql:
            playbook_id = params.get("playbook_id_1")
            rows = [item for item in self.playbook_versions if item.playbook_id == playbook_id]
            rows = sorted(rows, key=lambda item: item.version, reverse=True)
            return rows[0] if rows else None
        return None

    async def execute(self, stmt):
        sql = str(stmt)
        params = stmt.compile().params
        if "FROM playbooks" in sql and "is_active" in sql:
            rows = [item for item in self.playbooks if item.is_active]
            exclude_id = params.get("id_1")
            if isinstance(exclude_id, int):
                rows = [item for item in rows if item.id != exclude_id]
            return _FakeExecResult(rows)
        if "FROM playbook_versions" in sql:
            playbook_id = params.get("playbook_id_1")
            rows = [item for item in self.playbook_versions if item.playbook_id == playbook_id]
            rows = sorted(rows, key=lambda item: item.version, reverse=True)
            return _FakeExecResult(rows)
        return _FakeExecResult([])


def test_assets_crud_minimal():
    db = _FakeAdminDB()

    created = asyncio.run(
        library.create_asset(
            payload=LibraryAssetCreateRequest(asset_type="faq", title="Asset A", content="Text A"),
            db=db,
        )
    )
    assert created["title"] == "Asset A"
    assert created["is_enabled"] is True

    updated = asyncio.run(
        library.patch_asset(
            asset_id=created["id"],
            payload=LibraryAssetPatchRequest(is_enabled=False, version=2, title="Asset A v2"),
            db=db,
        )
    )
    assert updated["is_enabled"] is False
    assert updated["version"] == 2
    assert updated["title"] == "Asset A v2"


def test_embedding_status_and_backfill_endpoint():
    db = _FakeAdminDB()
    db.add(
        SystemEvent(
            event_type="library.embedding_backfill.completed",
            payload={"embeddings_created": 2},
        )
    )
    status = asyncio.run(library.get_embedding_status(db=db))
    assert status["total_chunks"] == 4
    assert status["openai_embeddings"] == 2
    assert status["missing_openai_embeddings"] == 2
    assert status["latest_backfill_event"]["event_type"] == "library.embedding_backfill.completed"

    queued = asyncio.run(library.backfill_embeddings(document_id=12, chunk_limit=20, db=db))
    assert queued["ok"] is True
    assert queued["status"] == "queued"
    assert queued["task_id"] == "task-backfill-1"
    assert any(item.event_type == "library.embedding_backfill.queued" for item in db.system_events)


def test_playbook_create_publish_and_activate_flow():
    db = _FakeAdminDB()

    created_a = asyncio.run(
        playbooks.create_playbook(
            payload=PlaybookCreateRequest(name="Playbook A", is_active=True, config_json={"stages": []}),
            db=db,
        )
    )
    assert created_a["is_active"] is True
    assert created_a["latest_version"] == 1

    created_b = asyncio.run(
        playbooks.create_playbook(
            payload=PlaybookCreateRequest(name="Playbook B", is_active=False),
            db=db,
        )
    )
    assert created_b["is_active"] is False
    assert created_b["latest_version"] is None

    patched_b = asyncio.run(
        playbooks.patch_playbook(
            playbook_id=created_b["id"],
            payload=PlaybookPatchRequest(is_active=True),
            db=db,
        )
    )
    assert patched_b["is_active"] is True
    playbook_a = next(item for item in db.playbooks if item.id == created_a["id"])
    assert playbook_a.is_active is False

    first_publish = asyncio.run(
        playbooks.publish_playbook(
            playbook_id=created_b["id"],
            payload=PlaybookPublishRequest(config_json={"stages": [{"key": "qualify", "label": "Qualified"}]}),
            db=db,
        )
    )
    second_publish = asyncio.run(
        playbooks.publish_playbook(
            playbook_id=created_b["id"],
            payload=PlaybookPublishRequest(config_json={"stages": [{"key": "close", "label": "Closing"}]}),
            db=db,
        )
    )
    assert first_publish["version"] == 1
    assert second_publish["version"] == 2
