"""SQLite database connection and schema initialization helpers."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

from backend.config import get_settings

SCHEMA_STATEMENTS: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS papers (
        id TEXT PRIMARY KEY,
        title TEXT,
        filename TEXT,
        status TEXT,
        page_count INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS translations (
        paper_id TEXT,
        block_id TEXT,
        translated_text TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (paper_id, block_id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS glossaries (
        paper_id TEXT PRIMARY KEY,
        glossary_json TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS boards (
        paper_id TEXT PRIMARY KEY,
        elements_json TEXT,
        app_state_json TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
    """,
)


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    """Open a SQLite connection configured with Row access and foreign keys."""
    target_path = db_path or get_settings().db_path
    conn = sqlite3.connect(target_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db(data_dir: Path | None = None) -> Path:
    """Ensure runtime directories exist and initialize all SQLite tables."""
    current = get_settings()
    target_data_dir = data_dir.resolve() if data_dir is not None else current.data_dir
    target_papers_dir = target_data_dir / "papers"
    target_db_path = target_data_dir / "app.db"

    target_data_dir.mkdir(parents=True, exist_ok=True)
    target_papers_dir.mkdir(parents=True, exist_ok=True)

    with closing(get_connection(target_db_path)) as conn:
        for statement in SCHEMA_STATEMENTS:
            conn.execute(statement)
        conn.commit()

    return target_db_path


def check_db_health(db_path: Path | None = None) -> bool:
    """Run a lightweight query to confirm the SQLite database is reachable."""
    try:
        with closing(get_connection(db_path)) as conn:
            row = conn.execute("SELECT 1").fetchone()
            return row is not None and row[0] == 1
    except sqlite3.Error:
        return False
