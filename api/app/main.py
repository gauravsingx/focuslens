"""FastAPI application factory and router wiring."""
from __future__ import annotations

import importlib.util
from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings

API_PREFIX = "/api"


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Start the weekly-report scheduler alongside the API, if enabled."""
    scheduler = None
    if settings.run_scheduler and importlib.util.find_spec("app.services.scheduler"):
        from app.services.scheduler import start_scheduler

        scheduler = start_scheduler()
    try:
        yield
    finally:
        if scheduler is not None:
            scheduler.shutdown(wait=False)


def create_app() -> FastAPI:
    app = FastAPI(
        title="FocusLens API",
        version="1.0.0",
        description="Focus sessions, tasks, and insights about how you actually work.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health", tags=["meta"])
    def health() -> dict[str, str]:
        return {"status": "ok", "environment": settings.environment}

    _register_routers(app)
    return app


def _register_routers(app: FastAPI) -> None:
    """Attach every router that exists. Routers arrive phase by phase."""
    router_modules = (
        "auth",
        "projects",
        "tasks",
        "notes",
        "boards",
        "reminders",
        "sessions",
        "today",
        "insights",
        "reports",
        "export",
    )
    for module_name in router_modules:
        dotted = f"app.routers.{module_name}"
        if importlib.util.find_spec(dotted) is None:
            continue  # this router has not been written yet
        module = importlib.import_module(dotted)
        app.include_router(module.router, prefix=API_PREFIX)


app = create_app()
