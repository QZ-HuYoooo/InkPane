"""Offline ECDICT SQLite and built-in academic dictionary lookup service."""

from __future__ import annotations

import json
import re
import sqlite3
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Literal

from backend.config import get_settings

_ECDICT_POS_MAP: dict[str, str] = {
    "n": "n.",
    "v": "v.",
    "a": "adj.",
    "s": "adj.",
    "r": "adv.",
    "p": "prep.",
    "c": "conj.",
    "i": "int.",
    "u": "num.",
    "d": "det.",
    "t": "inf.",
    "m": "modal.",
}

_TRANSLATION_POS_RE = re.compile(
    r"^\s*(adj|adv|prep|conj|pron|abbr|num|art|int|vt|vi|n|v|a)\.\s*",
    re.IGNORECASE,
)

_STRIP_CHARS = " \t\n\r.,;:!?\"'“”‘’()[]{}<>"


@dataclass(frozen=True)
class DictEntry:
    """Compact dictionary entry returned from local ECDICT lookup."""

    word: str
    phonetic: str
    pos: str
    meaning: str


def _normalize_word(raw: str) -> str:
    return raw.strip(_STRIP_CHARS)


def _stem_candidates(word: str) -> list[str]:
    """Generate simple English inflection stem candidates in priority order."""
    lower = word.lower()
    candidates: list[str] = []

    def _add(stem: str) -> None:
        if len(stem) >= 2 and stem != lower and stem not in candidates:
            candidates.append(stem)

    if (lower.endswith("'s") or lower.endswith("’s")) and len(lower) > 3:
        _add(lower[:-2])

    if lower.endswith("ies") and len(lower) > 4:
        _add(lower[:-3] + "y")
    if lower.endswith("es") and len(lower) > 3:
        _add(lower[:-2])
        _add(lower[:-1])
    if lower.endswith("s") and not lower.endswith("ss") and len(lower) > 2:
        _add(lower[:-1])

    if lower.endswith("ied") and len(lower) > 4:
        _add(lower[:-3] + "y")
    if lower.endswith("ed") and len(lower) > 3:
        _add(lower[:-2])
        _add(lower[:-1])
        if len(lower) > 4 and lower[-3] == lower[-4]:
            _add(lower[:-3])

    if lower.endswith("ing") and len(lower) > 4:
        _add(lower[:-3])
        _add(lower[:-3] + "e")
        if len(lower) > 5 and lower[-4] == lower[-5]:
            _add(lower[:-4])

    return candidates


def _format_phonetic(raw: str | None) -> str:
    text = (raw or "").strip()
    if not text:
        return ""
    if (text.startswith("/") and text.endswith("/")) or (
        text.startswith("[") and text.endswith("]")
    ):
        return text
    return f"/{text}/"


def _normalize_meaning(translation: str | None, definition: str | None) -> str:
    raw = (translation or "").strip() or (definition or "").strip()
    if not raw:
        return ""
    normalized = raw.replace("\\r\\n", "\n").replace("\\n", "\n").replace("\r\n", "\n")
    parts = [line.strip() for line in normalized.split("\n") if line.strip()]
    return "; ".join(parts)


def _parse_pos(raw_pos: str | None, meaning: str) -> str:
    match = _TRANSLATION_POS_RE.match(meaning)
    if match:
        tag = match.group(1).lower()
        return "adj." if tag == "a" else f"{tag}."

    pos_text = (raw_pos or "").strip()
    if not pos_text:
        return ""

    # ECDICT stores weighted POS ratios like "a:100" or "n:70/v:30".
    if ":" in pos_text:
        best_code = ""
        best_weight = -1
        for chunk in pos_text.split("/"):
            code, _, weight_str = chunk.partition(":")
            code = code.strip().lower()
            try:
                weight = int(weight_str.strip())
            except ValueError:
                weight = 0
            if code and weight > best_weight:
                best_code = code
                best_weight = weight
        if best_code:
            return _ECDICT_POS_MAP.get(best_code, f"{best_code}.")

    return pos_text


def _query_word(conn: sqlite3.Connection, candidate: str) -> tuple[str, str | None, str | None, str | None, str | None] | None:
    cursor = conn.execute(
        "SELECT word, phonetic, pos, translation, definition "
        "FROM stardict WHERE word = ? COLLATE NOCASE LIMIT 1",
        (candidate,),
    )
    row = cursor.fetchone()
    if row is None:
        return None
    return (row[0], row[1], row[2], row[3], row[4])


def lookup_ecdict(word: str, db_path: Path | None = None) -> DictEntry | None:
    """Look up an English word in a local ECDICT SQLite database.

    Returns `None` gracefully if the database file is missing, unreadable,
    corrupted, or does not contain the word.
    """
    cleaned = _normalize_word(word)
    if not cleaned:
        return None

    target_path = db_path if db_path is not None else get_settings().ecdict_db_path
    if not target_path.is_file():
        return None

    conn: sqlite3.Connection | None = None
    try:
        try:
            conn = sqlite3.connect(f"file:{target_path}?mode=ro", uri=True)
        except sqlite3.Error:
            conn = sqlite3.connect(str(target_path))

        row = _query_word(conn, cleaned)
        if row is None:
            for stem in _stem_candidates(cleaned):
                row = _query_word(conn, stem)
                if row is not None:
                    break
        if row is None:
            return None

        found_word, raw_phonetic, raw_pos, raw_translation, raw_definition = row
        meaning = _normalize_meaning(raw_translation, raw_definition)
        pos = _parse_pos(raw_pos, meaning)
        phonetic = _format_phonetic(raw_phonetic)
        return DictEntry(
            word=str(found_word),
            phonetic=phonetic,
            pos=pos,
            meaning=meaning,
        )
    except sqlite3.Error:
        return None
    finally:
        if conn is not None:
            conn.close()


@lru_cache(maxsize=8)
def _load_builtin_dict(resolved_path: str) -> dict[str, dict[str, str]]:
    """Load and cache a JSON built-in dictionary keyed by lowercase word."""
    try:
        raw = json.loads(Path(resolved_path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(raw, dict):
        return {}
    entries: dict[str, dict[str, str]] = {}
    for key, val in raw.items():
        if isinstance(key, str) and isinstance(val, dict):
            entries[key.lower()] = {
                "phonetic": str(val.get("phonetic", "")),
                "pos": str(val.get("pos", "")),
                "meaning": str(val.get("meaning", "")),
            }
    return entries


def lookup_builtin_dict(word: str, dict_path: Path | None = None) -> DictEntry | None:
    """Look up an English word in the bundled academic JSON dictionary."""
    cleaned = _normalize_word(word)
    if not cleaned:
        return None

    target_path = dict_path if dict_path is not None else get_settings().builtin_dict_path
    if not target_path.is_file():
        return None

    entries = _load_builtin_dict(str(target_path.resolve()))
    if not entries:
        return None

    candidates = [cleaned.lower(), *_stem_candidates(cleaned)]
    for candidate in candidates:
        item = entries.get(candidate)
        if item is not None:
            return DictEntry(
                word=candidate,
                phonetic=_format_phonetic(item.get("phonetic")),
                pos=item.get("pos", "").strip(),
                meaning=item.get("meaning", "").strip(),
            )
    return None


def lookup_local_word(
    word: str,
    ecdict_path: Path | None = None,
    builtin_path: Path | None = None,
) -> tuple[DictEntry, Literal["ecdict", "builtin"]] | None:
    """Look up a word locally, prioritizing user-provided ECDICT over built-in dict."""
    ecdict_entry = lookup_ecdict(word, db_path=ecdict_path)
    if ecdict_entry is not None:
        return ecdict_entry, "ecdict"

    builtin_entry = lookup_builtin_dict(word, dict_path=builtin_path)
    if builtin_entry is not None:
        return builtin_entry, "builtin"

    return None
