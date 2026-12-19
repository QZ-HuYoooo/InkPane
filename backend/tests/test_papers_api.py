"""Tests for papers API and static paper assets."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.schemas import PaperContentResponse, PaperSummary
from backend.tests.conftest import SAMPLE_PAPER_ID, seed_sample_paper


def test_list_papers_starts_empty_without_uploads(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))

    with TestClient(app) as client:
        response = client.get("/api/papers")

    assert response.status_code == 200
    assert response.json() == []


def test_list_papers_returns_stored_paper(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))
    seed_sample_paper(data_dir)

    with TestClient(app) as client:
        response = client.get("/api/papers")

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) == 1
    summary = PaperSummary.model_validate(payload[0])
    assert summary.id == SAMPLE_PAPER_ID
    assert summary.status == "ready"
    assert summary.page_count == 3


def test_get_paper_content_returns_blocks_glossary_and_translations(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))
    seed_sample_paper(data_dir)

    with TestClient(app) as client:
        response = client.get(f"/api/papers/{SAMPLE_PAPER_ID}/content")

    assert response.status_code == 200
    content = PaperContentResponse.model_validate(response.json())
    assert content.paper_id == SAMPLE_PAPER_ID
    assert content.page_count == 3

    block_types = {block.type for block in content.blocks}
    assert {"heading", "text", "equation", "figure", "table"}.issubset(block_types)

    text_blocks = [b for b in content.blocks if b.type == "text"]
    assert any(re.search(r"\$[^$]+\$", b.raw_text) for b in text_blocks)

    eq_blocks = [b for b in content.blocks if b.type == "equation"]
    assert any(b.raw_text.startswith("$$") and b.raw_text.endswith("$$") for b in eq_blocks)

    fig_blocks = [b for b in content.blocks if b.type == "figure"]
    assert any(
        b.image_path == f"/static/papers/{SAMPLE_PAPER_ID}/images/fig1.svg"
        for b in fig_blocks
    )

    blocks_by_id = {b.block_id: b for b in content.blocks}
    assert len(content.glossary) >= 1
    for item in content.glossary:
        assert item.first_block_id in blocks_by_id
        assert blocks_by_id[item.first_block_id].page == item.first_page

    assert len(content.translations) >= 1
    assert any(
        re.search(r"\$[^$]+\$", translated)
        for translated in content.translations.values()
    )


def test_get_unknown_paper_content_returns_404(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))

    with TestClient(app) as client:
        response = client.get("/api/papers/unknown-id/content")

    assert response.status_code == 404


def test_static_paper_asset_serving_and_traversal_protection(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))
    seed_sample_paper(data_dir)

    with TestClient(app) as client:
        ok_resp = client.get(f"/static/papers/{SAMPLE_PAPER_ID}/images/fig1.svg")
        assert ok_resp.status_code == 200
        assert ok_resp.headers["content-type"].startswith("image/svg+xml")
        assert "<svg" in ok_resp.text

        pdf_resp = client.get(f"/static/papers/{SAMPLE_PAPER_ID}/original.pdf")
        assert pdf_resp.status_code == 200
        assert pdf_resp.content.startswith(b"%PDF-")

        traversal_paths = [
            f"/static/papers/{SAMPLE_PAPER_ID}/%2e%2e/%2e%2e/app.db",
            f"/static/papers/{SAMPLE_PAPER_ID}/images/%2e%2e/%2e%2e/%2e%2e/app.db",
            "/static/papers/%2e%2e/app.db",
            f"/static/papers/{SAMPLE_PAPER_ID}/images/missing.svg",
        ]
        for path in traversal_paths:
            resp = client.get(path)
            assert resp.status_code == 404, f"Expected 404 for {path}, got {resp.status_code}"
