"""Block-level formula-safe translation and word/phrase lookup API routes."""

from __future__ import annotations

import json
import re

from fastapi import APIRouter, HTTPException, Query

from backend.config import get_settings
from backend.db import (
    get_glossary,
    get_paper,
    get_translations,
    upsert_translation,
)
from backend.routers.papers import _resolve_paper_dir
from backend.schemas import (
    BlocksDocument,
    GlossaryItem,
    TranslateBlockRequest,
    TranslateBlockResponse,
    WordLookupResponse,
)
from backend.services.dictionary import lookup_local_word
from backend.services.translator import (
    LLMNotConfiguredError,
    LLMTranslationError,
    is_llm_configured,
    lookup_with_llm,
    translate_text_formula_safe,
)

router = APIRouter(prefix="/api/translate", tags=["translate"])

SKIPPED_BLOCK_TYPES = frozenset({"equation", "figure", "table"})
SINGLE_WORD_RE = re.compile(r"^[A-Za-z]+(?:[-'][A-Za-z]+)*$")


def _load_paper_glossary(paper_id: str) -> list[GlossaryItem]:
    raw_glossary = get_glossary(paper_id)
    if not raw_glossary:
        paper_dir = _resolve_paper_dir(paper_id)
        glossary_path = paper_dir / "glossary.json"
        if glossary_path.is_file():
            raw_glossary = json.loads(glossary_path.read_text(encoding="utf-8"))
    return [GlossaryItem.model_validate(item) for item in raw_glossary]


@router.post("/block", response_model=TranslateBlockResponse)
def translate_block(payload: TranslateBlockRequest) -> TranslateBlockResponse:
    """Translate a single paper block with SQLite caching and LaTeX protection."""
    if get_paper(payload.paper_id) is None:
        raise HTTPException(status_code=404, detail="Paper not found")

    paper_dir = _resolve_paper_dir(payload.paper_id)
    blocks_path = paper_dir / "blocks.json"
    if not blocks_path.is_file():
        raise HTTPException(status_code=404, detail="Paper blocks not found")

    blocks_doc = BlocksDocument.model_validate_json(
        blocks_path.read_text(encoding="utf-8")
    )
    block = next(
        (item for item in blocks_doc.blocks if item.block_id == payload.block_id),
        None,
    )
    if block is None:
        raise HTTPException(status_code=404, detail="Block not found")

    if block.type in SKIPPED_BLOCK_TYPES:
        return TranslateBlockResponse(
            paper_id=payload.paper_id,
            block_id=payload.block_id,
            translated_text=block.raw_text,
            cached=False,
            skipped=True,
            source="skipped",
        )

    cached_map = get_translations(payload.paper_id)
    if payload.block_id in cached_map:
        return TranslateBlockResponse(
            paper_id=payload.paper_id,
            block_id=payload.block_id,
            translated_text=cached_map[payload.block_id],
            cached=True,
            skipped=False,
            source="cache",
        )

    glossary = _load_paper_glossary(payload.paper_id)
    try:
        translated = translate_text_formula_safe(block.raw_text, glossary)
    except LLMNotConfiguredError as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "llm_not_configured", "message": str(exc)},
        ) from exc
    except LLMTranslationError as exc:
        raise HTTPException(
            status_code=502,
            detail={"code": "llm_translation_failed", "message": str(exc)},
        ) from exc

    upsert_translation(payload.paper_id, payload.block_id, translated)
    return TranslateBlockResponse(
        paper_id=payload.paper_id,
        block_id=payload.block_id,
        translated_text=translated,
        cached=False,
        skipped=False,
        source="llm",
    )


@router.get("/word", response_model=WordLookupResponse)
def translate_word(
    q: str = Query(..., min_length=1, max_length=300),
    context: str = Query("", max_length=500),
) -> WordLookupResponse:
    """Look up a single word via local ECDICT/built-in dict, falling back to LLM."""
    query = q.strip()
    if not query:
        raise HTTPException(status_code=400, detail="Query must not be empty")

    is_single = bool(SINGLE_WORD_RE.fullmatch(query))
    cfg = get_settings()

    if is_single:
        local_hit = lookup_local_word(
            query,
            ecdict_path=cfg.ecdict_db_path,
            builtin_path=cfg.builtin_dict_path,
        )
        if local_hit is not None:
            entry, source = local_hit
            return WordLookupResponse(
                query=query,
                is_single_word=True,
                phonetic=entry.phonetic,
                pos=entry.pos,
                meaning=entry.meaning,
                source=source,
            )

    if is_llm_configured(cfg):
        try:
            llm_result = lookup_with_llm(query, context=context, settings=cfg)
            return WordLookupResponse(
                query=query,
                is_single_word=is_single,
                phonetic=llm_result["phonetic"],
                pos=llm_result["pos"] or ("phrase" if not is_single else ""),
                meaning=llm_result["meaning"],
                source="llm",
            )
        except LLMTranslationError as exc:
            return WordLookupResponse(
                query=query,
                is_single_word=is_single,
                pos="phrase" if not is_single else "",
                meaning="词典查词暂不可用，请检查 LLM 配置或网络连接。",
                source="fallback",
                note=str(exc),
            )

    if is_single and not cfg.ecdict_db_path.is_file():
        return WordLookupResponse(
            query=query,
            is_single_word=True,
            meaning="未检测到本地词典 (data/ecdict.db) 且未配置 LLM_API_KEY。",
            source="fallback",
            note="missing_ecdict_and_llm",
        )

    return WordLookupResponse(
        query=query,
        is_single_word=is_single,
        pos="phrase" if not is_single else "",
        meaning="未配置 LLM_API_KEY，请在设置页面或 .env 中配置翻译 API 以启用语境短语翻译。",
        source="fallback",
        note="llm_not_configured",
    )
