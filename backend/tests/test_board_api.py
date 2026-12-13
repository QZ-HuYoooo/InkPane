"""Tests for per-paper Excalidraw whiteboard persistence API."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.schemas import BoardResponse
from backend.services.mock_seed import MOCK_PAPER_ID


def test_get_empty_board_returns_default_state(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path / "data"))

    with TestClient(app) as client:
        response = client.get(f"/api/board/{MOCK_PAPER_ID}")

    assert response.status_code == 200
    board = BoardResponse.model_validate(response.json())
    assert board.paper_id == MOCK_PAPER_ID
    assert board.elements == []
    assert board.app_state == {}
    assert board.updated_at is None


def test_put_and_get_board_round_trip(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path / "data"))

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
    }

    with TestClient(app) as client:
        put_resp = client.put(f"/api/board/{MOCK_PAPER_ID}", json=payload)
        assert put_resp.status_code == 200
        saved = BoardResponse.model_validate(put_resp.json())
        assert saved.paper_id == MOCK_PAPER_ID
        assert saved.elements == payload["elements"]
        assert saved.app_state == payload["app_state"]
        assert saved.updated_at is not None

        get_resp = client.get(f"/api/board/{MOCK_PAPER_ID}")
        assert get_resp.status_code == 200
        loaded = BoardResponse.model_validate(get_resp.json())
        assert loaded == saved

        updated_payload = {
            "elements": [payload["elements"][0]],
            "app_state": {"viewBackgroundColor": "#0F1115"},
        }
        put_resp_2 = client.put(f"/api/board/{MOCK_PAPER_ID}", json=updated_payload)
        assert put_resp_2.status_code == 200
        saved_2 = BoardResponse.model_validate(put_resp_2.json())
        assert saved_2.elements == updated_payload["elements"]
        assert saved_2.app_state == updated_payload["app_state"]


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
