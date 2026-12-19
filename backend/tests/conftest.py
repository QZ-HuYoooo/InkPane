"""Shared pytest helpers for creating temporary test paper fixtures."""

from __future__ import annotations

import io
import json
from pathlib import Path

from pypdf import PdfWriter

from backend.db import init_db, upsert_glossary, upsert_paper, upsert_translation
from backend.schemas import Block, BlocksDocument, GlossaryItem

SAMPLE_PAPER_ID = "test-paper-1"


def _minimal_pdf_bytes(page_count: int = 3) -> bytes:
    writer = PdfWriter()
    for _ in range(page_count):
        writer.add_blank_page(width=612, height=792)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def seed_sample_paper(data_dir: Path) -> str:
    """Create a self-contained test paper fixture inside a temporary data directory."""
    db_path = init_db(data_dir)
    paper_dir = data_dir / "papers" / SAMPLE_PAPER_ID
    images_dir = paper_dir / "images"
    images_dir.mkdir(parents=True, exist_ok=True)

    fig_rel = f"/static/papers/{SAMPLE_PAPER_ID}/images/fig1.svg"
    blocks_doc = BlocksDocument(
        paper_id=SAMPLE_PAPER_ID,
        title="Test Spectral Operator Paper",
        page_count=3,
        blocks=[
            Block(
                block_id="p1_b1",
                type="heading",
                page=1,
                bbox=(0.08, 0.07, 0.92, 0.14),
                raw_text="1. Introduction",
            ),
            Block(
                block_id="p1_b2",
                type="text",
                page=1,
                bbox=(0.08, 0.16, 0.92, 0.34),
                raw_text="We study operators over $\\Omega \\subset \\mathbb{R}^2$.",
            ),
            Block(
                block_id="p1_b3",
                type="text",
                page=1,
                bbox=(0.08, 0.36, 0.92, 0.52),
                raw_text=(
                    "Unlike a Fourier Neural Operator (FNO) across $k \\le k_{\\max}$, "
                    "we weight $\\hat{u}_k$ with $\\lambda_k > 0$."
                ),
            ),
            Block(
                block_id="p1_b4",
                type="equation",
                page=1,
                bbox=(0.12, 0.55, 0.88, 0.65),
                raw_text="$$\\hat{u}_{t+1} = e^{-\\lambda_k \\Delta t}\\hat{u}_k$$",
            ),
            Block(
                block_id="p2_b4",
                type="figure",
                page=2,
                bbox=(0.10, 0.48, 0.90, 0.82),
                raw_text="Fig. 1. Test figure.",
                image_path=fig_rel,
            ),
            Block(
                block_id="p3_b3",
                type="table",
                page=3,
                bbox=(0.08, 0.34, 0.92, 0.58),
                raw_text="| Method | Error |\n| --- | ---: |\n| FNO | 0.08 |",
            ),
        ],
    )
    glossary = [
        GlossaryItem(
            term="FNO",
            full_name="Fourier Neural Operator",
            definition="Operator parameterized in Fourier space.",
            first_page=1,
            first_block_id="p1_b3",
        ).model_dump()
    ]

    (paper_dir / "blocks.json").write_text(blocks_doc.model_dump_json(indent=2), encoding="utf-8")
    (paper_dir / "glossary.json").write_text(json.dumps(glossary, indent=2), encoding="utf-8")
    (images_dir / "fig1.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"></svg>',
        encoding="utf-8",
    )
    (paper_dir / "original.pdf").write_bytes(_minimal_pdf_bytes(3))

    upsert_paper(
        paper_id=SAMPLE_PAPER_ID,
        title=blocks_doc.title,
        filename="test_paper.pdf",
        status="ready",
        page_count=3,
        db_path=db_path,
    )
    upsert_glossary(SAMPLE_PAPER_ID, glossary, db_path=db_path)
    upsert_translation(
        SAMPLE_PAPER_ID,
        "p1_b2",
        "我们研究域 $\\Omega \\subset \\mathbb{R}^2$ 上的算子。",
        db_path=db_path,
    )
    return SAMPLE_PAPER_ID
