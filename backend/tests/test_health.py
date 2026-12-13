"""Phase 0 tests for SQLite initialization and the health endpoint."""

from __future__ import annotations

from contextlib import closing
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.db import check_db_health, get_connection, init_db
from backend.main import app


def test_init_db_creates_directories_and_tables(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))

    db_path = init_db()

    assert data_dir.is_dir()
    assert (data_dir / "papers").is_dir()
    assert db_path == data_dir / "app.db"
    assert db_path.is_file()
    assert check_db_health() is True

    with closing(get_connection()) as conn:
        rows = conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table'"
        ).fetchall()
    tables = {row["name"] for row in rows}
    assert {"papers", "translations", "glossaries", "boards"}.issubset(tables)


def test_health_endpoint(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))

    with TestClient(app) as client:
        response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "app": "InkPane",
        "database": "ready",
    }
    assert (data_dir / "app.db").is_file()
