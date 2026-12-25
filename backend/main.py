"""FastAPI application entry point for AURA Twin."""
from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from .config import APP_VERSION, FRONTEND_DIST, Settings, get_settings
from .db import init_db
from .repository import Repository
from .routers import copilot, meta, telemetry, twin
from .seed import seed_database
from .services import TwinService

API_PREFIX = "/api/v1"
CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]


def create_app(
    db_path: str | Path | None = None,
    *,
    seed_on_start: bool | None = None,
    today=None,
) -> FastAPI:
    settings: Settings = get_settings(db_path)
    if seed_on_start is not None:
        settings = Settings(
            db_path=settings.db_path,
            seed_on_start=seed_on_start,
            llm_api_key=settings.llm_api_key,
            llm_base_url=settings.llm_base_url,
            llm_model=settings.llm_model,
        )
    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    init_db(settings.db_path)
    repo = Repository(settings.db_path)
    if settings.seed_on_start and repo.count_days() == 0:
        seed_database(repo, today=today)

    app = FastAPI(title="AURA Twin", version=APP_VERSION)
    app.state.settings = settings
    app.state.service = TwinService(repo, settings)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(GZipMiddleware, minimum_size=800)

    @app.middleware("http")
    async def cache_headers(request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path.startswith("/assets/"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif path == "/" or path.endswith(".html") or path == "/manifest.json":
            response.headers.setdefault("Cache-Control", "no-cache")
        return response

    for module in (meta, telemetry, twin, copilot):
        app.include_router(module.router, prefix=API_PREFIX)

    if FRONTEND_DIST.is_dir() and (FRONTEND_DIST / "index.html").is_file():
        app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
    else:

        @app.get("/", include_in_schema=False)
        def root() -> dict[str, str]:
            return {
                "name": "AURA Twin API",
                "version": APP_VERSION,
                "docs": "/docs",
                "api": API_PREFIX,
                "frontend": "not built yet — run `npm run build` inside frontend/",
            }

    return app


app = create_app()
