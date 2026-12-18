"""Shared pytest fixtures.

Tests run against a real PostgreSQL database, because the insight logic lives in
SQL views and timezone-aware queries that SQLite cannot express. Each test gets a
clean schema, so no test can depend on another's leftovers.
"""
from __future__ import annotations

import os
import uuid
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

# The suite TRUNCATEs every table between tests, so it must never point at a
# database holding real data. `setdefault` was not enough: inside the API
# container DATABASE_URL is already set to the development database, so the
# tests would happily wipe it. Always force our own database name instead,
# keeping whatever host, port and credentials the environment supplies.
TEST_DATABASE_NAME = "focuslens_test"
DEFAULT_DATABASE_URL = (
    "postgresql+psycopg://focuslens:focuslens@localhost:5433/" + TEST_DATABASE_NAME
)


def _test_database_url() -> str:
    """Return a URL that is guaranteed to name the test database."""
    url = os.environ.get("TEST_DATABASE_URL") or os.environ.get("DATABASE_URL")
    if not url:
        return DEFAULT_DATABASE_URL
    base, _, name = url.rpartition("/")
    if not base:
        return DEFAULT_DATABASE_URL
    # Keep any ?options= suffix that followed the database name.
    query = name.partition("?")[2]
    return f"{base}/{TEST_DATABASE_NAME}" + (f"?{query}" if query else "")


TEST_DATABASE_URL = _test_database_url()
os.environ["DATABASE_URL"] = TEST_DATABASE_URL
os.environ.setdefault("SECRET_KEY", "test-secret-key-not-for-production")
os.environ.setdefault("RUN_SCHEDULER", "false")

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402

from app.db import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402

engine = create_engine(TEST_DATABASE_URL, pool_pre_ping=True)
TestSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def _ensure_database_exists() -> None:
    """Create the test database if it is not there yet."""
    admin_url = TEST_DATABASE_URL.rsplit("/", 1)[0] + "/postgres"
    admin_engine = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    name = TEST_DATABASE_URL.rsplit("/", 1)[1]
    with admin_engine.connect() as connection:
        exists = connection.execute(
            text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": name}
        ).scalar()
        if not exists:
            connection.execute(text(f'CREATE DATABASE "{name}"'))
    admin_engine.dispose()


@pytest.fixture(scope="session", autouse=True)
def database() -> Iterator[None]:
    """Build the schema once per test session, from the real migrations."""
    _ensure_database_exists()

    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", TEST_DATABASE_URL)
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    yield
    engine.dispose()


@pytest.fixture(autouse=True)
def clean_tables() -> Iterator[None]:
    """Empty every table between tests, leaving the schema and views in place."""
    yield
    with engine.begin() as connection:
        table_names = ", ".join(
            f'"{table.name}"' for table in reversed(Base.metadata.sorted_tables)
        )
        connection.execute(text(f"TRUNCATE {table_names} RESTART IDENTITY CASCADE"))


@pytest.fixture
def db() -> Iterator[Session]:
    session = TestSessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def client(db: Session) -> Iterator[TestClient]:
    """A TestClient that shares the test's database session."""

    def override_get_db() -> Iterator[Session]:
        yield db

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def signup_payload() -> dict[str, str]:
    return {
        "email": f"user-{uuid.uuid4().hex[:8]}@example.com",
        "password": "a-good-password",
        "name": "Test User",
        "timezone": "Europe/London",
    }


@pytest.fixture
def auth_headers(client: TestClient, signup_payload: dict[str, str]) -> dict[str, str]:
    """Create an account and return headers that authenticate as it."""
    response = client.post("/api/auth/signup", json=signup_payload)
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}
