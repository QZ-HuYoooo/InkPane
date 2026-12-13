"""Phase 1 tests for mock paper seeding, papers API, and static paper assets."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from backend.main import app
from backend.schemas import PaperContentResponse, PaperSummary
from backend.services.mock_seed import MOCK_PAPER_ID, ensure_mock_paper


def test_ensure_mock_paper_is_idempotent_and_creates_artifacts(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))

    first_id = ensure_mock_paper(data_dir)
    assert first_id == MOCK_PAPER_ID

    paper_dir = data_dir / "papers" / MOCK_PAPER_ID
    blocks_path = paper_dir / "blocks.json"
    glossary_path = paper_dir / "glossary.json"
    fig_path = paper_dir / "images" / "fig1.svg"
    pdf_path = paper_dir / "original.pdf"

    assert blocks_path.is_file()
    assert glossary_path.is_file()
    assert fig_path.is_file()
    assert pdf_path.is_file()
    assert "<svg" in fig_path.read_text(encoding="utf-8")

    reader = PdfReader(str(pdf_path))
    assert len(reader.pages) == 3
    assert "Sparse Spectral Attention" in (reader.pages[0].extract_text() or "")
    assert "CFL" in (reader.pages[1].extract_text() or "")
    assert "Navier-Stokes" in (reader.pages[2].extract_text() or "")

    # Remove original.pdf and modify blocks.json sentinel to verify second call
    # preserves blocks.json while backfilling missing original.pdf.
    pdf_path.unlink()
    sentinel = '{"sentinel": true}'
    blocks_path.write_text(sentinel, encoding="utf-8")
    second_id = ensure_mock_paper(data_dir)

    assert second_id == MOCK_PAPER_ID
    assert blocks_path.read_text(encoding="utf-8") == sentinel
    assert pdf_path.is_file()


def test_list_papers_returns_seeded_paper(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))

    with TestClient(app) as client:
        response = client.get("/api/papers")

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) == 1
    summary = PaperSummary.model_validate(payload[0])
    assert summary.id == MOCK_PAPER_ID
    assert summary.status == "ready"
    assert summary.page_count == 3


def test_get_paper_content_returns_blocks_glossary_and_translations(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    data_dir = tmp_path / "data"
    monkeypatch.setenv("INKPANE_DATA_DIR", str(data_dir))

    with TestClient(app) as client:
        response = client.get(f"/api/papers/{MOCK_PAPER_ID}/content")

    assert response.status_code == 200
    content = PaperContentResponse.model_validate(response.json())
    assert content.paper_id == MOCK_PAPER_ID
    assert content.page_count == 3

    block_types = {block.type for block in content.blocks}
    assert {"heading", "text", "equation", "figure", "table"}.issubset(block_types)

    text_blocks = [b for b in content.blocks if b.type == "text"]
    assert any(re.search(r"\$[^$]+\$", b.raw_text) for b in text_blocks)

    eq_blocks = [b for b in content.blocks if b.type == "equation"]
    assert any(b.raw_text.startswith("$$") and b.raw_text.endswith("$$") for b in eq_blocks)

    fig_blocks = [b for b in content.blocks if b.type == "figure"]
    assert any(
        b.image_path == f"/static/papers/{MOCK_PAPER_ID}/images/fig1.svg"
        for b in fig_blocks
    )

    blocks_by_id = {b.block_id: b for b in content.blocks}
    assert len(content.glossary) >= 4
    for item in content.glossary:
        assert item.first_block_id in blocks_by_id
        assert blocks_by_id[item.first_block_id].page == item.first_page

    assert len(content.translations) >= 2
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

    with TestClient(app) as client:
        ok_resp = client.get(f"/static/papers/{MOCK_PAPER_ID}/images/fig1.svg")
        assert ok_resp.status_code == 200
        assert ok_resp.headers["content-type"].startswith("image/svg+xml")
        assert "<svg" in ok_resp.text

        pdf_resp = client.get(f"/static/papers/{MOCK_PAPER_ID}/original.pdf")
        assert pdf_resp.status_code == 200
        assert pdf_resp.content.startswith(b"%PDF-")

        traversal_paths = [
            f"/static/papers/{MOCK_PAPER_ID}/%2e%2e/%2e%2e/app.db",
            f"/static/papers/{MOCK_PAPER_ID}/images/%2e%2e/%2e%2e/%2e%2e/app.db",
            "/static/papers/%2e%2e/app.db",
            f"/static/papers/{MOCK_PAPER_ID}/images/missing.svg",
        ]
        for path in traversal_paths:
            resp = client.get(path)
            assert resp.status_code == 404, f"Expected 404 for {path}, got {resp.status_code}"
