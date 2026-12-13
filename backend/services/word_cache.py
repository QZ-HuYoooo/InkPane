"""SQLite persistence helpers for caching LLM word and phrase lookups."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from backend.config import get_settings

_CREATE_WORD_CACHE_SQL = """
CREATE TABLE IF NOT EXISTS word_cache (
    query_key TEXT PRIMARY KEY,
    query TEXT,
    phonetic TEXT,
    pos TEXT,
    meaning TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
"""


def get_cached_word(
    query_key: str,
    db_path: Path | None = None,
) -> dict[str, str] | None:
    """Return a cached word/phrase lookup entry from SQLite, or None if absent."""
    if not query_key:
        return None
    target_path = db_path if db_path is not None else get_settings().db_path
    if not target_path.is_file():
        return None

    try:
        with closing(sqlite3.connect(target_path)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                """
                SELECT query_key, query, phonetic, pos, meaning
                FROM word_cache
                WHERE query_key = ?
                """,
                (query_key,),
            ).fetchone()
    except sqlite3.Error:
        return None

    if row is None or not row["meaning"]:
        return None

    return {
        "query_key": str(row["query_key"]),
        "query": str(row["query"] or ""),
        "phonetic": str(row["phonetic"] or ""),
        "pos": str(row["pos"] or ""),
        "meaning": str(row["meaning"]),
    }


def upsert_cached_word(
    query_key: str,
    query: str,
    phonetic: str,
    pos: str,
    meaning: str,
    db_path: Path | None = None,
) -> None:
    """Insert or update a cached word/phrase lookup entry in SQLite."""
    if not query_key or not meaning:
        return
    target_path = db_path if db_path is not None else get_settings().db_path
    updated_at = datetime.now(timezone.utc).isoformat()

    try:
        target_path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(target_path)) as conn:
            conn.execute(_CREATE_WORD_CACHE_SQL)
            conn.execute(
                """
                INSERT INTO word_cache (query_key, query, phonetic, pos, meaning, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(query_key) DO UPDATE SET
                    query = excluded.query,
                    phonetic = excluded.phonetic,
                    pos = excluded.pos,
                    meaning = excluded.meaning,
                    updated_at = excluded.updated_at
                """,
                (query_key, query, phonetic, pos, meaning, updated_at),
            )
            conn.commit()
    except sqlite3.Error:
        return
