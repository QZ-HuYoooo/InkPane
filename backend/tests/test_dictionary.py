"""Unit tests for offline ECDICT SQLite dictionary lookup service."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from backend.services.dictionary import DictEntry, lookup_ecdict


def _create_test_ecdict(db_path: Path) -> Path:
    conn = sqlite3.connect(str(db_path))
    try:
        conn.execute(
            """
            CREATE TABLE stardict (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                word VARCHAR(64) NOT NULL UNIQUE,
                phonetic VARCHAR(64),
                definition TEXT,
                translation TEXT,
                pos VARCHAR(16)
            )
            """
        )
        rows = [
            (
                "spectral",
                "'spektrəl",
                "of or relating to a spectrum",
                r"adj. 光谱的, 频谱的\n幽灵般的",
                "a:100",
            ),
            (
                "eigenvalue",
                "'aɪgən,vælju:",
                "a scalar associated with a linear transformation",
                "n. 特征值",
                "n:100",
            ),
            (
                "converge",
                "kən'vɜ:dʒ",
                "tend to meet at a point",
                "vi. 汇聚, 收敛\nvt. 使汇聚",
                "v:100",
            ),
            (
                "dissipate",
                "'dɪsɪpeɪt",
                "disperse or scatter",
                "消散, 耗散",
                "v:80/n:20",
            ),
            (
                "operator",
                "/ˈɒpəreɪtə/",
                "a symbol for a mathematical operation",
                "",
                "n.",
            ),
        ]
        conn.executemany(
            "INSERT INTO stardict (word, phonetic, definition, translation, pos) "
            "VALUES (?, ?, ?, ?, ?)",
            rows,
        )
        conn.commit()
    finally:
        conn.close()
    return db_path


def test_lookup_returns_none_when_db_missing(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    missing_db = tmp_path / "does_not_exist.db"
    assert lookup_ecdict("spectral", db_path=missing_db) is None

    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path / "empty_data"))
    assert lookup_ecdict("spectral") is None


def test_lookup_exact_and_case_insensitive(tmp_path: Path) -> None:
    db_path = _create_test_ecdict(tmp_path / "ecdict.db")

    exact = lookup_ecdict("spectral", db_path=db_path)
    assert exact == DictEntry(
        word="spectral",
        phonetic="/'spektrəl/",
        pos="adj.",
        meaning="adj. 光谱的, 频谱的; 幽灵般的",
    )

    upper = lookup_ecdict("  EIGENVALUE. ", db_path=db_path)
    assert upper == DictEntry(
        word="eigenvalue",
        phonetic="/'aɪgən,vælju:/",
        pos="n.",
        meaning="n. 特征值",
    )


def test_lookup_inflection_stems_and_pos_formatting(tmp_path: Path) -> None:
    db_path = _create_test_ecdict(tmp_path / "ecdict.db")

    plural = lookup_ecdict("eigenvalues", db_path=db_path)
    assert plural is not None
    assert plural.word == "eigenvalue"
    assert plural.pos == "n."

    gerund = lookup_ecdict("converging", db_path=db_path)
    assert gerund is not None
    assert gerund.word == "converge"
    assert gerund.pos == "vi."
    assert gerund.meaning == "vi. 汇聚, 收敛; vt. 使汇聚"

    past = lookup_ecdict("dissipated", db_path=db_path)
    assert past is not None
    assert past.word == "dissipate"
    assert past.pos == "v."
    assert past.meaning == "消散, 耗散"

    # Existing /.../ phonetic is not double-wrapped; empty translation falls back to definition.
    op = lookup_ecdict("operator", db_path=db_path)
    assert op == DictEntry(
        word="operator",
        phonetic="/ˈɒpəreɪtə/",
        pos="n.",
        meaning="a symbol for a mathematical operation",
    )


def test_lookup_unknown_empty_and_corrupted_db(tmp_path: Path) -> None:
    db_path = _create_test_ecdict(tmp_path / "ecdict.db")
    assert lookup_ecdict("nonexistentterm", db_path=db_path) is None
    assert lookup_ecdict("   ", db_path=db_path) is None

    # Corrupted file (not a valid SQLite DB) returns None gracefully.
    corrupt_db = tmp_path / "corrupt.db"
    corrupt_db.write_text("not a sqlite database", encoding="utf-8")
    assert lookup_ecdict("spectral", db_path=corrupt_db) is None

    # Valid SQLite DB without stardict table returns None gracefully.
    empty_sqlite = tmp_path / "empty.db"
    sqlite3.connect(str(empty_sqlite)).close()
    assert lookup_ecdict("spectral", db_path=empty_sqlite) is None
