"""Tests for PDF upload endpoint, parser adapters, and automatic glossary extraction."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from backend.main import app
from backend.schemas import PaperContentResponse, PaperSummary
from backend.services.pdf_parser import PyPdfParserAdapter, get_pdf_parser


def _escape_pdf_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _build_pdf_bytes(pages_lines: list[list[str]], title: str | None = None) -> bytes:
    """Create a valid multi-page PDF with real embedded Helvetica text streams."""
    writer = PdfWriter()
    if title is not None:
        writer.add_metadata({"/Title": title})

    font_dict = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )

    for lines in pages_lines:
        page = writer.add_blank_page(width=612, height=792)
        font_ref = writer._add_object(font_dict)
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font_ref})}
        )

        if lines:
            commands = ["BT", "/F1 12 Tf", "72 720 Td", "18 TL"]
            for idx, line in enumerate(lines):
                escaped = _escape_pdf_text(line)
                commands.append(f"({escaped}) Tj" if idx == 0 else f"T* ({escaped}) Tj")
            commands.append("ET")
            stream = DecodedStreamObject()
            stream.set_data("\n".join(commands).encode("latin-1"))
            stream_ref = writer._add_object(stream)
            page[NameObject("/Contents")] = stream_ref

    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_get_pdf_parser_returns_pypdf_adapter() -> None:
    adapter = get_pdf_parser("pypdf")
    assert isinstance(adapter, PyPdfParserAdapter)
    assert adapter.name == "pypdf"
    assert adapter.is_available() is True


def test_upload_valid_two_page_pdf_parses_blocks_glossary_and_serves_original(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("INKPANE_PDF_PARSER", "pypdf")

    pdf_bytes = _build_pdf_bytes(
        pages_lines=[
            [
                "1. Introduction",
                "We introduce a Heterogeneous Task Graph (HTG) for multi-agent planning.",
                "Our solver handles Partial Differential Equation (PDE) constraints cleanly.",
                "$$\\nabla \\cdot u = 0$$",
            ],
            [
                "2. Numerical Solver",
                "Time integration uses fourth-order Runge-Kutta (RK4) stepping.",
                "We reuse the Heterogeneous Task Graph (HTG) schedule on page two.",
            ],
        ],
        title="Task Graph PDE Solvers",
    )

    with TestClient(app) as client:
        upload_resp = client.post(
            "/api/papers/upload",
            files={"file": ("task_graph_paper.pdf", pdf_bytes, "application/pdf")},
        )
        assert upload_resp.status_code == 200
        summary = PaperSummary.model_validate(upload_resp.json())
        assert summary.title == "Task Graph PDE Solvers"
        assert summary.filename == "task_graph_paper.pdf"
        assert summary.status == "ready"
        assert summary.page_count == 2

        pdf_resp = client.get(f"/static/papers/{summary.id}/original.pdf")
        assert pdf_resp.status_code == 200
        assert pdf_resp.content.startswith(b"%PDF-")

        content_resp = client.get(f"/api/papers/{summary.id}/content")
        assert content_resp.status_code == 200
        content = PaperContentResponse.model_validate(content_resp.json())
        assert content.paper_id == summary.id
        assert content.page_count == 2
        assert any(b.type == "heading" and "1. Introduction" in b.raw_text for b in content.blocks)
        assert any(b.type == "heading" and "2. Numerical Solver" in b.raw_text for b in content.blocks)
        assert any(b.type == "equation" and "\\nabla" in b.raw_text for b in content.blocks)
        assert {b.page for b in content.blocks} == {1, 2}

        glossary_by_term = {item.term: item for item in content.glossary}
        assert "HTG" in glossary_by_term
        assert glossary_by_term["HTG"].full_name == "Heterogeneous Task Graph"
        assert glossary_by_term["HTG"].first_page == 1
        assert "PDE" in glossary_by_term
        assert glossary_by_term["PDE"].full_name == "Partial Differential Equation"
        assert "RK4" in glossary_by_term
        assert glossary_by_term["RK4"].first_page == 2
        # HTG appeared twice across pages 1 and 2; ensure deduplicated.
        assert sum(1 for item in content.glossary if item.term == "HTG") == 1


def test_upload_blank_page_pdf_emits_fallback_block(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("INKPANE_PDF_PARSER", "pypdf")

    pdf_bytes = _build_pdf_bytes(pages_lines=[[]])

    with TestClient(app) as client:
        upload_resp = client.post(
            "/api/papers/upload",
            files={"file": ("scanned_notes.pdf", pdf_bytes, "application/pdf")},
        )
        assert upload_resp.status_code == 200
        summary = PaperSummary.model_validate(upload_resp.json())
        assert summary.title == "scanned notes"
        assert summary.page_count == 1

        content_resp = client.get(f"/api/papers/{summary.id}/content")
        assert content_resp.status_code == 200
        content = PaperContentResponse.model_validate(content_resp.json())
        assert len(content.blocks) == 1
        assert content.blocks[0].block_id == "p1_b1"
        assert "No embedded text layer" in content.blocks[0].raw_text


def test_upload_rejects_non_pdf_and_invalid_header(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path / "data"))

    with TestClient(app) as client:
        bad_ext = client.post(
            "/api/papers/upload",
            files={"file": ("notes.txt", b"hello world", "text/plain")},
        )
        bad_header = client.post(
            "/api/papers/upload",
            files={"file": ("fake.pdf", b"not actually a pdf", "application/pdf")},
        )
        empty_file = client.post(
            "/api/papers/upload",
            files={"file": ("empty.pdf", b"", "application/pdf")},
        )

    assert bad_ext.status_code == 400
    assert bad_header.status_code == 400
    assert empty_file.status_code == 400
