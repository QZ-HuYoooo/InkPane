"""LaTeX math masking and unmasking utilities for formula-safe translation."""

from __future__ import annotations

import re
from dataclasses import dataclass

_OPEN_BRACKET = r"[\[\u3010\uff3b]"
_CLOSE_BRACKET = r"[\]\u3011\uff3d]"
_PLACEHOLDER_RE = re.compile(
    rf"{_OPEN_BRACKET}\s*{_OPEN_BRACKET}\s*MATH[_\s-]?(\d+)\s*{_CLOSE_BRACKET}\s*{_CLOSE_BRACKET}",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class MaskedText:
    """Result of replacing LaTeX math spans with opaque placeholders."""

    masked_text: str
    placeholders: dict[str, str]


def _is_whitespace(ch: str) -> bool:
    return ch in (" ", "\t", "\n", "\r")


def _has_blank_line_at(text: str, index: int) -> bool:
    if text[index] != "\n":
        return False
    nxt = index + 1
    if nxt < len(text) and text[nxt] == "\r":
        nxt += 1
    return nxt < len(text) and text[nxt] == "\n"


def _scan_display_dollar(text: str, start: int) -> int | None:
    """Scan a `$$...$$` display math span starting at `start`."""
    n = len(text)
    i = start + 2
    brace_depth = 0
    while i < n:
        ch = text[i]
        if ch == "\\" and i + 1 < n:
            i += 2
            continue
        if ch == "{":
            brace_depth += 1
            i += 1
            continue
        if ch == "}":
            brace_depth = max(0, brace_depth - 1)
            i += 1
            continue
        if brace_depth == 0 and text[i : i + 2] == "$$":
            if text[start + 2 : i].strip():
                return i + 2
            return None
        i += 1
    return None


def _scan_latex_delim(
    text: str,
    start: int,
    close_seq: str,
    allow_blank_lines: bool,
) -> int | None:
    r"""Scan a `\(...\)` or `\[...\]` math span starting at `start`."""
    n = len(text)
    i = start + 2
    brace_depth = 0
    while i < n:
        ch = text[i]
        if not allow_blank_lines and _has_blank_line_at(text, i):
            return None
        if brace_depth == 0 and text[i : i + 2] == close_seq:
            if text[start + 2 : i].strip():
                return i + 2
            return None
        if ch == "\\" and i + 1 < n:
            i += 2
            continue
        if ch == "{":
            brace_depth += 1
            i += 1
            continue
        if ch == "}":
            brace_depth = max(0, brace_depth - 1)
            i += 1
            continue
        i += 1
    return None


def _scan_inline_dollar(text: str, start: int) -> int | None:
    """Scan an inline `$...$` span using Pandoc/KaTeX boundary rules.

    Rules that separate math from currency (`costs $50 and $100`, `$50-$100`):
    - Opening `$` must not be followed by whitespace.
    - Inline math cannot span a blank line.
    - The first unescaped `$` at brace depth 0 must be a valid closing delimiter:
      not preceded by whitespace, and not immediately followed by a digit.
      If it is not valid, abort so the opening `$` is treated as literal currency.
    """
    n = len(text)
    if start + 1 >= n or _is_whitespace(text[start + 1]):
        return None

    i = start + 1
    brace_depth = 0
    while i < n:
        ch = text[i]
        if _has_blank_line_at(text, i):
            return None
        if ch == "\\" and i + 1 < n:
            i += 2
            continue
        if ch == "{":
            brace_depth += 1
            i += 1
            continue
        if ch == "}":
            brace_depth = max(0, brace_depth - 1)
            i += 1
            continue
        if ch == "$" and brace_depth == 0:
            prev_ch = text[i - 1]
            next_ch = text[i + 1] if i + 1 < n else ""
            if _is_whitespace(prev_ch) or next_ch.isdigit():
                return None
            if text[start + 1 : i].strip():
                return i + 1
            return None
        i += 1
    return None


def mask_math(text: str) -> MaskedText:
    """Replace LaTeX math spans with `[[MATH_N]]` placeholders."""
    if not text:
        return MaskedText(masked_text=text, placeholders={})

    out: list[str] = []
    placeholders: dict[str, str] = {}
    n = len(text)
    i = 0

    def _emit_placeholder(span: str) -> None:
        key = f"[[MATH_{len(placeholders)}]]"
        placeholders[key] = span
        out.append(key)

    while i < n:
        ch = text[i]

        if ch == "\\" and i + 1 < n:
            nxt = text[i + 1]
            if nxt == "[":
                end = _scan_latex_delim(text, i, r"\]", allow_blank_lines=True)
                if end is not None:
                    _emit_placeholder(text[i:end])
                    i = end
                    continue
            elif nxt == "(":
                end = _scan_latex_delim(text, i, r"\)", allow_blank_lines=False)
                if end is not None:
                    _emit_placeholder(text[i:end])
                    i = end
                    continue
            elif nxt in ("$", "\\"):
                # Preserve escaped dollar signs (\$ ) and escaped backslashes (\\).
                out.append(text[i : i + 2])
                i += 2
                continue
            out.append(ch)
            i += 1
            continue

        if ch == "$":
            if text[i : i + 2] == "$$":
                end = _scan_display_dollar(text, i)
                if end is not None:
                    _emit_placeholder(text[i:end])
                    i = end
                    continue
                out.append("$$")
                i += 2
                continue

            end = _scan_inline_dollar(text, i)
            if end is not None:
                _emit_placeholder(text[i:end])
                i = end
                continue
            out.append("$")
            i += 1
            continue

        out.append(ch)
        i += 1

    return MaskedText(masked_text="".join(out), placeholders=placeholders)


def unmask_math(text: str, placeholders: dict[str, str]) -> str:
    """Restore original LaTeX math strings, tolerating minor bracket/space drift."""
    if not text or not placeholders:
        return text

    def _replace(match: re.Match[str]) -> str:
        key = f"[[MATH_{match.group(1)}]]"
        return placeholders.get(key, match.group(0))

    restored = _PLACEHOLDER_RE.sub(_replace, text)

    # Fallback for any custom non-standard placeholder keys.
    for key, original in placeholders.items():
        if not _PLACEHOLDER_RE.fullmatch(key) and key in restored:
            restored = restored.replace(key, original)

    return restored


def verify_placeholders_intact(text: str, placeholders: dict[str, str]) -> list[str]:
    """Return placeholder keys missing from `text` (empty list when all are intact)."""
    if not placeholders:
        return []

    found_keys = {f"[[MATH_{m.group(1)}]]" for m in _PLACEHOLDER_RE.finditer(text)}
    missing: list[str] = []
    for key in placeholders:
        if key in found_keys or key in text:
            continue
        missing.append(key)
    return missing
