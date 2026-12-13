"""Pydantic v2 data contracts for InkPane papers, blocks, and glossaries."""

from __future__ import annotations

from typing import Any, Literal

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
    """Result payload for single-word local dictionary or contextual LLM lookup."""

    query: str
    is_single_word: bool
    phonetic: str = ""
    pos: str = ""
    meaning: str
    source: Literal["ecdict", "builtin", "cache", "llm", "fallback"]
    note: str | None = None


class BoardUpdateRequest(BaseModel):
    """Request payload for saving Excalidraw whiteboard state."""

    elements: list[dict[str, Any]] = Field(default_factory=list)
    app_state: dict[str, Any] = Field(default_factory=dict)
    files: dict[str, Any] = Field(default_factory=dict)


class BoardResponse(BaseModel):
    """Persisted Excalidraw whiteboard state for a paper."""

    paper_id: str
    elements: list[dict[str, Any]] = Field(default_factory=list)
    app_state: dict[str, Any] = Field(default_factory=dict)
    files: dict[str, Any] = Field(default_factory=dict)
    updated_at: str | None = None


class LlmSettingsResponse(BaseModel):
    """Sanitized runtime LLM translation configuration returned to the client."""

    configured: bool
    has_api_key: bool
    api_key_masked: str
    base_url: str
    model: str
    source: Literal["database", "env", "none"]
    updated_at: str | None = None


class LlmSettingsUpdateRequest(BaseModel):
    """Partial update payload for persisting runtime LLM settings in SQLite."""

    api_key: str | None = None
    base_url: str | None = None
    model: str | None = None
    clear_api_key: bool = False


class LlmTestRequest(BaseModel):
    """Optional override fields for testing an OpenAI-compatible LLM endpoint."""

    api_key: str | None = None
    base_url: str | None = None
    model: str | None = None


class LlmTestResponse(BaseModel):
    """Connectivity test result for an OpenAI-compatible LLM configuration."""

    ok: bool
    message: str
    latency_ms: int = 0
    model: str = ""
