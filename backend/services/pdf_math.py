"""Math-aware PyMuPDF span reconstruction for academic PDFs."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

_LIGATURE_TABLE = str.maketrans({"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl", "\u00a0": " ", "\u00ad": ""})
_KEEP_HYPHEN_PREFIXES = frozenset({"co", "non", "self", "semi", "anti", "multi", "cross", "real", "high", "low", "well", "mid", "two", "one", "full", "half", "zero"})

_UNICODE_MATH: dict[str, str] = {
    **{k: rf"\{v}" for k, v in (p.split(":") for p in (
        "α:alpha β:beta γ:gamma δ:delta ε:epsilon ϵ:varepsilon ζ:zeta η:eta θ:theta ϑ:vartheta "
        "ι:iota κ:kappa λ:lambda μ:mu ν:nu ξ:xi π:pi ϖ:varpi ρ:rho ϱ:varrho σ:sigma ς:varsigma "
        "τ:tau υ:upsilon φ:phi ϕ:varphi χ:chi ψ:psi ω:omega Γ:Gamma Δ:Delta Θ:Theta Λ:Lambda "
        "Ξ:Xi Π:Pi Σ:Sigma Υ:Upsilon Φ:Phi Ψ:Psi Ω:Omega ∈:in ∉:notin ≤:le ≥:ge ⪯:preceq "
        "⪰:succeq ≠:neq ≈:approx ≜:triangleq ×:times ·:cdot ±:pm ∀:forall ∃:exists ∑:sum "
        "∏:prod ∫:int ∞:infty →:to ⇒:Rightarrow ⊆:subseteq ⊂:subset ∪:cup ∩:cap ∅:emptyset "
        "⊥:perp ∇:nabla ∂:partial ⟨:langle ⟩:rangle"
    ).split())},
    "∥": r"\|", "⊺": r"\top", "∗": "*", "−": "-",
}
_ELSEVIER_MAPS: dict[str, dict[str, str]] = {
    "AdvP4C4E74": {"¼": "=", "½": "[", "\x02": "]", "ð": "(", "Þ": ")", "j": "|", "\\": r"\cap", "8": r"\forall"},
    "AdvP4C4E51": {";": ",", ":": "."}, "AdvP4C4E59": {":": ":"}, "AdvPSMSAM10": {"6": r"\le"},
    "AdvPSMPE1": {"£": r"\emptyset"}, "AdvPSMPi5": {"–": r"\neq"}, "AdvP4C4E46": {"X": r"\sum"},
}
_MATH_FONTS = ("CMMI", "RMTMI", "MTSYN", "MSAM", "CMSY", "CMBSY", "EUFM", "BBOLD", "MSBM", "DSROM", "CMMIB", "Symbol", "CambriaMath", "STIX")
_COMPLEX_FONTS = ("CMEX", "MTEX", "AdvP4C4E46")
_TALL_BRACKETS = frozenset("⎡⎢⎣⎤⎥⎦⎧⎨⎩⎪⎫⎬⎭⎛⎜⎝⎞⎟⎠")

_SUBSET_RE = re.compile(r"^[A-Z]{6}\+")
_ITALIC_FONT_RE = re.compile(r"(?:Italic|Oblique|Slant|CMTI|-I$)", re.IGNORECASE)
_LATEX_CMD_RE = re.compile(r"\\(?:[A-Za-z]+|\|)")
_BRIDGE_RE = re.compile(r"^[=+\-<>,()\[\]|:0-9./\s]+$")
_MATH_OP_RE = re.compile(r"^[=+\-<>|:/]|^\\(?:in|notin|le|ge|neq|approx|to|Rightarrow|subseteq|subset|cup|cap|cdot|times|pm|preceq|succeq|triangleq|nabla|partial|forall|exists|sum|prod|int)")
_EQ_NUM_RE = re.compile(r"\s*\((\d+(?:\.\d+)*[a-zA-Z]?)\)\s*$")
_FOOTNOTE_SUP_RE = re.compile(r"^(?:\d+(?:[,–-]\d+)*|[a-zA-Z]{1,2}|[*†‡§]+)$")
_TRAILING_CMD_RE = re.compile(r"\\[A-Za-z]+$")
_PROSE_STOPWORDS = frozenset({"and", "or", "the", "where", "with", "for", "of", "in", "is", "are", "be", "let", "then", "from", "to", "by", "as", "that", "this"})


@dataclass
class _Span:
    x0: float; y0: float; x1: float; y1: float; origin_y: float; size: float; flags: int; font: str; text: str

    @property
    def y_center(self) -> float:
        return (self.y0 + self.y1) * 0.5


@dataclass
class _Token:
    text: str; is_math: bool; space_before: bool; space_after: bool
    role: str = "normal"; is_italic_article: bool = False; is_math_font: bool = False


def clean_ligatures(text: str) -> str:
    """Normalize common PDF ligatures, non-breaking spaces, and soft hyphens."""
    return text.translate(_LIGATURE_TABLE)


def dehyphenate_lines(lines: list[str]) -> str:
    """Join wrapped lines, removing soft end-of-line word hyphens cleanly."""
    cleaned = [line.strip() for line in lines if line and line.strip()]
    if not cleaned:
        return ""
    acc = cleaned[0]
    for nxt in cleaned[1:]:
        if acc.endswith("-") and len(acc) >= 2 and acc[-2].isalpha():
            last_word = acc.rsplit(None, 1)[-1][:-1]
            keep = ("-" in last_word or len(last_word) < 2 or last_word.lower() in _KEEP_HYPHEN_PREFIXES or not (nxt[0].isascii() and nxt[0].islower()))
            acc = f"{acc}{nxt}" if keep else f"{acc[:-1]}{nxt}"
        else:
            acc = f"{acc} {nxt}"
    return acc


def _weighted_median(pairs: list[tuple[float, int]], default: float) -> float:
    if not pairs:
        return default
    ordered = sorted(pairs, key=lambda p: p[0])
    half, running = sum(w for _, w in ordered) / 2.0, 0.0
    for val, weight in ordered:
        running += weight
        if running >= half:
            return val
    return ordered[-1][0]


def _extract_spans(raw_dict: dict[str, Any]) -> list[_Span]:
    spans: list[_Span] = []
    for block in raw_dict.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            for sp in line.get("spans", []):
                text = sp.get("text", "")
                if not text or not text.strip(" \t\r\n"):
                    continue
                x0, y0, x1, y1 = (float(v) for v in sp.get("bbox", (0, 0, 0, 0))[:4])
                origin = sp.get("origin")
                spans.append(_Span(x0, y0, x1, y1, float(origin[1]) if origin and len(origin) >= 2 else y1, float(sp.get("size", 10.0)), int(sp.get("flags", 0)), str(sp.get("font", "")), text))
    return spans


def _cluster_visual_lines(spans: list[_Span], body_size: float) -> list[list[_Span]]:
    normal = [s for s in spans if body_size * 0.8 <= s.size < body_size * 1.5]
    extras = [s for s in spans if not (body_size * 0.8 <= s.size < body_size * 1.5)]
    clusters: list[list[_Span]] = []
    for sp in sorted(normal, key=lambda s: (s.y_center, s.origin_y, s.x0)):
        best_idx, best_dist = -1, float("inf")
        for idx, cl in enumerate(clusters):
            base_y = _weighted_median([(c.origin_y, max(1, len(c.text.strip()))) for c in cl], cl[0].origin_y)
            dist = abs(sp.origin_y - base_y)
            if dist <= body_size * 0.45 and dist < best_dist:
                best_idx, best_dist = idx, dist
        (clusters[best_idx].append(sp) if best_idx >= 0 else clusters.append([sp]))
    for sp in sorted(extras, key=lambda s: (s.y_center, s.origin_y, s.x0)):
        best_idx, best_dist = -1, float("inf")
        for idx, cl in enumerate(clusters):
            core = [c for c in cl if body_size * 0.8 <= c.size < body_size * 1.5] or cl
            base_y = _weighted_median([(c.origin_y, max(1, len(c.text.strip()))) for c in core], core[0].origin_y)
            cy0, cy1 = min(c.y0 for c in core), max(c.y1 for c in core)
            overlap = min(sp.y1, cy1) - max(sp.y0, cy0)
            dist = abs(sp.y0 - cy0) if sp.size >= body_size * 1.5 else abs(sp.origin_y - base_y)
            if (overlap > 0.0 or dist <= body_size * 0.65) and dist < best_dist:
                best_idx, best_dist = idx, dist
        (clusters[best_idx].append(sp) if best_idx >= 0 else clusters.append([sp]))
    clusters.sort(key=lambda cl: min(c.y0 for c in cl))
    for cl in clusters:
        cl.sort(key=lambda s: (s.x0, s.y0))
    return clusters


def _map_chars(text: str, cmap: dict[str, str], strip_ctrl: bool = False) -> tuple[str, bool]:
    out, has_ctrl = [], False
    for idx, ch in enumerate(text):
        if ch in cmap:
            repl = cmap[ch]; out.append(repl)
            if repl.startswith("\\") and idx + 1 < len(text) and text[idx + 1].isalpha():
                out.append(" ")
        elif strip_ctrl and ord(ch) < 32:
            has_ctrl = has_ctrl or (ch not in ("\n", "\r", "\t"))
        else:
            out.append(ch)
    return "".join(out), has_ctrl


def _map_span_text(span: _Span) -> tuple[str, bool, bool]:
    font, raw, is_mf = _SUBSET_RE.sub("", span.font or ""), clean_ligatures(span.text), False
    if font.startswith("AdvP4C4E59"):
        raw, is_mf = raw.replace(". . .", r"\dots"), True
    for prefix, cmap in _ELSEVIER_MAPS.items():
        if font.startswith(prefix):
            raw, is_mf = _map_chars(raw, cmap)[0], True; break
    if font.startswith("CMBSY"):
        raw, is_mf = "".join(rf"\boldsymbol{{\mathcal{{{c}}}}}" if "A" <= c <= "Z" else c for c in raw), True
    elif font.startswith(("CMSY", "EUFM")):
        raw, is_mf = "".join(rf"\mathcal{{{c}}}" if "A" <= c <= "Z" else c for c in raw), True
    elif font.startswith(("BBOLD", "MSBM", "DSROM")):
        raw, is_mf = "".join(rf"\mathbb{{{c}}}" if "A" <= c <= "Z" else c for c in raw), True
    elif font.startswith("CMMIB"):
        raw, is_mf = re.sub(r"[A-Za-z]+", lambda m: rf"\boldsymbol{{{m.group(0)}}}", raw), True
    elif font.startswith(_MATH_FONTS):
        is_mf = True
    mapped, has_ctrl = _map_chars(raw.replace("\u0338=", "≠").replace("\u0338 =", "≠"), _UNICODE_MATH, strip_ctrl=True)
    return mapped, is_mf, has_ctrl


def _attach_scripts(tokens: list[_Token], formula_mode: bool) -> list[_Token]:
    merged: list[_Token] = []
    i = 0
    while i < len(tokens):
        if tokens[i].role in ("sup", "sub") and merged:
            prev, subs, sups, fn_sup = merged[-1], [], [], True
            while i < len(tokens) and tokens[i].role in ("sup", "sub"):
                cur = tokens[i]; i += 1
                if cur.role == "sub":
                    subs.append(cur.text); fn_sup = False
                else:
                    sups.append(cur.text)
                    fn_sup = fn_sup and not cur.is_math_font and bool(_FOOTNOTE_SUP_RE.match(cur.text))
            if not formula_mode and not prev.is_math and fn_sup and re.search(r"[A-Za-z]{2,}$", prev.text):
                prev.text += "".join(sups); continue
            if not formula_mode and not prev.is_math and prev.text.strip(".,;:").lower() in _PROSE_STOPWORDS:
                script_txt = (f"_{{{''.join(subs)}}}" if subs else "") + (f"^{{{''.join(sups)}}}" if sups else "")
                merged.append(_Token(script_txt, True, True, False)); continue
            if sups == ["\u00af"] and not subs and len(prev.text) == 1 and prev.text.isalpha():
                prev.text = rf"\bar{{{prev.text}}}"; prev.is_math = True; continue
            if sups == ["\u02c6"] and not subs and (len(prev.text) == 1 and prev.text.isalpha() or prev.text.startswith("\\")):
                prev.text = rf"\hat{{{prev.text}}}"; prev.is_math = True; continue
            sub_s = "".join(subs).lstrip("_")
            sup_s = "".join(sups).lstrip("^")
            prev.text += (f"_{{{sub_s}}}" if sub_s else "") + (f"^{{{sup_s}}}" if sup_s else "")
            prev.is_math = True; continue
        merged.append(tokens[i]); i += 1
    return merged


def _build_line_tokens(line: list[_Span], body_size: float, is_first: bool, formula_mode: bool) -> list[_Token]:
    normal = [s for s in line if body_size * 0.85 <= s.size < body_size * 1.5] or line
    base_size = _weighted_median([(s.size, max(1, len(s.text.strip()))) for s in normal], body_size)
    base_yc = _weighted_median([(s.y_center, max(1, len(s.text.strip()))) for s in normal], normal[0].y_center)
    tokens: list[_Token] = []
    prev_sp: _Span | None = None
    for idx, sp in enumerate(line):
        mapped, is_mf, _ = _map_span_text(sp)
        stripped = mapped.strip()
        if not stripped:
            continue
        lead_sp, trail_sp = mapped[0].isspace(), mapped[-1].isspace()
        sp_before = prev_sp is not None and (lead_sp or prev_sp.text[-1].isspace() or (sp.x0 - prev_sp.x1) >= base_size * 0.18)
        if not formula_mode and is_first and idx == 1 and tokens and prev_sp is not None and prev_sp.size >= body_size * 1.6 and len(tokens[0].text) == 1 and tokens[0].text.isupper() and tokens[0].text.isascii():
            tokens[0].text += stripped; tokens[0].space_after = trail_sp; prev_sp = sp; continue
        is_sub = sp.size < base_size * 0.88 and sp.y_center > base_yc + base_size * 0.05
        is_sup = (not is_sub) and ((bool(sp.flags & 1) and (sp.size < base_size * 0.95 or sp.y_center < base_yc - base_size * 0.08)) or (sp.size < base_size * 0.88 and sp.y_center < base_yc - base_size * 0.10))
        role = "sub" if is_sub else ("sup" if is_sup else "normal")
        has_cmd = bool(_LATEX_CMD_RE.search(stripped))
        if not formula_mode and not is_mf and role == "normal" and has_cmd and " " in stripped:
            parts = stripped.split()
            for p_i, part in enumerate(parts):
                tokens.append(_Token(part, bool(_LATEX_CMD_RE.search(part)), sp_before if p_i == 0 else True, trail_sp if p_i == len(parts) - 1 else True))
            prev_sp = sp; continue
        is_italic = bool(sp.flags & 2) or bool(_ITALIC_FONT_RE.search(_SUBSET_RE.sub("", sp.font or "")))
        single_it = is_italic and len(stripped) == 1 and stripped.isascii() and stripped.isalpha()
        is_art = single_it and stripped in ("a", "A", "I")
        tokens.append(_Token(stripped, formula_mode or is_mf or has_cmd or (single_it and not is_art), sp_before, trail_sp, role, is_art, is_mf))
        prev_sp = sp
    return _attach_scripts(tokens, formula_mode)


def _render_prose_line(tokens: list[_Token]) -> str:
    for idx, tok in enumerate(tokens):
        nxt, prv = (tokens[idx + 1] if idx + 1 < len(tokens) else None), (tokens[idx - 1] if idx > 0 else None)
        core = tok.text.rstrip(".,;:")
        is_var = len(core) == 1 and core.isascii() and core.isalpha()
        if tok.is_italic_article and ((nxt and (nxt.is_math or _MATH_OP_RE.match(nxt.text))) or (prv and _MATH_OP_RE.match(prv.text))):
            tok.is_math = True
        elif not tok.is_math and is_var and ((prv and _MATH_OP_RE.match(prv.text)) or (nxt and _MATH_OP_RE.match(nxt.text) and core not in ("a", "I"))):
            tok.is_math = True
    parts, i, n = [], 0, len(tokens)
    while i < n:
        if not tokens[i].is_math:
            if parts and tokens[i].space_before and not parts[-1].endswith(" "):
                parts.append(" ")
            parts.append(tokens[i].text); i += 1; continue
        start = end = i; j = i + 1
        while j < n and (tokens[j].is_math or _BRIDGE_RE.match(tokens[j].text)):
            if tokens[j].is_math:
                end = j
            j += 1
        k = end + 1
        while k < j and tokens[k].text not in (".", ",", ";", ":"):
            head = tokens[k].text[0]
            if head in (")", "]") and "".join(t.text for t in tokens[start:k]).count("(" if head == ")" else "[") <= "".join(t.text for t in tokens[start:k]).count(head):
                break
            end = k; k += 1
        chunks: list[str] = []
        for idx in range(start, end + 1):
            t = tokens[idx]
            piece = t.text.replace("$", "")
            need_cmd_sp = bool(chunks and piece and piece[0].isalpha() and _TRAILING_CMD_RE.search(chunks[-1]))
            if chunks and (need_cmd_sp or (t.space_before and not piece.startswith((")", "]", ",", ";", ":")) and not chunks[-1].endswith(("(", "[")))):
                chunks.append(" ")
            chunks.append(piece)
        inner, trail = "".join(chunks).strip(), ""
        while inner and inner[-1] in (".", ",", ";"):
            trail, inner = inner[-1] + trail, inner[:-1].rstrip()
        if inner:
            parts.append((" " if parts and tokens[start].space_before and not parts[-1].endswith((" ", "(", "[", "{")) else "") + f"${inner}${trail}")
        elif trail:
            parts.append(trail)
        i = end + 1
    return re.sub(r"\s{2,}", " ", "".join(parts)).strip()


def _clean_combining_neq(text: str) -> str:
    text = re.sub(r"\u0338\s*=", r" \\neq ", text).replace("\u0338", "")
    text = re.sub(r"\u02c6\s*(\\[A-Za-z]+|[A-Za-z])", r"\\hat{\1}", text)
    text = re.sub(r"([A-Za-z])\s*\u02c6", r"\\hat{\1}", text)
    text = re.sub(r"\u00af\s*(\\[A-Za-z]+|[A-Za-z])", r"\\bar{\1}", text)
    text = re.sub(r"([A-Za-z])\s*\u00af", r"\\bar{\1}", text)
    return text.replace("\u02c6", "").replace("\u00af", "")


def reconstruct_block_text(raw_dict: dict[str, Any], body_size: float) -> str:
    """Reconstruct math-aware inline text from a PyMuPDF get_text('dict') block."""
    spans = _extract_spans(raw_dict)
    if not spans:
        return ""
    return _clean_combining_neq(dehyphenate_lines([_render_prose_line(_build_line_tokens(cl, body_size, i == 0, False)) for i, cl in enumerate(_cluster_visual_lines(spans, body_size))]))


def _has_vertical_stack(spans: list[_Span], body_size: float) -> bool:
    main = [s for s in spans if s.size >= body_size * 0.55]
    return any(
        (a.size >= body_size * 0.85 or b.size >= body_size * 0.85)
        and min(a.x1, b.x1) - max(a.x0, b.x0) > 5.0
        and abs(a.y_center - b.y_center) > body_size * 0.62
        for i, a in enumerate(main)
        for b in main[i + 1 :]
    )


def reconstruct_formula_block(raw_dict: dict[str, Any], body_size: float) -> tuple[str, bool]:
    """Reconstruct a display formula block as ($$...$$, needs_image)."""
    spans = _extract_spans(raw_dict)
    if not spans:
        return ("", False)
    needs_image = any(_SUBSET_RE.sub("", sp.font or "").startswith(_COMPLEX_FONTS) or any(c in _TALL_BRACKETS for c in sp.text) or _map_span_text(sp)[2] for sp in spans)
    clusters = _cluster_visual_lines(spans, body_size)
    needs_image = needs_image or len(clusters) >= 2 or (max(s.y1 for s in spans) - min(s.y0 for s in spans)) > body_size * 2.1 or _has_vertical_stack(spans, body_size)
    lines = []
    for i, cl in enumerate(clusters):
        out: list[str] = []
        for t in _build_line_tokens(cl, body_size, i == 0, True):
            piece = t.text.replace("$", "")
            if out and ((piece and piece[0].isalpha() and _TRAILING_CMD_RE.search(out[-1])) or t.space_before):
                out.append(" ")
            out.append(piece)
        lines.append(re.sub(r"\s{2,}", " ", "".join(out)).strip())
    body = _clean_combining_neq(" ".join(line for line in lines if line).strip())
    if not body:
        return ("", needs_image)
    eq_match = _EQ_NUM_RE.search(body)
    body = f"{body[:eq_match.start()].strip()} \\tag{{{eq_match.group(1)}}}".strip() if eq_match else body
    return (f"$${body}$$", needs_image)
