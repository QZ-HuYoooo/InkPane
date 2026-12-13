"""Automatic acronym and technical glossary extraction from canonical blocks."""

from __future__ import annotations

import re

from backend.schemas import BlocksDocument, GlossaryItem

ACRONYM_PATTERN = re.compile(r"\(([A-Z][A-Z0-9]{1,7})\)")
CLAUSE_SPLIT_PATTERN = re.compile(r"[.!?;:\n]+")
WORD_TOKEN_PATTERN = re.compile(r"[A-Za-z][A-Za-z0-9'-]*")
SENTENCE_SPLIT_PATTERN = re.compile(r"(?<=[.!?])\s+|\n+")

LEADING_STOPWORDS: frozenset[str] = frozenset(
    {
        "a",
        "an",
        "the",
        "of",
        "for",
        "in",
        "on",
        "with",
        "using",
        "via",
        "by",
        "to",
        "and",
        "or",
        "as",
        "is",
        "are",
        "was",
        "were",
        "be",
        "our",
        "this",
        "that",
        "these",
        "those",
        "we",
        "they",
        "called",
        "termed",
        "named",
        "propose",
        "proposed",
        "introduce",
        "introduced",
        "present",
        "presented",
        "use",
        "used",
        "apply",
        "applied",
        "known",
        "defined",
    }
)
CONNECTOR_WORDS: frozenset[str] = frozenset(
    {"of", "for", "and", "in", "on", "to", "the", "with", "by", "from", "at"}
)


def _acronym_letters(acronym: str) -> str:
    """Return the uppercase alphabetic characters of an acronym."""
    return "".join(ch for ch in acronym if ch.isalpha())


def _subword_initials(word: str) -> list[str]:
    """Return uppercase initial letters for a word, splitting hyphenated parts."""
    parts = [part for part in word.split("-") if part]
    return [part[0].upper() for part in parts if part[0].isalpha()]


def _extract_full_name(prefix: str, acronym: str) -> str | None:
    """Extract the trailing technical phrase immediately preceding (ACRONYM)."""
    clause = CLAUSE_SPLIT_PATTERN.split(prefix)[-1].strip()
    if not clause:
        return None

    # Keep only the segment after the last comma if it still has enough words.
    comma_parts = [part.strip() for part in clause.split(",") if part.strip()]
    if comma_parts:
        candidate_clause = comma_parts[-1]
    else:
        candidate_clause = clause

    words = WORD_TOKEN_PATTERN.findall(candidate_clause)
    if not words:
        return None

    letters = _acronym_letters(acronym)
    if len(letters) < 2:
        return None

    # Search backward for the tightest suffix whose first letter matches acronym[0].
    max_window = min(len(words), len(letters) + 4)
    best_span: list[str] | None = None

    for window in range(1, max_window + 1):
        span = words[-window:]
        if span[0].lower() in LEADING_STOPWORDS:
            continue

        initials: list[str] = []
        for token in span:
            initials.extend(_subword_initials(token))

        if not initials or initials[0] != letters[0]:
            continue

        # Check ordered subsequence match of acronym letters against span initials.
        letter_idx = 0
        for init in initials:
            if letter_idx < len(letters) and init == letters[letter_idx]:
                letter_idx += 1

        if letter_idx == len(letters):
            best_span = span
            break

    if best_span is None:
        # Fallback: take up to len(letters) trailing non-stopword words.
        trimmed = list(words[-min(len(words), len(letters) + 1) :])
        while trimmed and trimmed[0].lower() in LEADING_STOPWORDS:
            trimmed.pop(0)
        if not trimmed:
            return None
        best_span = trimmed[-len(letters) :]

    while best_span and best_span[0].lower() in CONNECTOR_WORDS:
        best_span = best_span[1:]

    if not best_span:
        return None

    # Require at least two words or a hyphenated multi-part term.
    if len(best_span) == 1 and "-" not in best_span[0]:
        return None

    full_name = " ".join(best_span).strip()
    if not full_name or full_name.upper() == acronym.upper():
        return None
    return full_name


def _extract_definition(raw_text: str, match_start: int, max_len: int = 240) -> str:
    """Return the trimmed sentence containing the acronym occurrence."""
    normalized = re.sub(r"\s+", " ", raw_text).strip()
    if not normalized:
        return ""

    # Map original offset into normalized text by searching sentences directly.
    sentences = [s.strip() for s in SENTENCE_SPLIT_PATTERN.split(raw_text) if s.strip()]
    cursor = 0
    selected = normalized
    for sentence in sentences:
        idx = raw_text.find(sentence, cursor)
        if idx == -1:
            continue
        end = idx + len(sentence)
        if idx <= match_start <= end:
            selected = re.sub(r"\s+", " ", sentence).strip()
            break
        cursor = end

    if len(selected) <= max_len:
        return selected
    clipped = selected[: max_len - 1].rsplit(" ", 1)[0].rstrip(",;:")
    return f"{clipped}…"


def extract_glossary(doc: BlocksDocument) -> list[GlossaryItem]:
    """Scan heading and text blocks in reading order to extract unique acronyms."""
    items: list[GlossaryItem] = []
    seen_terms: set[str] = set()

    for block in doc.blocks:
        if block.type not in {"heading", "text"}:
            continue

        for match in ACRONYM_PATTERN.finditer(block.raw_text):
            term = match.group(1)
            if term in seen_terms:
                continue

            prefix = block.raw_text[: match.start()]
            full_name = _extract_full_name(prefix, term)
            if not full_name:
                continue

            definition = _extract_definition(block.raw_text, match.start())
            seen_terms.add(term)
            items.append(
                GlossaryItem(
                    term=term,
                    full_name=full_name,
                    definition=definition,
                    first_page=block.page,
                    first_block_id=block.block_id,
                )
            )

    return items
