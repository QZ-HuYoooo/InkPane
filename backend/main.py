"""FastAPI application entry point for InkPane."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from backend.config import settings
from backend.db import check_db_health, init_db


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize local runtime directories and SQLite schema on startup."""
    init_db()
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
