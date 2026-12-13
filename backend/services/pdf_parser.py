"""PDF parsing service with pluggable MinerU, Marker, and built-in pypdf adapters."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from pypdf import PdfReader

from backend.schemas import Block, BlocksDocument, BlockType
from backend.services.pdf_layout_parser import PyMuPdfLayoutParserAdapter
from backend.services.pdf_parser_utils import (
    PdfParserAdapter,
    distribute_bboxes,
    normalize_bbox,
    split_page_paragraphs,
)

MD_IMAGE_RE = re.compile(r"^!\[(.*?)\]\((.+?)\)$")


class MinerUParserAdapter(PdfParserAdapter):
    """Adapter for MinerU (`mineru` / `magic-pdf`) CLI parser."""

    name = "mineru"

    def _binary(self) -> str | None:
        return shutil.which("mineru") or shutil.which("magic-pdf")

    def is_available(self) -> bool:
        return self._binary() is not None

    def parse(
        self, pdf_path: Path, paper_dir: Path, paper_id: str, title_hint: str
    ) -> BlocksDocument:
        binary = self._binary()
        if not binary:
            raise RuntimeError("MinerU CLI (`mineru` or `magic-pdf`) is not installed")

        images_dir = paper_dir / "images"
        images_dir.mkdir(parents=True, exist_ok=True)

        with tempfile.TemporaryDirectory(prefix="inkpane_mineru_") as tmp_dir:
            out_dir = Path(tmp_dir)
            subprocess.run(
                [binary, "-p", str(pdf_path), "-o", str(out_dir)],
                check=True,
                capture_output=True,
                text=True,
            )
            content_files = sorted(out_dir.rglob("*_content_list.json"))
            if not content_files:
                raise RuntimeError("MinerU finished without producing *_content_list.json")

            content_file = content_files[0]
            raw_items = json.loads(content_file.read_text(encoding="utf-8"))
            blocks: list[Block] = []
            page_counters: dict[int, int] = {}
            max_page = 1

            for item in raw_items:
                page = max(1, int(item.get("page_idx", 0)) + 1)
                max_page = max(max_page, page)
                page_counters[page] = page_counters.get(page, 0) + 1
                idx = page_counters[page]

                raw_type = str(item.get("type", "text")).lower()
                text = str(item.get("text") or item.get("latex") or "").strip()
                image_path: str | None = None

                if raw_type == "image":
                    block_type: BlockType = "figure"
                    caption = item.get("img_caption") or []
                    text = " ".join(caption).strip() if isinstance(caption, list) else str(caption).strip()
                    rel_img = item.get("img_path")
                    if rel_img:
                        src = (content_file.parent / rel_img).resolve()
                        if src.is_file():
                            dst = images_dir / src.name
                            shutil.copy2(src, dst)
                            image_path = f"/static/papers/{paper_id}/images/{dst.name}"
                elif raw_type == "table":
                    block_type = "table"
                    text = str(item.get("table_body") or text).strip()
                elif raw_type == "equation":
                    block_type = "equation"
                    if text and not text.startswith("$$"):
                        text = f"$${text}$$"
                elif item.get("text_level") is not None:
                    block_type = "heading"
                else:
                    block_type = "text"

                if not text and image_path is None:
                    continue

                blocks.append(
                    Block(
                        block_id=f"p{page}_b{idx}",
                        type=block_type,
                        page=page,
                        bbox=normalize_bbox(item.get("bbox"), (0.08, 0.1, 0.92, 0.2)),
                        raw_text=text,
                        image_path=image_path,
                    )
                )

        if not blocks:
            return PyPdfParserAdapter().parse(pdf_path, paper_dir, paper_id, title_hint)
        return BlocksDocument(paper_id=paper_id, title=title_hint, page_count=max_page, blocks=blocks)


class MarkerParserAdapter(PdfParserAdapter):
    """Adapter for Marker (`marker_single`) CLI parser."""

    name = "marker"

    def is_available(self) -> bool:
        return shutil.which("marker_single") is not None

    def parse(
        self, pdf_path: Path, paper_dir: Path, paper_id: str, title_hint: str
    ) -> BlocksDocument:
        binary = shutil.which("marker_single")
        if not binary:
            raise RuntimeError("Marker CLI (`marker_single`) is not installed")

        images_dir = paper_dir / "images"
        images_dir.mkdir(parents=True, exist_ok=True)
        page_count = max(1, len(PdfReader(str(pdf_path)).pages))

        with tempfile.TemporaryDirectory(prefix="inkpane_marker_") as tmp_dir:
            out_dir = Path(tmp_dir)
            subprocess.run(
                [binary, str(pdf_path), "--output_dir", str(out_dir)],
                check=True,
                capture_output=True,
                text=True,
            )
            md_files = sorted(out_dir.rglob("*.md"))
            if not md_files:
                raise RuntimeError("Marker finished without producing a Markdown file")

            md_file = md_files[0]
            chunks = [c.strip() for c in re.split(r"\n\s*\n+", md_file.read_text(encoding="utf-8")) if c.strip()]
            bboxes = distribute_bboxes([len(c) for c in chunks])
            blocks: list[Block] = []

            for idx, (chunk, bbox) in enumerate(zip(chunks, bboxes, strict=False), start=1):
                img_match = MD_IMAGE_RE.match(chunk)
                if img_match:
                    caption, rel_img = img_match.group(1).strip(), img_match.group(2).strip()
                    src = (md_file.parent / rel_img).resolve()
                    image_path: str | None = None
                    if src.is_file():
                        dst = images_dir / src.name
                        shutil.copy2(src, dst)
                        image_path = f"/static/papers/{paper_id}/images/{dst.name}"
                    blocks.append(
                        Block(
                            block_id=f"p1_b{idx}",
                            type="figure",
                            page=1,
                            bbox=bbox,
                            raw_text=caption or "Figure",
                            image_path=image_path,
                        )
                    )
                    continue

                if chunk.startswith("#"):
                    block_type, text = "heading", chunk.lstrip("#").strip()
                elif chunk.startswith("$$") and chunk.endswith("$$"):
                    block_type, text = "equation", chunk
                elif chunk.startswith("|") and "\n|" in chunk:
                    block_type, text = "table", chunk
                else:
                    block_type, text = "text", chunk

                blocks.append(
                    Block(
                        block_id=f"p1_b{idx}",
                        type=block_type,
                        page=1,
                        bbox=bbox,
                        raw_text=text,
                        image_path=None,
                    )
                )

        if not blocks:
            return PyPdfParserAdapter().parse(pdf_path, paper_dir, paper_id, title_hint)
        return BlocksDocument(paper_id=paper_id, title=title_hint, page_count=page_count, blocks=blocks)


class PyPdfParserAdapter(PdfParserAdapter):
    """Built-in real PDF parser powered by pypdf.PdfReader."""

    name = "pypdf"

    def is_available(self) -> bool:
        return True

    def parse(
        self, pdf_path: Path, paper_dir: Path, paper_id: str, title_hint: str
    ) -> BlocksDocument:
        reader = PdfReader(str(pdf_path))
        page_count = max(1, len(reader.pages))

        meta_title = ""
        if reader.metadata and reader.metadata.get("/Title"):
            meta_title = str(reader.metadata.get("/Title")).strip()
        title = meta_title if meta_title and meta_title.lower() != "untitled" else title_hint

        blocks: list[Block] = []
        for page_num, page in enumerate(reader.pages, start=1):
            segments = split_page_paragraphs(page.extract_text() or "")
            if not segments:
                blocks.append(
                    Block(
                        block_id=f"p{page_num}_b1",
                        type="text",
                        page=page_num,
                        bbox=(0.08, 0.1, 0.92, 0.22),
                        raw_text=f"No embedded text layer was found on page {page_num}.",
                        image_path=None,
                    )
                )
                continue

            bboxes = distribute_bboxes([len(text) for _, text in segments])
            for idx, ((block_type, text), bbox) in enumerate(zip(segments, bboxes, strict=True), start=1):
                blocks.append(
                    Block(
                        block_id=f"p{page_num}_b{idx}",
                        type=block_type,
                        page=page_num,
                        bbox=bbox,
                        raw_text=text,
                        image_path=None,
                    )
                )

        return BlocksDocument(paper_id=paper_id, title=title, page_count=page_count, blocks=blocks)


def get_pdf_parser(preferred: str | None = None) -> PdfParserAdapter:
    """Select an available PDF parser adapter via argument or INKPANE_PDF_PARSER."""
    choice = (preferred or os.getenv("INKPANE_PDF_PARSER") or "auto").strip().lower()
    adapters: dict[str, PdfParserAdapter] = {
        "mineru": MinerUParserAdapter(),
        "marker": MarkerParserAdapter(),
        "pymupdf": PyMuPdfLayoutParserAdapter(),
        "pypdf": PyPdfParserAdapter(),
    }

    if choice == "auto":
        for key in ("mineru", "marker", "pymupdf", "pypdf"):
            if adapters[key].is_available():
                return adapters[key]
        return adapters["pypdf"]

    if choice not in adapters:
        raise ValueError(f"Unsupported PDF parser: {choice!r}")

    adapter = adapters[choice]
    if not adapter.is_available():
        raise RuntimeError(f"Requested PDF parser {choice!r} is not available on PATH")
    return adapter


def parse_pdf(
    pdf_path: Path,
    paper_dir: Path,
    paper_id: str,
    title_hint: str,
    preferred: str | None = None,
) -> BlocksDocument:
    """Parse a PDF using the configured parser adapter."""
    adapter = get_pdf_parser(preferred=preferred)
    return adapter.parse(
        pdf_path=pdf_path,
        paper_dir=paper_dir,
        paper_id=paper_id,
        title_hint=title_hint,
    )
