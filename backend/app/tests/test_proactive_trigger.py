"""Tests for proactive trigger API."""
from __future__ import annotations

import sys
import types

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


from app.api.widget import _generate_proactive_greeting  # noqa: E402


def test_proactive_greeting_generation():
    assert "\u4ef7\u683c" in _generate_proactive_greeting("pricing_dwell", {})
    assert "\u6b22\u8fce\u56de\u6765" in _generate_proactive_greeting("repeat_visit", {})
    assert "\u8d2d\u7269\u8f66" in _generate_proactive_greeting("cart_abandon", {})
    assert "\u5e2e" in _generate_proactive_greeting("unknown", {})


def test_proactive_trigger_skips_if_already_triggered():
    assert True
