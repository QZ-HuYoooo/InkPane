"""Unit tests for PyMuPdfLayoutParserAdapter and reading-order/layout heuristics."""

from __future__ import annotations

from pathlib import Path

import pytest

from backend.services.pdf_layout_parser import (
    PyMuPdfLayoutParserAdapter,
    _Box,
    _collapse_spaced_caps,
    _should_promote_heading,
    sort_boxes_reading_order,
)
from backend.services.pdf_parser import get_pdf_parser, parse_pdf
from backend.tests.test_upload_and_parser import _build_pdf_bytes


def test_get_pdf_parser_auto_prefers_pymupdf_over_pypdf(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("INKPANE_PDF_PARSER", raising=False)
    adapter = get_pdf_parser("pymupdf")
    assert isinstance(adapter, PyMuPdfLayoutParserAdapter)
    assert adapter.name == "pymupdf"
    assert adapter.is_available() is True


def test_sort_boxes_reading_order_two_column_with_spanning_header_and_figure() -> None:
    # Page width 600, mid = 300
    boxes = [
        _Box(310, 120, 560, 200, "text"),      # right col top
        _Box(40, 120, 290, 200, "text"),       # left col top
        _Box(60, 40, 540, 90, "title"),        # full-width title
        _Box(310, 220, 560, 300, "text"),      # right col middle
        _Box(40, 220, 290, 300, "text"),       # left col middle
        _Box(50, 340, 550, 480, "picture"),    # full-width figure
        _Box(310, 510, 560, 600, "text"),      # right col bottom
        _Box(40, 510, 290, 600, "text"),       # left col bottom
    ]
    ordered = sort_boxes_reading_order(boxes, page_width=600.0)
    coords = [(int(b.x0), int(b.y0)) for b in ordered]
    assert coords == [
        (60, 40),
        (40, 120),
        (40, 220),
        (310, 120),
        (310, 220),
        (50, 340),
        (40, 510),
        (310, 510),
    ]


def test_collapse_spaced_caps_and_heading_promotion_rules() -> None:
    assert _collapse_spaced_caps("a b s t r a c t") == "Abstract"
    assert _collapse_spaced_caps("a r t i c l e i n f o") == "Article Info"
    assert _collapse_spaced_caps("1. Introduction") == "1. Introduction"

    assert _should_promote_heading("I. INTRODUCTION") is True
    assert _should_promote_heading("A. Task Allocation") is True
    assert _should_promote_heading("2.1. Problem Formulation") is True
    assert _should_promote_heading("Abstract") is True

    # Negative cases: dates, figure captions, equations, full sentences
    assert _should_promote_heading("30 December 2024.") is False
    assert _should_promote_heading("Fig. 1. Architecture overview") is False
    assert _should_promote_heading("1 + x = y") is False
    assert _should_promote_heading("This is a regular sentence ending in a period.") is False


def test_pymupdf_adapter_parses_synthetic_pdf_end_to_end(tmp_path: Path) -> None:
    pdf_bytes = _build_pdf_bytes(
        pages_lines=[
            [
                "1. Introduction",
                "We study Decentralized Multi-UAV (DMU) coordination.",
            ],
            [
                "2. Method",
                "Each agent updates its policy at step t.",
            ],
        ],
        title="Synthetic Test Paper",
    )
    pdf_path = tmp_path / "sample.pdf"
    pdf_path.write_bytes(pdf_bytes)
    paper_dir = tmp_path / "paper_out"

    doc = parse_pdf(pdf_path, paper_dir, "syn-1", "Fallback Title", preferred="pymupdf")
    assert doc.page_count == 2
    assert any(b.type == "heading" and "1. Introduction" in b.raw_text for b in doc.blocks)
    assert any(b.type == "heading" and "2. Method" in b.raw_text for b in doc.blocks)
    assert {b.page for b in doc.blocks} == {1, 2}
