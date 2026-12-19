"""Tests for per-paper Excalidraw whiteboard persistence API."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.db import get_board, init_db, upsert_board
from backend.main import app
from backend.schemas import BoardResponse
from backend.tests.conftest import SAMPLE_PAPER_ID, seed_sample_paper


def test_get_empty_board_returns_default_state(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))
    seed_sample_paper(data_dir)

    with TestClient(app) as client:
        response = client.get(f"/api/board/{SAMPLE_PAPER_ID}")

    assert response.status_code == 200
    board = BoardResponse.model_validate(response.json())
    assert board.paper_id == SAMPLE_PAPER_ID
    assert board.elements == []
    assert board.app_state == {}
    assert board.files == {}
    assert board.updated_at is None


def test_put_and_get_board_round_trip(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))
    seed_sample_paper(data_dir)

    payload = {
        "elements": [
            {
                "id": "note-1",
                "type": "text",
                "x": 120,
                "y": 80,
                "text": "Key derivation for HTG",
                "customData": {"block_id": "p1_b2"},
            },
            {
                "id": "rect-1",
                "type": "rectangle",
                "x": 100,
                "y": 60,
                "width": 240,
                "height": 90,
            },
        ],
        "app_state": {
            "viewBackgroundColor": "#FFFFFF",
            "zoom": {"value": 1.25},
        },
        "files": {
            "file-eq-1": {
                "id": "file-eq-1",
                "mimeType": "image/svg+xml",
                "dataURL": "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
                "created": 1734080000000,
            }
        },
    }

    with TestClient(app) as client:
        put_resp = client.put(f"/api/board/{SAMPLE_PAPER_ID}", json=payload)
        assert put_resp.status_code == 200
        saved = BoardResponse.model_validate(put_resp.json())
        assert saved.paper_id == SAMPLE_PAPER_ID
        assert saved.elements == payload["elements"]
        assert saved.app_state == payload["app_state"]
        assert saved.files == payload["files"]
        assert saved.updated_at is not None

        get_resp = client.get(f"/api/board/{SAMPLE_PAPER_ID}")
        assert get_resp.status_code == 200
        loaded = BoardResponse.model_validate(get_resp.json())
        assert loaded == saved

        updated_payload = {
            "elements": [payload["elements"][0]],
            "app_state": {"viewBackgroundColor": "#0F1115"},
        }
        put_resp_2 = client.put(f"/api/board/{SAMPLE_PAPER_ID}", json=updated_payload)
        assert put_resp_2.status_code == 200
        saved_2 = BoardResponse.model_validate(put_resp_2.json())
        assert saved_2.elements == updated_payload["elements"]
        assert saved_2.app_state == updated_payload["app_state"]
        assert saved_2.files == {}


def test_board_endpoints_return_404_for_unknown_paper(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path / "data"))

    with TestClient(app) as client:
        get_resp = client.get("/api/board/nonexistent-paper")
        put_resp = client.put(
            "/api/board/nonexistent-paper",
            json={"elements": [], "app_state": {}},
        )

    assert get_resp.status_code == 404
    assert put_resp.status_code == 404


def test_init_db_migrates_legacy_boards_table_missing_files_json(tmp_path: Path) -> None:
    data_dir = tmp_path / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    db_path = data_dir / "app.db"

    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            """
            CREATE TABLE boards (
                paper_id TEXT PRIMARY KEY,
                elements_json TEXT,
                app_state_json TEXT,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.execute(
            """
            INSERT INTO boards (paper_id, elements_json, app_state_json, updated_at)
            VALUES (?, ?, ?, ?)
            """,
            ("legacy-paper", '[{"id":"el-1"}]', '{"zoom":{"value":1}}', "2026-01-01T00:00:00Z"),
        )
        conn.commit()
    finally:
        conn.close()

    migrated_path = init_db(data_dir)
    assert migrated_path == db_path

    legacy_board = get_board("legacy-paper", db_path=db_path)
    assert legacy_board is not None
    assert legacy_board["elements"] == [{"id": "el-1"}]
    assert legacy_board["app_state"] == {"zoom": {"value": 1}}
    assert legacy_board["files"] == {}

    files_payload = {"img-1": {"id": "img-1", "mimeType": "image/png", "dataURL": "data:image/png;base64,AA=="}}
    upsert_board(
        paper_id="legacy-paper",
        elements=[{"id": "el-1"}],
        app_state={"zoom": {"value": 1}},
        files=files_payload,
        db_path=db_path,
    )
    updated_board = get_board("legacy-paper", db_path=db_path)
    assert updated_board is not None
    assert updated_board["files"] == files_payload
