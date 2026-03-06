from sqlalchemy import text

from app.db.session import engine
from app.models import Base
from app.services.seed import seed_demo_data


async def init_database() -> None:
    async with engine.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
        # Keep local dev DB compatible when schema evolves without migrations.
        await conn.execute(text("ALTER TABLE IF EXISTS leads ADD COLUMN IF NOT EXISTS visitor_id VARCHAR(64)"))
        await conn.execute(text("DELETE FROM crawl_runs WHERE lower(platform) IN ('weibo', 'xiaohongshu')"))

    await seed_demo_data()
