"""Runtime translation LLM settings and connectivity test API routes."""

from __future__ import annotations

import time

from fastapi import APIRouter, HTTPException
from openai import OpenAI

from backend.config import get_settings
from backend.schemas import (
    LlmSettingsResponse,
    LlmSettingsUpdateRequest,
    LlmTestRequest,
    LlmTestResponse,
)
from backend.services.settings_store import (
    clear_llm_overrides,
    delete_app_settings,
    get_llm_overrides,
    save_llm_overrides,
)
from backend.services.translator import PLACEHOLDER_KEYS, is_llm_configured

router = APIRouter(prefix="/api/settings", tags=["settings"])


def _mask_api_key(api_key: str) -> str:
    """Return a masked representation of an API key, never plaintext."""
    cleaned = api_key.strip()
    if cleaned in PLACEHOLDER_KEYS:
        return ""
    if len(cleaned) > 8:
        return f"{cleaned[:3]}••••••{cleaned[-4:]}"
    if len(cleaned) >= 5:
        return f"••••{cleaned[-2:]}"
    return "••••"


def _is_valid_http_url(url: str) -> bool:
    return url.startswith(("http://", "https://"))


def _build_llm_settings_response() -> LlmSettingsResponse:
    cfg = get_settings()
    overrides, updated_at = get_llm_overrides(cfg.db_path)
    configured = is_llm_configured(cfg)
    has_db_override = any(bool(value.strip()) for value in overrides.values())

    if has_db_override:
        source = "database"
    elif configured:
        source = "env"
    else:
        source = "none"

    return LlmSettingsResponse(
        configured=configured,
        has_api_key=configured,
        api_key_masked=_mask_api_key(cfg.llm_api_key),
        base_url=cfg.llm_base_url,
        model=cfg.llm_model,
        source=source,
        updated_at=updated_at if has_db_override else None,
    )


def test_llm_connection(
    api_key: str,
    base_url: str,
    model: str,
) -> LlmTestResponse:
    """Send a minimal chat completion request to verify LLM connectivity."""
    started = time.perf_counter()
    try:
        client = OpenAI(api_key=api_key, base_url=base_url, timeout=15.0)
        client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": "Reply with OK"}],
            max_tokens=4,
            temperature=0,
        )
    except Exception as exc:
        latency_ms = int((time.perf_counter() - started) * 1000)
        return LlmTestResponse(
            ok=False,
            message=f"连接失败：{exc}",
            latency_ms=latency_ms,
            model=model,
        )

    latency_ms = int((time.perf_counter() - started) * 1000)
    return LlmTestResponse(
        ok=True,
        message="连接成功",
        latency_ms=latency_ms,
        model=model,
    )


@router.get("/llm", response_model=LlmSettingsResponse)
def get_llm_settings() -> LlmSettingsResponse:
    """Return current effective LLM settings with the API key masked."""
    return _build_llm_settings_response()


@router.put("/llm", response_model=LlmSettingsResponse)
def update_llm_settings(payload: LlmSettingsUpdateRequest) -> LlmSettingsResponse:
    """Persist runtime LLM settings overrides into SQLite app_settings."""
    to_save: dict[str, str] = {}

    if payload.base_url is not None:
        cleaned_base_url = payload.base_url.strip()
        if not _is_valid_http_url(cleaned_base_url):
            raise HTTPException(
                status_code=400,
                detail="Base URL 必须以 http:// 或 https:// 开头",
            )
        to_save["llm_base_url"] = cleaned_base_url

    if payload.model is not None:
        cleaned_model = payload.model.strip()
        if not cleaned_model:
            raise HTTPException(
                status_code=400,
                detail="Model 名称不能为空",
            )
        to_save["llm_model"] = cleaned_model

    cfg = get_settings()

    if payload.clear_api_key:
        delete_app_settings(cfg.db_path, ("llm_api_key",))
    elif payload.api_key is not None and payload.api_key.strip():
        to_save["llm_api_key"] = payload.api_key.strip()

    if to_save:
        save_llm_overrides(cfg.db_path, to_save)

    return _build_llm_settings_response()


@router.delete("/llm", response_model=LlmSettingsResponse)
def reset_llm_settings() -> LlmSettingsResponse:
    """Clear all SQLite LLM overrides and revert to environment defaults."""
    cfg = get_settings()
    clear_llm_overrides(cfg.db_path)
    return _build_llm_settings_response()


@router.post("/llm/test", response_model=LlmTestResponse)
def test_llm_settings(payload: LlmTestRequest) -> LlmTestResponse:
    """Verify connectivity using request overrides merged over current settings."""
    cfg = get_settings()

    effective_api_key = (payload.api_key or "").strip() or cfg.llm_api_key.strip()
    effective_base_url = (payload.base_url or "").strip() or cfg.llm_base_url.strip()
    effective_model = (payload.model or "").strip() or cfg.llm_model.strip()

    if effective_api_key in PLACEHOLDER_KEYS:
        return LlmTestResponse(
            ok=False,
            message="请先填写 API Key",
            latency_ms=0,
            model=effective_model,
        )

    if not _is_valid_http_url(effective_base_url):
        return LlmTestResponse(
            ok=False,
            message="Base URL 必须以 http:// 或 https:// 开头",
            latency_ms=0,
            model=effective_model,
        )

    return test_llm_connection(
        api_key=effective_api_key,
        base_url=effective_base_url,
        model=effective_model,
    )
