"""OpenAI-compatible LLM translation and contextual word lookup service."""

from __future__ import annotations

import json
import re
from typing import Any

from openai import OpenAI

from backend.config import Settings, get_settings
from backend.schemas import GlossaryItem
from backend.services.math_masker import (
    mask_math,
    unmask_math,
    verify_placeholders_intact,
)

PLACEHOLDER_KEYS = {"", "your_api_key_here", "changeme", "sk-placeholder"}


class LLMNotConfiguredError(RuntimeError):
    """Raised when LLM_API_KEY is missing or still set to a placeholder."""


class LLMTranslationError(RuntimeError):
    """Raised when an upstream OpenAI-compatible completion fails."""


def is_llm_configured(settings: Settings | None = None) -> bool:
    """Return True when a non-placeholder LLM_API_KEY is available."""
    cfg = settings or get_settings()
    return cfg.llm_api_key.strip() not in PLACEHOLDER_KEYS


def _build_client(cfg: Settings) -> OpenAI:
    if not is_llm_configured(cfg):
        raise LLMNotConfiguredError("LLM_API_KEY is not configured in .env")
    return OpenAI(
        api_key=cfg.llm_api_key,
        base_url=cfg.llm_base_url,
        timeout=30.0,
    )


def _format_glossary_context(glossary: list[GlossaryItem]) -> str:
    if not glossary:
        return ""
    lines = [
        f"- {item.term} ({item.full_name}): {item.definition}"
        for item in glossary[:25]
    ]
    return "Paper glossary (keep acronyms consistent):\n" + "\n".join(lines)


def _extract_chat_text(completion: Any) -> str:
    choices = getattr(completion, "choices", None) or []
    if not choices:
        raise LLMTranslationError("LLM returned empty choices")
    content = getattr(choices[0].message, "content", None)
    if not isinstance(content, str) or not content.strip():
        raise LLMTranslationError("LLM returned empty message content")
    return content.strip()


def translate_text_formula_safe(
    raw_text: str,
    glossary: list[GlossaryItem] | None = None,
    *,
    settings: Settings | None = None,
    client: Any | None = None,
) -> str:
    """Mask LaTeX formulas, translate prose into academic Chinese, and unmask."""
    cfg = settings or get_settings()
    llm_client = client or _build_client(cfg)

    masked = mask_math(raw_text)
    glossary_hint = _format_glossary_context(glossary or [])
    system_prompt = (
        "You are an expert academic paper translator translating STEM text "
        "into clear, idiomatic Simplified Chinese. "
        "CRITICAL: Preserve every placeholder token like [[MATH_0]], [[MATH_1]] "
        "VERBATIM without translating, reordering, deleting, or altering them. "
        "Output ONLY the translated text with no extra commentary."
    )
    if glossary_hint:
        system_prompt = f"{system_prompt}\n\n{glossary_hint}"

    try:
        completion = llm_client.chat.completions.create(
            model=cfg.llm_model,
            temperature=0.2,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": masked.masked_text},
            ],
        )
        translated_masked = _extract_chat_text(completion)
    except LLMNotConfiguredError:
        raise
    except Exception as exc:
        raise LLMTranslationError(f"LLM block translation failed: {exc}") from exc

    missing = verify_placeholders_intact(translated_masked, masked.placeholders)
    if missing:
        # Append any dropped placeholders rather than silently losing math.
        translated_masked = f"{translated_masked} " + " ".join(missing)

    return unmask_math(translated_masked, masked.placeholders)


def _parse_json_object(raw: str) -> dict[str, str]:
    cleaned = raw.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return {
                "phonetic": str(parsed.get("phonetic") or "").strip(),
                "pos": str(parsed.get("pos") or "").strip(),
                "meaning": str(parsed.get("meaning") or "").strip(),
            }
    except json.JSONDecodeError:
        pass
    return {"phonetic": "", "pos": "", "meaning": cleaned}


def lookup_with_llm(
    query: str,
    context: str = "",
    *,
    settings: Settings | None = None,
    client: Any | None = None,
) -> dict[str, str]:
    """Translate or explain a word/phrase in academic context using an LLM."""
    cfg = settings or get_settings()
    llm_client = client or _build_client(cfg)

    system_prompt = (
        "You are a concise bilingual academic dictionary. Given an English word "
        "or phrase (and optional sentence context), reply with a compact JSON "
        'object: {"phonetic": "/.../" or "", "pos": "adj./n./v./phrase", '
        '"meaning": "concise Simplified Chinese meaning"}. '
        "Keep meaning brief (1-2 short clauses). Output JSON only."
    )
    user_content = f"Query: {query}"
    if context.strip():
        user_content += f"\nContext: {context.strip()[:300]}"

    try:
        completion = llm_client.chat.completions.create(
            model=cfg.llm_model,
            temperature=0.1,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ],
        )
        raw = _extract_chat_text(completion)
    except LLMNotConfiguredError:
        raise
    except Exception as exc:
        raise LLMTranslationError(f"LLM lookup failed: {exc}") from exc

    parsed = _parse_json_object(raw)
    if not parsed["meaning"]:
        parsed["meaning"] = raw
    return parsed
