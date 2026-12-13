"""SQLite database connection, schema initialization, and CRUD helpers."""

from __future__ import annotations

import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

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
        files_json TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS word_cache (
        query_key TEXT PRIMARY KEY,
        query TEXT,
        phonetic TEXT,
        pos TEXT,
        meaning TEXT,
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
        board_columns = {
            str(row["name"])
            for row in conn.execute("PRAGMA table_info(boards)").fetchall()
        }
        if "files_json" not in board_columns:
            conn.execute("ALTER TABLE boards ADD COLUMN files_json TEXT")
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


def list_papers(db_path: Path | None = None) -> list[dict[str, Any]]:
    """Return all papers ordered by newest creation timestamp first."""
    with closing(get_connection(db_path)) as conn:
        rows = conn.execute(
            """
            SELECT id, title, filename, status, page_count, created_at
            FROM papers
            ORDER BY created_at DESC, id ASC
            """
        ).fetchall()
    return [dict(row) for row in rows]


def get_paper(paper_id: str, db_path: Path | None = None) -> dict[str, Any] | None:
    """Fetch a single paper record by ID, or None if not found."""
    with closing(get_connection(db_path)) as conn:
        row = conn.execute(
            """
            SELECT id, title, filename, status, page_count, created_at
            FROM papers
            WHERE id = ?
            """,
            (paper_id,),
        ).fetchone()
    return dict(row) if row is not None else None


def upsert_paper(
    paper_id: str,
    title: str,
    filename: str,
    status: str,
    page_count: int,
    db_path: Path | None = None,
) -> None:
    """Insert a new paper record or update its mutable metadata fields."""
    with closing(get_connection(db_path)) as conn:
        conn.execute(
            """
            INSERT INTO papers (id, title, filename, status, page_count)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                filename = excluded.filename,
                status = excluded.status,
                page_count = excluded.page_count
            """,
            (paper_id, title, filename, status, page_count),
        )
        conn.commit()


def get_glossary(paper_id: str, db_path: Path | None = None) -> list[dict[str, Any]]:
    """Return the parsed glossary list for a paper, or an empty list if absent."""
    with closing(get_connection(db_path)) as conn:
        row = conn.execute(
            "SELECT glossary_json FROM glossaries WHERE paper_id = ?",
            (paper_id,),
        ).fetchone()
    if row is None or not row["glossary_json"]:
        return []
    return list(json.loads(row["glossary_json"]))


def upsert_glossary(
    paper_id: str,
    glossary: list[dict[str, Any]],
    db_path: Path | None = None,
) -> None:
    """Insert or replace the serialized glossary JSON for a paper."""
    payload = json.dumps(glossary, ensure_ascii=False)
    with closing(get_connection(db_path)) as conn:
        conn.execute(
            """
            INSERT INTO glossaries (paper_id, glossary_json)
            VALUES (?, ?)
            ON CONFLICT(paper_id) DO UPDATE SET
                glossary_json = excluded.glossary_json
            """,
            (paper_id, payload),
        )
        conn.commit()


def get_translations(paper_id: str, db_path: Path | None = None) -> dict[str, str]:
    """Return cached translations for a paper as a {block_id: translated_text} map."""
    with closing(get_connection(db_path)) as conn:
        rows = conn.execute(
            """
            SELECT block_id, translated_text
            FROM translations
            WHERE paper_id = ?
            ORDER BY block_id ASC
            """,
            (paper_id,),
        ).fetchall()
    return {str(row["block_id"]): str(row["translated_text"]) for row in rows}


def upsert_translation(
    paper_id: str,
    block_id: str,
    translated_text: str,
    db_path: Path | None = None,
) -> None:
    """Insert or update a cached block translation."""
    with closing(get_connection(db_path)) as conn:
        conn.execute(
            """
            INSERT INTO translations (paper_id, block_id, translated_text)
            VALUES (?, ?, ?)
            ON CONFLICT(paper_id, block_id) DO UPDATE SET
                translated_text = excluded.translated_text,
                updated_at = CURRENT_TIMESTAMP
            """,
            (paper_id, block_id, translated_text),
        )
        conn.commit()


def get_board(paper_id: str, db_path: Path | None = None) -> dict[str, Any] | None:
    """Return the persisted Excalidraw board state for a paper, or None if absent."""
    with closing(get_connection(db_path)) as conn:
        row = conn.execute(
            """
            SELECT elements_json, app_state_json, files_json, updated_at
            FROM boards
            WHERE paper_id = ?
            """,
            (paper_id,),
        ).fetchone()
    if row is None:
        return None
    elements = json.loads(row["elements_json"]) if row["elements_json"] else []
    app_state = json.loads(row["app_state_json"]) if row["app_state_json"] else {}
    files = json.loads(row["files_json"]) if row["files_json"] else {}
    return {
        "elements": list(elements),
        "app_state": dict(app_state),
        "files": dict(files),
        "updated_at": str(row["updated_at"]),
    }


def upsert_board(
    paper_id: str,
    elements: list[dict[str, Any]],
    app_state: dict[str, Any],
    files: dict[str, Any] | None = None,
    db_path: Path | None = None,
) -> str:
    """Insert or update a paper's Excalidraw board JSON and return the ISO timestamp."""
    elements_payload = json.dumps(elements, ensure_ascii=False)
    app_state_payload = json.dumps(app_state, ensure_ascii=False)
    files_payload = json.dumps(files or {}, ensure_ascii=False)
    updated_at = datetime.now(timezone.utc).isoformat()
    with closing(get_connection(db_path)) as conn:
        conn.execute(
            """
            INSERT INTO boards (paper_id, elements_json, app_state_json, files_json, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(paper_id) DO UPDATE SET
                elements_json = excluded.elements_json,
                app_state_json = excluded.app_state_json,
                files_json = excluded.files_json,
                updated_at = excluded.updated_at
            """,
            (paper_id, elements_payload, app_state_payload, files_payload, updated_at),
        )
        conn.commit()
    return updated_at
