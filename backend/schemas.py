"""Pydantic v2 data contracts for InkPane papers, blocks, and glossaries."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

BlockType = Literal["heading", "text", "equation", "figure", "table"]


class Block(BaseModel):
    """A single structured content block extracted from a paper page."""

    block_id: str
    type: BlockType
    page: int = Field(ge=1)
    bbox: tuple[float, float, float, float]
    raw_text: str
    image_path: str | None = None

    @field_validator("bbox")
    @classmethod
    def validate_normalized_bbox(
        cls,
        value: tuple[float, float, float, float],
    ) -> tuple[float, float, float, float]:
        """Ensure bbox coordinates [x0, y0, x1, y1] are normalized within [0, 1]."""
        if any(coord < 0.0 or coord > 1.0 for coord in value):
            raise ValueError("bbox coordinates must be within [0, 1]")
        return value


class BlocksDocument(BaseModel):
    """Canonical blocks.json document shared across all workspace views."""

    paper_id: str
    title: str
    page_count: int = Field(ge=1)
    blocks: list[Block]


class GlossaryItem(BaseModel):
    """Acronym or technical term entry extracted from a paper."""

    term: str
    full_name: str
    definition: str
    first_page: int = Field(ge=1)
    first_block_id: str


class PaperSummary(BaseModel):
    """Paper metadata returned by paper listing endpoints."""

    id: str
    title: str
    filename: str
    status: str
    page_count: int = Field(ge=0)
    created_at: str


class PaperContentResponse(BaseModel):
    """Full paper payload combining blocks, glossary, and cached translations."""

    paper_id: str
    title: str
    page_count: int = Field(ge=1)
    blocks: list[Block]
    glossary: list[GlossaryItem] = Field(default_factory=list)
    translations: dict[str, str] = Field(default_factory=dict)


class TranslateBlockRequest(BaseModel):
    """Request body for on-demand formula-safe paragraph translation."""

    paper_id: str
    block_id: str


class TranslateBlockResponse(BaseModel):
    """Result payload for block-level translation."""

    paper_id: str
    block_id: str
    translated_text: str
    cached: bool
    skipped: bool = False
    source: Literal["cache", "llm", "skipped"]


class WordLookupResponse(BaseModel):
    """Result payload for single-word ECDICT or contextual LLM lookup."""

    query: str
    is_single_word: bool
    phonetic: str = ""
    pos: str = ""
    meaning: str
    source: Literal["ecdict", "llm", "fallback"]
    note: str | None = None
