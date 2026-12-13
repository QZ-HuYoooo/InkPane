"""Application configuration loaded from environment variables and root .env."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

from backend.services.settings_store import get_llm_overrides

REPO_ROOT = Path(__file__).resolve().parent.parent
BUILTIN_DICT_PATH = Path(__file__).resolve().parent / "data" / "builtin_dict.json"
DEFAULT_CORS_ORIGINS: tuple[str, ...] = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
)

# Load repository-root .env without overriding already-set process env vars.
load_dotenv(REPO_ROOT / ".env", override=False)


def _resolve_data_dir(raw_path: str | None) -> Path:
    path = Path(raw_path or "./data")
    if not path.is_absolute():
        path = REPO_ROOT / path
    return path.resolve()


def _resolve_ecdict_path(raw_path: str | None, data_dir: Path) -> Path:
    if not raw_path or not raw_path.strip():
        return data_dir / "ecdict.db"
    path = Path(raw_path.strip())
    if not path.is_absolute():
        path = REPO_ROOT / path
    return path.resolve()


def _parse_cors_origins(raw_origins: str | None) -> list[str]:
    if not raw_origins:
        return list(DEFAULT_CORS_ORIGINS)
    origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]
    return origins or list(DEFAULT_CORS_ORIGINS)


@dataclass(frozen=True)
class Settings:
    """Runtime settings for the InkPane backend."""

    llm_api_key: str
    llm_base_url: str
    llm_model: str
    data_dir: Path
    db_path: Path
    ecdict_db_path: Path
    builtin_dict_path: Path
    papers_dir: Path
    cors_origins: list[str]


def _pick_setting(override: str | None, env_key: str, default: str) -> str:
    if override is not None and override.strip():
        return override.strip()
    return os.getenv(env_key, default)


def get_settings() -> Settings:
    """Build a fresh Settings instance from the current environment and SQLite overrides."""
    data_dir = _resolve_data_dir(os.getenv("INKPANE_DATA_DIR"))
    db_path = data_dir / "app.db"
    overrides, _ = get_llm_overrides(db_path)

    return Settings(
        llm_api_key=_pick_setting(overrides.get("llm_api_key"), "LLM_API_KEY", ""),
        llm_base_url=_pick_setting(
            overrides.get("llm_base_url"),
            "LLM_BASE_URL",
            "https://api.openai.com/v1",
        ),
        llm_model=_pick_setting(overrides.get("llm_model"), "LLM_MODEL", "gpt-4o-mini"),
        data_dir=data_dir,
        db_path=db_path,
        ecdict_db_path=_resolve_ecdict_path(os.getenv("ECDICT_DB_PATH"), data_dir),
        builtin_dict_path=BUILTIN_DICT_PATH,
        papers_dir=data_dir / "papers",
        cors_origins=_parse_cors_origins(os.getenv("BACKEND_CORS_ORIGINS")),
    )


settings = get_settings()
