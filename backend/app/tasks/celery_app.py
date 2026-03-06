from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "ai_sales",
    broker=settings.redis_url,
    backend=settings.redis_url,
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone=settings.admin_timezone,
    enable_utc=True,
    include=["app.tasks.jobs"],
)
