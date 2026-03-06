from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "AI Sales Backend"
    app_env: str = "dev"
    secret_key: str = "replace-this-secret-key"
    access_token_expire_minutes: int = 60 * 24

    admin_username: str = "admin"
    admin_password: str = "replace-this-admin-password"
    admin_timezone: str = "Asia/Shanghai"
    cors_allowed_origins: str = "http://localhost:3300,http://127.0.0.1:3300,http://localhost:3000,http://127.0.0.1:3000"
    widget_rate_limit_enabled: bool = True
    widget_rate_limit_visitor_per_min: int = 30
    widget_rate_limit_ip_per_min: int = 60

    database_url: str = "postgresql+asyncpg://postgres:postgres@postgres:5432/ai_sales"
    redis_url: str = "redis://redis:6379/0"

    embedding_dimensions: int = 8
    embedding_provider: str = "hash"
    embedding_openai_dimensions: int = 1024
    openai_embedding_model: str = "text-embedding-v4"
    rag_top_k: int = 3

    model_provider: str = "openai"
    openai_api_key: str = ""
    openai_api_base: str = "https://dashscope.aliyuncs.com/compatible-mode/v1"
    openai_model: str = "qwen-plus-latest"
    model_profile: str = "plan_a_cost_latency"
    model_main: str = "qwen-plus-latest"
    model_main_fallback: str = "qwen-turbo-latest"
    model_fast: str = "qwen-turbo-latest"
    model_fast_fallback: str = "qwen-plus-latest"
    model_long_context: str = "qwen-max-latest"
    model_long_context_fallback: str = "qwen-plus-latest"
    model_reasoning: str = "qwen-plus-latest"
    model_reasoning_fallback: str = "qwen-turbo-latest"
    llm_request_timeout_seconds: int = 30

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()
