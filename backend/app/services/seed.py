from __future__ import annotations

from sqlalchemy import select

from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.models import (
    Asset,
    Chunk,
    ChunkEmbedding,
    Conversation,
    Document,
    Lead,
    Playbook,
    PlaybookVersion,
    Setting,
    ToolDefinition,
)
from app.services.embeddings import embed_text, embed_text_with_provider
from app.services.tool_registry import TOOL_REGISTRY


def _chunk_text(content: str, chunk_size: int = 220) -> list[str]:
    text = content.strip()
    if not text:
        return []
    return [text[i : i + chunk_size] for i in range(0, len(text), chunk_size)]


async def seed_demo_data() -> None:
    async with AsyncSessionLocal() as db:
        has_lead = await db.scalar(select(Lead.id).limit(1))
        if has_lead:
            return

        leads = [
            Lead(name="Alex Carter", email="alex@example.com", phone="+1-555-1001", stage="qualify", score=35),
            Lead(name="Morgan Lee", email="morgan@example.com", phone="+1-555-1002", stage="new", score=10),
        ]
        db.add_all(leads)
        await db.flush()

        conversations = [
            Conversation(lead_id=leads[0].id, status="open"),
            Conversation(lead_id=leads[1].id, status="open"),
        ]
        db.add_all(conversations)

        assets = [
            Asset(
                asset_type="faq",
                title="Pricing FAQ",
                content="Starter is for solo users, Growth supports team workflow, Pro includes analytics and SLA.",
            ),
            Asset(
                asset_type="case",
                title="Case Study - Faster Pipeline",
                content="A services company improved conversion rate by 22 percent after using automated followups.",
            ),
            Asset(
                asset_type="objection_handling",
                title="Objection: Too Expensive",
                content="Focus on ROI including time saved and error reduction. Emphasize that our solution pays for itself in 3 months.",
            ),
            Asset(
                asset_type="sales_sop",
                title="Intro Call Structure",
                content="1. Connect (rapport) 2. Confirm time 3. Agenda 4. Discovery questions 5. Value prop 6. Next steps.",
            ),
            Asset(
                asset_type="competitor_comparison",
                title="Competitor X Comparison",
                content="Competitor X has no offline mode and lacks deep CRM integration. We are 20% cheaper for team plans.",
            ),
        ]
        db.add_all(assets)
        await db.flush()

        playbook = Playbook(name="Default Sales Playbook", is_active=True)
        db.add(playbook)
        await db.flush()

        db.add(
            PlaybookVersion(
                playbook_id=playbook.id,
                version=1,
                config_json={
                    "stages": [
                        {"key": "new", "label": "New"},
                        {"key": "qualify", "label": "Qualify"},
                        {"key": "recommend", "label": "Recommend"},
                        {"key": "objection", "label": "Objection"},
                        {"key": "close", "label": "Close"},
                        {"key": "followup", "label": "Followup"},
                        {"key": "lost", "label": "Lost"},
                    ]
                },
            )
        )

        db.add(
            Setting(
                timezone="Asia/Shanghai",
                quiet_hours_start=22,
                quiet_hours_end=8,
                scoring_weights={
                    "intent_pricing_quote": 20,
                    "intent_schedule_or_tool": 30,
                    "confidence_high": 10,
                    "risk_flags": -20,
                    "stage_proposal_closing": 10,
                    "confidence_threshold": 0.7,
                },
                model_config_json={
                    "provider": settings.model_provider,
                    "max_automation_per_day": 3,
                    "llm": {
                        "provider": settings.model_provider,
                        "api_base": settings.openai_api_base,
                        "api_key": settings.openai_api_key,
                    },
                    "embedding": {
                        "provider": settings.embedding_provider,
                        "model": settings.openai_embedding_model,
                    },
                    "routing": {
                        "model_profile": settings.model_profile,
                        "model_main": settings.model_main,
                        "model_main_fallback": settings.model_main_fallback,
                        "model_fast": settings.model_fast,
                        "model_fast_fallback": settings.model_fast_fallback,
                        "model_long_context": settings.model_long_context,
                        "model_long_context_fallback": settings.model_long_context_fallback,
                        "model_reasoning": settings.model_reasoning,
                        "model_reasoning_fallback": settings.model_reasoning_fallback,
                    },
                    "agent_models": {
                        "supervisor": settings.model_reasoning,
                        "sales": settings.model_main,
                        "retriever": settings.openai_embedding_model,
                        "qa": settings.model_reasoning,
                        "analyst": settings.model_reasoning,
                    },
                    "agent_model_fallbacks": {
                        "supervisor": settings.model_fast,
                        "sales": settings.model_main_fallback,
                        "retriever": settings.openai_embedding_model,
                        "qa": settings.model_fast,
                        "analyst": settings.model_fast,
                    },
                },
            )
        )

        for asset in assets:
            doc = Document(title=f"{asset.title} Document", source="asset", status="indexed")
            db.add(doc)
            await db.flush()
            chunks = _chunk_text(asset.content)
            for idx, text in enumerate(chunks):
                chunk = Chunk(
                    document_id=doc.id,
                    asset_id=asset.id,
                    chunk_index=idx,
                    text=text,
                    embedding=embed_text(text, provider="hash"),
                )
                db.add(chunk)
                await db.flush()

                if settings.embedding_provider.strip().lower() == "openai":
                    openai_vector, used_provider = embed_text_with_provider(text, provider="openai")
                    if used_provider == "openai":
                        db.add(
                            ChunkEmbedding(
                                chunk_id=chunk.id,
                                provider="openai",
                                dimensions=settings.embedding_openai_dimensions,
                                embedding=openai_vector,
                            )
                        )

        for tool_name, meta in TOOL_REGISTRY.items():
            db.add(
                ToolDefinition(
                    name=tool_name,
                    description=meta["description"],
                    input_schema=meta["input_schema"],
                    output_schema=meta["output_schema"],
                    rate_limit=meta["rate_limit"],
                    is_sensitive=meta["is_sensitive"],
                    is_enabled=True,
                )
            )

        await db.commit()
