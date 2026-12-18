"""Application settings, loaded from the environment."""
from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """All runtime configuration. Nothing is hard-coded in the app itself."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://focuslens:focuslens@localhost:5432/focuslens"

    secret_key: str = "change-me-to-a-long-random-string"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24 * 7

    environment: str = "development"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Sign in with Google is enabled only when this is set.
    google_client_id: str = ""

    demo_email: str = "demo@focuslens.app"
    demo_password: str = "demo-focus-2024"

    run_scheduler: bool = True

    @field_validator("database_url")
    @classmethod
    def _use_psycopg3(cls, value: str) -> str:
        """Point a bare ``postgresql://`` URL at psycopg 3.

        Managed Postgres hosts (Neon, Supabase, Railway) hand out a URL with
        no driver in the scheme. SQLAlchemy reads that as psycopg2, which this
        project does not install, so the first query would fail on a missing
        module rather than anything to do with the database. Rewriting the
        scheme here means the same code runs against Docker locally and a
        hosted database in production, and Alembic picks it up too, since the
        migration environment reads this same setting.
        """
        for prefix in ("postgresql://", "postgres://"):
            if value.startswith(prefix):
                return f"postgresql+psycopg://{value[len(prefix):]}"
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Cached so the environment is read once per process."""
    return Settings()


settings = get_settings()
