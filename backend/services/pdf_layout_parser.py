"""Layout-aware academic PDF parser powered by PyMuPDF + pymupdf.layout."""

from __future__ import annotations

import importlib.util
import re
from pathlib import Path
from statistics import median
from typing import Any, NamedTuple

from backend.schemas import Block, BlocksDocument, BlockType
from backend.services.pdf_math import clean_ligatures, reconstruct_block_text, reconstruct_formula_block
from backend.services.pdf_parser_utils import PdfParserAdapter, clamp01

NOISE_BANNER_RE = re.compile(
    r"(?:production\s+and\s+hosting\s+by\s+elsevier|authorized\s+licensed\s+use\s+limited\s+to"
    r"|digital\s+object\s+identifier|©\s*20\d{2}.*ieee|contents\s+lists\s+available\s+at\s+sciencedirect)", re.I,
)
JOURNAL_BANNER_RE = re.compile(r"^(?:journal\s+of|proceedings\s+of|ieee\s+transactions|available\s+online\s+at)", re.I)
PROMOTED_HEADING_RE = re.compile(r"^(?:[IVXLCM]+\.|[A-Z]\.|\d+(?:\.\d+)*\.?)\s+[A-Za-z]")
EXACT_HEADINGS = frozenset({"abstract", "introduction", "references", "conclusion", "conclusions"})
NON_HEADING_RE = re.compile(r"^(?:fig(?:ure)?\.?|table|eq(?:uation)?\.?|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))", re.I)
AUTHOR_AFFIL_RE = re.compile(r"(?:[a-z],\s|[a-z]\*|@|\buniversity\b|\bdepartment\b|\binstitute\b)", re.I)
SPACED_WORD_RE = re.compile(r"^(?:[A-Za-z]\s+){3,}[A-Za-z]$")


class _Box(NamedTuple):
    x0: float; y0: float; x1: float; y1: float; boxclass: str; max_fontsize: float = 0.0


def sort_boxes_reading_order(boxes: list[_Box], page_width: float) -> list[_Box]:
    """Order layout boxes in single- or two-column academic reading order."""
    if len(boxes) <= 1 or page_width <= 0:
        return sorted(boxes, key=lambda b: (b.y0, b.x0))
    mid = page_width / 2.0
    left_n = sum(1 for b in boxes if b.x1 <= mid + page_width * 0.04)
    right_n = sum(1 for b in boxes if b.x0 >= mid - page_width * 0.04)
    if left_n < 2 or right_n < 2:
        return sorted(boxes, key=lambda b: (b.y0, b.x0))

    ordered, band_l, band_r = [], [], []

    def _flush() -> None:
        ordered.extend(sorted(band_l, key=lambda b: (b.y0, b.x0)))
        ordered.extend(sorted(band_r, key=lambda b: (b.y0, b.x0)))
        band_l.clear()
        band_r.clear()

    for box in sorted(boxes, key=lambda b: (b.y0, b.x0)):
        if box.x0 < mid - page_width * 0.08 and box.x1 > mid + page_width * 0.08:
            _flush()
            ordered.append(box)
        elif (box.x0 + box.x1) / 2.0 < mid:
            band_l.append(box)
        else:
            band_r.append(box)
    _flush()
    return ordered


def _collapse_spaced_caps(text: str) -> str:
    stripped = text.strip()
    compact = re.sub(r"\s+", "", stripped).lower()
    if compact == "articleinfo" and " " in stripped:
        return "Article Info"
    parts = re.split(r"\s{2,}", stripped)
    if parts and all(SPACED_WORD_RE.match(p) for p in parts):
        return " ".join(re.sub(r"\s+", "", p).title() for p in parts)
    return compact.title() if SPACED_WORD_RE.match(stripped) else stripped


def _should_promote_heading(text: str) -> bool:
    s = text.strip()
    if not s or "\n" in s or len(s) > 80 or s.endswith(".") or "$$" in s or "=" in s or NON_HEADING_RE.match(s):
        return False
    return s.lower().rstrip(":") in EXACT_HEADINGS or bool(PROMOTED_HEADING_RE.match(s))


def _estimate_body_size(doc: Any) -> float:
    sizes = [
        round(float(sp.get("size", 0.0)), 1)
        for pg in list(doc)[:5]
        for blk in pg.get_text("dict").get("blocks", [])
        for ln in blk.get("lines", [])
        for sp in ln.get("spans", [])
        if 5.0 < float(sp.get("size", 0.0)) < 20.0 and sp.get("text", "").strip()
    ]
    return float(median(sizes)) if sizes else 10.0


def _fallback_boxes(page: Any) -> list[_Box]:
    boxes: list[_Box] = []
    for blk in page.get_text("dict").get("blocks", []):
        bbox = blk.get("bbox")
        if not bbox or len(bbox) != 4:
            continue
        x0, y0, x1, y1 = (float(v) for v in bbox)
        if x1 <= x0 or y1 <= y0:
            continue
        cls = "picture" if blk.get("type", 0) == 1 else "text"
        sz = 0.0 if cls == "picture" else max((float(s.get("size", 0.0)) for ln in blk.get("lines", []) for s in ln.get("spans", [])), default=0.0)
        boxes.append(_Box(x0, y0, x1, y1, cls, sz))
    return boxes


def _table_to_gfm(rows: list[list[str | None]]) -> str | None:
    cleaned = [[clean_ligatures((c or "").replace("\n", " ").strip()) for c in r] for r in rows]
    cleaned = [r for r in cleaned if any(r)]
    if len(cleaned) < 2 or max(len(r) for r in cleaned) < 2:
        return None
    cols = max(len(r) for r in cleaned)
    if sum(1 for r in cleaned for c in r if c) < cols + 1:
        return None
    norm = [r + [""] * (cols - len(r)) for r in cleaned]
    fmt = lambda row: "| " + " | ".join(c.replace("|", "\\|") for c in row) + " |"
    return "\n".join([fmt(norm[0]), "| " + " | ".join("---" for _ in range(cols)) + " |", *(fmt(r) for r in norm[1:])])


def _pair_captions(boxes: list[_Box]) -> dict[int, int]:
    cap_idxs = [i for i, b in enumerate(boxes) if b.boxclass == "caption"]
    used, pairs = set(), {}
    for idx, box in enumerate(boxes):
        if box.boxclass not in {"picture", "table"}:
            continue
        best_c, best_d = None, 45.0
        for ci in cap_idxs:
            if ci in used:
                continue
            cap = boxes[ci]
            if min(box.x1, cap.x1) <= max(box.x0, cap.x0) - 10.0:
                continue
            dist = max(0.0, cap.y0 - box.y1, box.y0 - cap.y1)
            if dist <= best_d:
                best_d, best_c = dist, ci
        if best_c is not None:
            used.add(best_c)
            pairs[idx] = best_c
    return pairs


def _save_crop(pymupdf: Any, page: Any, clip: Any, images_dir: Path, paper_id: str, fname: str, scale: float) -> str:
    page.get_pixmap(clip=clip, matrix=pymupdf.Matrix(scale, scale)).save(str(images_dir / fname))
    return f"/static/papers/{paper_id}/images/{fname}"


def _norm_bbox(box: _Box, w: float, h: float) -> tuple[float, float, float, float]:
    x0, y0, x1, y1 = clamp01(box.x0 / w), clamp01(box.y0 / h), clamp01(box.x1 / w), clamp01(box.y1 / h)
    return (x0, y0, max(x1, min(1.0, x0 + 0.01)), max(y1, min(1.0, y0 + 0.01)))


class PyMuPdfLayoutParserAdapter(PdfParserAdapter):
    """Layout-aware academic PDF parser using PyMuPDF and pymupdf.layout."""

    name = "pymupdf"

    def is_available(self) -> bool:
        return importlib.util.find_spec("pymupdf") is not None

    def parse(self, pdf_path: Path, paper_dir: Path, paper_id: str, title_hint: str) -> BlocksDocument:
        import pymupdf

        images_dir = paper_dir / "images"
        images_dir.mkdir(parents=True, exist_ok=True)
        doc = pymupdf.open(str(pdf_path))
        try:
            page_count = max(1, len(doc))
            body_size = _estimate_body_size(doc)
            layout_pages = self._extract_layout_pages(doc)
            detected_title: str | None = None
            blocks: list[Block] = []

            for page_idx, page in enumerate(doc):
                page_num = page_idx + 1
                w, h = float(page.rect.width or 1.0), float(page.rect.height or 1.0)
                raw = layout_pages[page_idx] if layout_pages and page_idx < len(layout_pages) else _fallback_boxes(page)
                page_blocks, page_title = self._convert_page(
                    pymupdf, page, page_num, w, h, raw, body_size, images_dir, paper_id
                )
                if page_num == 1 and page_title and not detected_title:
                    detected_title = page_title
                if not page_blocks:
                    page_blocks = [Block(block_id=f"p{page_num}_b1", type="text", page=page_num, bbox=(0.08, 0.1, 0.92, 0.22), raw_text=f"No embedded text layer was found on page {page_num}.", image_path=None)]
                blocks.extend(page_blocks)
        finally:
            doc.close()
        return BlocksDocument(paper_id=paper_id, title=detected_title or title_hint, page_count=page_count, blocks=blocks)

    def _extract_layout_pages(self, doc: Any) -> list[list[_Box]] | None:
        try:
            import pymupdf.layout  # noqa: F401
            from pymupdf4llm.helpers.document_layout import parse_document

            parsed = parse_document(doc, use_ocr=False)
            return [
                [_Box(float(b.x0), float(b.y0), float(b.x1), float(b.y1), str(b.boxclass), float(b.max_fontsize or 0.0)) for b in pg.boxes]
                for pg in parsed.pages
            ]
        except Exception:
            return None

    def _convert_page(
        self, pymupdf: Any, page: Any, page_num: int, w: float, h: float,
        raw_boxes: list[_Box], body_size: float, images_dir: Path, paper_id: str,
    ) -> tuple[list[Block], str | None]:
        title_y0 = min((b.y0 for b in raw_boxes if b.boxclass == "title"), default=h)
        ordered = sort_boxes_reading_order([b for b in raw_boxes if not self._is_noise_box(b, page_num, h)], w)
        caption_map = _pair_captions(ordered)
        consumed = set(caption_map.values())
        blocks, detected_title, best_hdr_title, idx = [], None, (0.0, ""), 0
        clip = lambda b, pad=1.0: pymupdf.Rect(max(0.0, b.x0 - pad), max(0.0, b.y0 - pad), min(w, b.x1 + pad), min(h, b.y1 + pad))

        for i, box in enumerate(ordered):
            if i in consumed:
                continue
            cls, image_path = box.boxclass, None
            block_type: BlockType
            if cls == "picture":
                idx += 1
                cap = self._extract_text(page, clip(ordered[caption_map[i]]), body_size) if i in caption_map else ""
                block_type, text = "figure", cap or "Figure"
                image_path = _save_crop(pymupdf, page, clip(box), images_dir, paper_id, f"fig_p{page_num}_b{idx}.png", 2.0)
            elif cls == "table":
                idx += 1
                rect = clip(box, 2.0)
                cap = self._extract_text(page, clip(ordered[caption_map[i]]), body_size) if i in caption_map else ""
                gfm = self._extract_table_gfm(page, rect)
                block_type, text = "table", gfm or cap or "Table"
                if not gfm:
                    image_path = _save_crop(pymupdf, page, rect, images_dir, paper_id, f"tbl_p{page_num}_b{idx}.png", 2.0)
            elif cls == "formula":
                idx += 1
                rect = clip(box, 2.0)
                latex, needs_img = reconstruct_formula_block(page.get_text("dict", clip=rect), body_size)
                if needs_img or len(latex.strip().strip("$").strip()) < 2:
                    image_path = _save_crop(pymupdf, page, rect, images_dir, paper_id, f"eq_p{page_num}_b{idx}.png", 2.5)
                raw_eq = latex.strip()
                block_type, text = "equation", (f"$${raw_eq}$$" if raw_eq and not raw_eq.startswith("$$") else raw_eq)
            else:
                text = self._extract_text(page, clip(box), body_size)
                if not text or self._is_noise_text(text, box, page_num, h, title_y0):
                    continue
                idx += 1
                if cls == "title":
                    block_type = "heading"
                    if page_num == 1 and not detected_title and len(text) > 10:
                        detected_title = text
                elif cls == "section-header":
                    text = _collapse_spaced_caps(text)
                    is_author = page_num == 1 and ((text.count(",") >= 2 and bool(AUTHOR_AFFIL_RE.search(text))) or "@" in text)
                    block_type = "text" if is_author else "heading"
                    if page_num == 1 and not is_author and len(text) > 15 and box.y0 < h * 0.35 and box.max_fontsize > best_hdr_title[0]:
                        best_hdr_title = (box.max_fontsize, text)
                else:
                    block_type = "heading" if cls != "caption" and _should_promote_heading(text) else "text"

            blocks.append(Block(block_id=f"p{page_num}_b{idx}", type=block_type, page=page_num, bbox=_norm_bbox(box, w, h), raw_text=text, image_path=image_path))
        return blocks, (detected_title or best_hdr_title[1] or None)

    def _is_noise_box(self, box: _Box, page_num: int, h: float) -> bool:
        if box.boxclass in {"page-header", "page-footer"}:
            return True
        if box.boxclass == "picture":
            bw, bh = box.x1 - box.x0, box.y1 - box.y0
            if bw < 55.0 or bh < 35.0 or (page_num == 1 and box.y1 < h * 0.25 and bw < 90.0):
                return True
        if page_num > 1 and box.boxclass in {"section-header", "text", "footnote"}:
            return (box.y1 < h * 0.07 or box.y0 > h * 0.94) and (box.y1 - box.y0) < h * 0.06
        return False

    def _is_noise_text(self, text: str, box: _Box, page_num: int, h: float, title_y0: float) -> bool:
        if NOISE_BANNER_RE.search(text):
            return True
        if page_num == 1 and box.y1 <= title_y0 + 2.0 and box.y1 < h * 0.22:
            max_sz = 15.0 if box.y1 < h * 0.16 else 11.0
            return (box.max_fontsize == 0.0 or box.max_fontsize < max_sz) and bool(JOURNAL_BANNER_RE.match(text))
        return False

    def _extract_text(self, page: Any, clip: Any, body_size: float) -> str:
        return clean_ligatures(reconstruct_block_text(page.get_text("dict", clip=clip), body_size)).strip()

    def _extract_table_gfm(self, page: Any, clip: Any) -> str | None:
        try:
            for tbl in getattr(page.find_tables(clip=clip), "tables", []):
                gfm = _table_to_gfm(tbl.extract())
                if gfm:
                    return gfm
        except Exception:
            return None
        return None
