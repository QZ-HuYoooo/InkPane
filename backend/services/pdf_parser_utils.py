"""Shared base adapter and layout/text normalization helpers for PDF parsers."""

from __future__ import annotations

import re
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

from backend.schemas import BlocksDocument, BlockType

NUMBERED_HEADING_RE = re.compile(
    r"^(?:[IVXLCM]+\.|[A-Z]\.|\d+(?:\.\d+)*\.?)\s+[A-Za-z][A-Za-z0-9\s\-:,/()]{1,80}$"
)
DATE_LINE_RE = re.compile(
    r"^\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|"
    r"Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b",
    re.IGNORECASE,
)
RUNNING_HEADER_RE = re.compile(
    r"^(?:\d+\s+)?(?:IEEE|ACM|SPRINGER|ELSEVIER)\b.*\b(?:VOL\.|NO\.|TRANSACTIONS|JOURNAL|LETTERS)\b",
    re.IGNORECASE,
)
COMMON_SECTION_HEADINGS: frozenset[str] = frozenset(
    {
        "abstract",
        "introduction",
        "background",
        "related work",
        "method",
        "methods",
        "methodology",
        "experiments",
        "evaluation",
        "results",
        "discussion",
        "conclusion",
        "conclusions",
        "acknowledgments",
        "acknowledgements",
        "references",
        "appendix",
    }
)


class PdfParserAdapter(ABC):
    """Abstract adapter interface for PDF-to-BlocksDocument parsers."""

    name: str

    @abstractmethod
    def is_available(self) -> bool:
        """Return True if this parser's runtime binary/library is available."""

    @abstractmethod
    def parse(
        self,
        pdf_path: Path,
        paper_dir: Path,
        paper_id: str,
        title_hint: str,
    ) -> BlocksDocument:
        """Parse a PDF file into a canonical BlocksDocument."""


def clamp01(value: float) -> float:
    """Clamp a coordinate value into [0.0, 1.0]."""
    return max(0.0, min(1.0, round(float(value), 4)))


def normalize_bbox(
    raw_bbox: Any,
    fallback: tuple[float, float, float, float],
) -> tuple[float, float, float, float]:
    """Normalize a 4-number bbox into [0, 1], falling back if malformed."""
    if not isinstance(raw_bbox, (list, tuple)) or len(raw_bbox) != 4:
        return fallback
    try:
        vals = [float(v) for v in raw_bbox]
    except (TypeError, ValueError):
        return fallback
    max_val = max(abs(v) for v in vals)
    if max_val > 1.0:
        scale = 1000.0 if max_val <= 1000.0 else max_val
        vals = [v / scale for v in vals]
    x0, y0, x1, y1 = (clamp01(v) for v in vals)
    if x1 <= x0 or y1 <= y0:
        return fallback
    return (x0, y0, x1, y1)


def distribute_bboxes(lengths: list[int]) -> list[tuple[float, float, float, float]]:
    """Compute non-overlapping normalized vertical bboxes across [0.06, 0.94]."""
    if not lengths:
        return []
    weights = [max(1, min(length, 400)) for length in lengths]
    total = sum(weights)
    top, bottom = 0.06, 0.94
    span = bottom - top
    gap = min(0.015, span / max(1, len(weights) * 4))
    usable = max(0.1, span - gap * (len(weights) - 1))
    bboxes: list[tuple[float, float, float, float]] = []
    cursor = top
    for idx, weight in enumerate(weights):
        height = usable * (weight / total)
        y0 = clamp01(cursor)
        y1 = clamp01(min(bottom, cursor + max(height, 0.03)))
        if y1 <= y0:
            y1 = clamp01(min(1.0, y0 + 0.03))
        bboxes.append((0.08, y0, 0.92, y1))
        cursor = y1 + (gap if idx < len(weights) - 1 else 0.0)
    return bboxes


def is_heading_line(line: str) -> bool:
    """Heuristically detect numbered, uppercase, or standard academic section headings."""
    stripped = line.strip()
    if not stripped or len(stripped) > 95:
        return False
    if stripped.startswith("$$") or stripped.endswith("$$"):
        return False
    if DATE_LINE_RE.match(stripped) or RUNNING_HEADER_RE.match(stripped):
        return False
    if any(op in stripped for op in ("=", "+", "≤", "≥", "∈", "∑")):
        return False
    if stripped.lower().rstrip(":") in COMMON_SECTION_HEADINGS:
        return True
    if NUMBERED_HEADING_RE.match(stripped) and not stripped.endswith("."):
        return True
    letters = [ch for ch in stripped if ch.isalpha()]
    words = [w for w in stripped.split() if any(ch.isalpha() for ch in w)]
    return (
        len(letters) >= 5
        and len(words) >= 2
        and len(stripped) <= 65
        and stripped == stripped.upper()
        and not stripped.endswith(".")
    )


def classify_paragraph(text: str) -> BlockType:
    """Classify a single cleaned paragraph into heading, equation, or text."""
    stripped = text.strip()
    if stripped.startswith("$$") and stripped.endswith("$$") and len(stripped) > 4:
        return "equation"
    if "\n" not in stripped and is_heading_line(stripped):
        return "heading"
    return "text"


def split_page_paragraphs(raw_text: str) -> list[tuple[BlockType, str]]:
    """Split raw extracted page text into typed (block_type, content) segments."""
    normalized = raw_text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return []

    items: list[tuple[BlockType, str]] = []
    for chunk in re.split(r"\n\s*\n+", normalized):
        lines = [line.strip() for line in chunk.split("\n") if line.strip()]
        if not lines:
            continue
        buffer: list[str] = []

        def _flush() -> None:
            if not buffer:
                return
            joined = re.sub(r"\s+", " ", " ".join(buffer)).strip()
            if joined:
                items.append((classify_paragraph(joined), joined))
            buffer.clear()

        for line in lines:
            if line.startswith("$$") and line.endswith("$$") and len(line) > 4:
                _flush()
                items.append(("equation", line))
            elif is_heading_line(line):
                _flush()
                items.append(("heading", line))
            else:
                buffer.append(line)
        _flush()
    return items
