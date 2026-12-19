"""SQLite persistence helpers for runtime application settings."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

LLM_SETTING_KEYS: tuple[str, ...] = (
    "llm_api_key",
    "llm_base_url",
    "llm_model",
)

_CREATE_APP_SETTINGS_SQL = """
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
"""


def get_app_settings(
    db_path: Path,
    keys: list[str] | tuple[str, ...] | None = None,
) -> dict[str, tuple[str, str | None]]:
    """Read key -> (value, updated_at) rows from app_settings safely."""
    if not db_path.is_file():
        return {}
    if keys is not None and len(keys) == 0:
        return {}

    try:
        with closing(sqlite3.connect(db_path)) as conn:
            conn.row_factory = sqlite3.Row
            if keys is None:
                rows = conn.execute(
                    "SELECT key, value, updated_at FROM app_settings"
                ).fetchall()
            else:
                placeholders = ", ".join("?" for _ in keys)
                rows = conn.execute(
                    f"SELECT key, value, updated_at FROM app_settings WHERE key IN ({placeholders})",
                    tuple(keys),
                ).fetchall()
    except sqlite3.Error:
        return {}

    result: dict[str, tuple[str, str | None]] = {}
    for row in rows:
        if row["value"] is not None:
            updated = str(row["updated_at"]) if row["updated_at"] is not None else None
            result[str(row["key"])] = (str(row["value"]), updated)
    return result


def upsert_app_settings(db_path: Path, values: dict[str, str]) -> str:
    """Insert or update settings entries and return the UTC ISO updated_at timestamp."""
    updated_at = datetime.now(timezone.utc).isoformat()
    if not values:
        return updated_at

    db_path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(db_path)) as conn:
        conn.execute(_CREATE_APP_SETTINGS_SQL)
        conn.executemany(
            """
            INSERT INTO app_settings (key, value, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = excluded.updated_at
            """,
            [(key, value, updated_at) for key, value in values.items()],
        )
        conn.commit()
    return updated_at


def delete_app_settings(
    db_path: Path,
    keys: list[str] | tuple[str, ...],
) -> None:
    """Delete specified keys from app_settings if the database and table exist."""
    if not keys or not db_path.is_file():
        return

    placeholders = ", ".join("?" for _ in keys)
    try:
        with closing(sqlite3.connect(db_path)) as conn:
            conn.execute(
                f"DELETE FROM app_settings WHERE key IN ({placeholders})",
                tuple(keys),
            )
            conn.commit()
    except sqlite3.Error:
        return


def get_llm_overrides(db_path: Path) -> tuple[dict[str, str], str | None]:
    """Return stored LLM setting overrides and the latest updated_at timestamp."""
    raw = get_app_settings(db_path, LLM_SETTING_KEYS)
    values = {key: value for key, (value, _updated) in raw.items()}
    timestamps = [updated for _value, updated in raw.values() if updated]
    latest_updated = max(timestamps) if timestamps else None
    return values, latest_updated


def save_llm_overrides(db_path: Path, values: dict[str, str]) -> str:
    """Persist a subset of LLM setting keys into app_settings."""
    filtered = {k: v for k, v in values.items() if k in LLM_SETTING_KEYS}
    return upsert_app_settings(db_path, filtered)


def clear_llm_overrides(db_path: Path) -> None:
    """Remove all LLM setting overrides from app_settings."""
    delete_app_settings(db_path, LLM_SETTING_KEYS)
