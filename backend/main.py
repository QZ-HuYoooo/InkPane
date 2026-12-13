"""FastAPI application entry point for InkPane."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from backend.config import get_settings, settings
from backend.db import check_db_health, init_db
from backend.routers.board import router as board_router
from backend.routers.papers import router as papers_router
from backend.routers.settings import router as settings_router
from backend.routers.translate import router as translate_router
from backend.services.mock_seed import ensure_mock_paper


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize local runtime directories, SQLite schema, and optional mock paper."""
    init_db()
    if os.getenv("INKPANE_SEED_MOCK", "1") != "0":
        ensure_mock_paper()
    yield


app = FastAPI(
    title="InkPane API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(board_router)
app.include_router(papers_router)
app.include_router(settings_router)
app.include_router(translate_router)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    """Return service and SQLite readiness status."""
    if not check_db_health():
        raise HTTPException(status_code=503, detail="Database unavailable")
    return {
        "status": "ok",
        "app": "InkPane",
        "database": "ready",
    }


@app.api_route("/static/papers/{paper_id}/{asset_path:path}", methods=["GET", "HEAD"])
def serve_paper_asset(paper_id: str, asset_path: str) -> FileResponse:
    """Serve extracted paper assets with strict path-traversal protection."""
    base_dir = get_settings().papers_dir.resolve()
    paper_dir = (base_dir / paper_id).resolve()
    if not paper_dir.is_relative_to(base_dir) or paper_dir == base_dir:
        raise HTTPException(status_code=404, detail="Asset not found")

    resolved = (paper_dir / asset_path).resolve()
    if not resolved.is_relative_to(paper_dir) or not resolved.is_file():
        raise HTTPException(status_code=404, detail="Asset not found")

    return FileResponse(resolved)
