"""Whiteboard persistence API routes for per-paper Excalidraw scenes."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from backend.db import get_board, get_paper, upsert_board
from backend.schemas import BoardResponse, BoardUpdateRequest

router = APIRouter(prefix="/api/board", tags=["board"])


@router.get("/{paper_id}", response_model=BoardResponse)
def read_board(paper_id: str) -> BoardResponse:
    """Return the persisted Excalidraw scene for a paper, or an empty board."""
    if get_paper(paper_id) is None:
        raise HTTPException(status_code=404, detail="Paper not found")

    stored = get_board(paper_id)
    if stored is None:
        return BoardResponse(paper_id=paper_id)

    return BoardResponse(
        paper_id=paper_id,
        elements=stored["elements"],
        app_state=stored["app_state"],
        files=stored["files"],
        updated_at=stored["updated_at"],
    )


@router.put("/{paper_id}", response_model=BoardResponse)
def save_board(paper_id: str, payload: BoardUpdateRequest) -> BoardResponse:
    """Persist the Excalidraw scene JSON for a paper."""
    if get_paper(paper_id) is None:
        raise HTTPException(status_code=404, detail="Paper not found")

    updated_at = upsert_board(
        paper_id=paper_id,
        elements=payload.elements,
        app_state=payload.app_state,
        files=payload.files,
    )
    return BoardResponse(
        paper_id=paper_id,
        elements=payload.elements,
        app_state=payload.app_state,
        files=payload.files,
        updated_at=updated_at,
    )
