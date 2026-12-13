"""Paper listing and structured content API routes."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi import APIRouter, HTTPException

from backend.config import get_settings
from backend.db import get_glossary, get_paper, get_translations, list_papers
from backend.schemas import (
    BlocksDocument,
    GlossaryItem,
    PaperContentResponse,
    PaperSummary,
)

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
