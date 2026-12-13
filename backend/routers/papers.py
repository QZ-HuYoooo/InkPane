"""Paper listing and structured content API routes."""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, File, HTTPException, UploadFile

from backend.config import get_settings
from backend.db import (
    get_glossary,
    get_paper,
    get_translations,
    list_papers,
    upsert_glossary,
    upsert_paper,
)
from backend.schemas import (
    BlocksDocument,
    GlossaryItem,
    PaperContentResponse,
    PaperSummary,
)
from backend.services.glossary import extract_glossary
from backend.services.pdf_parser import parse_pdf

MAX_UPLOAD_BYTES = 50 * 1024 * 1024

router = APIRouter(prefix="/api/papers", tags=["papers"])


def _resolve_paper_dir(paper_id: str) -> Path:
    """Resolve the paper artifact directory safely inside papers_dir."""
    base_dir = get_settings().papers_dir.resolve()
    paper_dir = (base_dir / paper_id).resolve()
    if not paper_dir.is_relative_to(base_dir) or paper_dir == base_dir:
        raise HTTPException(status_code=404, detail="Paper not found")
    return paper_dir


@router.get("", response_model=list[PaperSummary])
def get_papers() -> list[PaperSummary]:
    """Return all registered papers."""
    return [PaperSummary.model_validate(row) for row in list_papers()]


@router.post("/upload", response_model=PaperSummary)
async def upload_paper(file: UploadFile = File(...)) -> PaperSummary:
    """Upload a PDF paper, parse its blocks and glossary, and persist artifacts."""
    raw_filename = Path(file.filename or "").name.strip()
    if not raw_filename or not raw_filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only .pdf files are supported")

    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="PDF exceeds 50 MB size limit")
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded PDF file is empty")
    if not content.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="Invalid PDF file header")

    paper_id = uuid4().hex[:12]
    paper_dir = get_settings().papers_dir / paper_id
    images_dir = paper_dir / "images"
    images_dir.mkdir(parents=True, exist_ok=True)
    pdf_path = paper_dir / "original.pdf"
    pdf_path.write_bytes(content)

    title_hint = Path(raw_filename).stem.replace("_", " ").replace("-", " ").strip() or "Untitled Paper"
    try:
        blocks_doc = parse_pdf(
            pdf_path=pdf_path,
            paper_dir=paper_dir,
            paper_id=paper_id,
            title_hint=title_hint,
        )
    except Exception as exc:
        shutil.rmtree(paper_dir, ignore_errors=True)
        raise HTTPException(status_code=400, detail=f"Failed to parse PDF: {exc}") from exc

    (paper_dir / "blocks.json").write_text(
        blocks_doc.model_dump_json(indent=2),
        encoding="utf-8",
    )

    glossary_items = extract_glossary(blocks_doc)
    serialized_glossary = [item.model_dump() for item in glossary_items]
    (paper_dir / "glossary.json").write_text(
        json.dumps(serialized_glossary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    upsert_glossary(paper_id=paper_id, glossary=serialized_glossary)

    upsert_paper(
        paper_id=paper_id,
        title=blocks_doc.title,
        filename=raw_filename,
        status="ready",
        page_count=blocks_doc.page_count,
    )

    stored = get_paper(paper_id)
    if stored is None:
        raise HTTPException(status_code=500, detail="Failed to load saved paper record")
    return PaperSummary.model_validate(stored)


@router.get("/{paper_id}/content", response_model=PaperContentResponse)
def get_paper_content(paper_id: str) -> PaperContentResponse:
    """Return canonical blocks, glossary entries, and cached translations for a paper."""
    if get_paper(paper_id) is None:
        raise HTTPException(status_code=404, detail="Paper not found")

    paper_dir = _resolve_paper_dir(paper_id)
    blocks_path = paper_dir / "blocks.json"
    if not blocks_path.is_file():
        raise HTTPException(status_code=404, detail="Paper blocks not found")

    blocks_doc = BlocksDocument.model_validate_json(
        blocks_path.read_text(encoding="utf-8")
    )

    raw_glossary = get_glossary(paper_id)
    if not raw_glossary:
        glossary_path = paper_dir / "glossary.json"
        if glossary_path.is_file():
            raw_glossary = json.loads(glossary_path.read_text(encoding="utf-8"))

    glossary = [GlossaryItem.model_validate(item) for item in raw_glossary]
    translations = get_translations(paper_id)

    return PaperContentResponse(
        paper_id=blocks_doc.paper_id,
        title=blocks_doc.title,
        page_count=blocks_doc.page_count,
        blocks=blocks_doc.blocks,
        glossary=glossary,
        translations=translations,
    )
