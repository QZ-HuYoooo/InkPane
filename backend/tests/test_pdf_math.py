"""Unit tests for backend/services/pdf_math.py."""

from __future__ import annotations

from typing import Any

from backend.services.pdf_math import (
    clean_ligatures,
    dehyphenate_lines,
    reconstruct_block_text,
    reconstruct_formula_block,
)


def _span(
    text: str,
    x0: float = 0.0,
    y0: float = 10.0,
    x1: float | None = None,
    y1: float = 20.0,
    *,
    origin_y: float | None = None,
    size: float = 10.0,
    flags: int = 0,
    font: str = "TimesNewRoman",
) -> dict[str, Any]:
    if x1 is None:
        x1 = x0 + max(4.0, len(text) * size * 0.5)
    oy = y1 - 2.0 if origin_y is None else origin_y
    return {
        "bbox": (x0, y0, x1, y1),
        "origin": (x0, oy),
        "size": size,
        "flags": flags,
        "font": font,
        "text": text,
    }


def _dict_from_lines(lines: list[list[dict[str, Any]]], extra_blocks: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    blocks: list[dict[str, Any]] = [
        {"type": 0, "lines": [{"spans": spans} for spans in lines]},
    ]
    if extra_blocks:
        blocks.extend(extra_blocks)
    return {"blocks": blocks}


def test_clean_ligatures_and_special_whitespace() -> None:
    raw = "ef\ufb01cient \ufb02ow, o\ufb00er, o\ufb03ce, ba\ufb04e,\u00a0soft\u00adhyphen"
    assert clean_ligatures(raw) == "efficient flow, offer, office, baffle, softhyphen"


def test_dehyphenate_lines_rules() -> None:
    assert dehyphenate_lines(["inter-", "leaved"]) == "interleaved"
    assert dehyphenate_lines(["convex optimiza-", "tion problem"]) == "convex optimization problem"
    assert dehyphenate_lines(["multi-", "UAV network"]) == "multi-UAV network"
    assert dehyphenate_lines(["self-", "attention layer"]) == "self-attention layer"
    assert dehyphenate_lines(["non-", "convex loss"]) == "non-convex loss"
    assert dehyphenate_lines(["k-", "means clustering"]) == "k-means clustering"
    assert dehyphenate_lines(["end-to-", "end training"]) == "end-to-end training"
    assert dehyphenate_lines(["value-", "$x$"]) == "value-$x$"
    assert dehyphenate_lines(["first line", "", "  ", "second line"]) == "first line second line"
    assert dehyphenate_lines([]) == ""


def test_visual_line_clustering_and_stacked_sub_sup() -> None:
    # Superscript "(t)" and subscript "i" emitted in separate PyMuPDF lines at nearly the same x0
    raw = _dict_from_lines(
        [
            [
                _span("State ", x0=0, y0=10, x1=26, y1=20, origin_y=18),
                _span("q", x0=26, y0=10, x1=32, y1=20, origin_y=18, flags=2, font="CMMI10"),
                _span(" evolves.", x0=44, y0=10, x1=85, y1=20, origin_y=18),
            ],
            [_span("(t)", x0=32.5, y0=7, x1=43, y1=13, origin_y=12.5, size=6.5, flags=1, font="CMR7")],
            [_span("i", x0=32.8, y0=16, x1=37, y1=22, origin_y=21.5, size=6.5, font="CMMI7")],
        ]
    )
    assert reconstruct_block_text(raw, body_size=10.0) == "State $q_{i}^{(t)}$ evolves."


def test_drop_cap_joins_without_space() -> None:
    raw = _dict_from_lines(
        [
            [
                _span("M", x0=0, y0=10, x1=16, y1=34, origin_y=32, size=22.0),
                _span("OBILE ", x0=18, y0=10, x1=52, y1=20, origin_y=18, size=10.0),
                _span("systems", x0=52, y0=10, x1=90, y1=20, origin_y=18, size=10.0),
            ],
            [
                _span("operate reliably.", x0=18, y0=24, x1=90, y1=34, origin_y=32, size=10.0),
            ],
        ]
    )
    assert reconstruct_block_text(raw, body_size=10.0) == "MOBILE systems operate reliably."


def test_font_aware_math_and_symbol_mapping() -> None:
    raw = _dict_from_lines(
        [
            [
                _span("Let ", x0=0, y0=10, x1=18, y1=20, origin_y=18),
                _span("A", x0=19, y0=10, x1=26, y1=20, origin_y=18, font="ABCDEF+CMSY10"),
                _span("∈", x0=28, y0=10, x1=34, y1=20, origin_y=18, font="CMSY10"),
                _span("R", x0=36, y0=10, x1=43, y1=20, origin_y=18, font="MSBM10"),
                _span(" and ", x0=44, y0=10, x1=64, y1=20, origin_y=18),
                _span("x", x0=65, y0=10, x1=71, y1=20, origin_y=18, font="CMMIB10"),
                _span(" · ", x0=72, y0=10, x1=80, y1=20, origin_y=18, font="CMSY10"),
                _span("B", x0=81, y0=10, x1=88, y1=20, origin_y=18, font="CMBSY10"),
                _span(".", x0=88, y0=10, x1=91, y1=20, origin_y=18),
            ]
        ]
    )
    out = reconstruct_block_text(raw, body_size=10.0)
    assert out == r"Let $\mathcal{A} \in \mathbb{R}$ and $\boldsymbol{x} \cdot \boldsymbol{\mathcal{B}}$."


def test_elsevier_type1_math_fonts() -> None:
    raw = _dict_from_lines(
        [
            [
                _span("8", x0=0, y0=10, x1=7, y1=20, origin_y=18, font="XYZABC+AdvP4C4E74"),
                _span("x", x0=8, y0=10, x1=14, y1=20, origin_y=18, flags=2, font="Times-Italic"),
                _span("¼", x0=16, y0=10, x1=22, y1=20, origin_y=18, font="AdvP4C4E74"),
                _span("ð", x0=24, y0=10, x1=28, y1=20, origin_y=18, font="AdvP4C4E74"),
                _span("a", x0=28, y0=10, x1=33, y1=20, origin_y=18, flags=2),
                _span(";", x0=33, y0=10, x1=36, y1=20, origin_y=18, font="AdvP4C4E51"),
                _span(". . .", x0=38, y0=10, x1=52, y1=20, origin_y=18, font="AdvP4C4E59"),
                _span("Þ", x0=52, y0=10, x1=56, y1=20, origin_y=18, font="AdvP4C4E74"),
                _span("½", x0=58, y0=10, x1=62, y1=20, origin_y=18, font="AdvP4C4E74"),
                _span("1", x0=62, y0=10, x1=67, y1=20, origin_y=18),
                _span("\x02", x0=67, y0=10, x1=71, y1=20, origin_y=18, font="AdvP4C4E74"),
                _span("6", x0=73, y0=10, x1=79, y1=20, origin_y=18, font="AdvPSMSAM10"),
                _span("£", x0=81, y0=10, x1=87, y1=20, origin_y=18, font="AdvPSMPE1"),
                _span("–", x0=89, y0=10, x1=95, y1=20, origin_y=18, font="AdvPSMPi5"),
                _span("\\", x0=97, y0=10, x1=103, y1=20, origin_y=18, font="AdvP4C4E74"),
                _span("j", x0=105, y0=10, x1=109, y1=20, origin_y=18, font="AdvP4C4E74"),
                _span("X", x0=111, y0=10, x1=118, y1=20, origin_y=18, font="AdvP4C4E46"),
            ]
        ]
    )
    out = reconstruct_block_text(raw, body_size=10.0)
    for expected in (r"\forall", "=", "(", ",", r"\dots", ")", "[", "]", r"\le", r"\emptyset", r"\neq", r"\cap", "|", r"\sum"):
        assert expected in out
    assert "\x02" not in out


def test_unicode_greek_and_operators_and_control_char_stripping() -> None:
    raw = _dict_from_lines(
        [
            [
                _span("where α ≤ β and ∇f ≠ 0\x01 with A ⊆ B ∪ C.", x0=0, y0=10, x1=200, y1=20, origin_y=18),
            ]
        ]
    )
    out = reconstruct_block_text(raw, body_size=10.0)
    assert "\x01" not in out
    assert r"$\alpha \le \beta$" in out
    assert r"$\nabla f \neq 0$" in out
    assert r"$A \subseteq B \cup C$." in out
    assert out.startswith("where ")


def test_italic_prose_phrases_and_articles_not_wrapped_in_math() -> None:
    raw = _dict_from_lines(
        [
            [
                _span("We perform ", x0=0, y0=10, x1=48, y1=20, origin_y=18),
                _span("a", x0=49, y0=10, x1=54, y1=20, origin_y=18, flags=2, font="Times-Italic"),
                _span(" targeted repair", x0=54, y0=10, x1=115, y1=20, origin_y=18, flags=2, font="Times-Italic"),
                _span(" (", x0=116, y0=10, x1=120, y1=20, origin_y=18),
                _span("i.e.", x0=120, y0=10, x1=134, y1=20, origin_y=18, flags=2, font="Times-Italic"),
                _span(", see Smith ", x0=134, y0=10, x1=180, y1=20, origin_y=18),
                _span("et al.", x0=180, y0=10, x1=202, y1=20, origin_y=18, flags=2, font="Times-Italic"),
                _span(") with ", x0=202, y0=10, x1=228, y1=20, origin_y=18),
                _span("a", x0=229, y0=10, x1=234, y1=20, origin_y=18, flags=2, font="Times-Italic"),
                _span(" = 1.", x0=235, y0=10, x1=255, y1=20, origin_y=18),
            ]
        ]
    )
    out = reconstruct_block_text(raw, body_size=10.0)
    assert "a targeted repair" in out
    assert "i.e." in out
    assert "et al." in out
    assert "$targeted" not in out
    assert "$et" not in out
    assert "$a = 1$." in out


def test_footnote_superscripts_on_words_stay_plain_text() -> None:
    raw = _dict_from_lines(
        [
            [
                _span("Ghauri", x0=0, y0=10, x1=32, y1=20, origin_y=18),
                _span("a", x0=32.5, y0=7, x1=36, y1=13, origin_y=12, size=6.5, flags=1),
                _span(" proposed this method", x0=37, y0=10, x1=130, y1=20, origin_y=18),
                _span("1", x0=130.5, y0=7, x1=134, y1=13, origin_y=12, size=6.5, flags=1),
                _span(".", x0=134, y0=10, x1=137, y1=20, origin_y=18),
            ]
        ]
    )
    out = reconstruct_block_text(raw, body_size=10.0)
    assert "$" not in out
    assert "^{" not in out
    assert "Ghauri" in out
    assert "method" in out


def test_contiguous_math_bridging_and_parentheses() -> None:
    raw = _dict_from_lines(
        [
            [
                _span("Compute ", x0=0, y0=10, x1=38, y1=20, origin_y=18),
                _span("f", x0=39, y0=10, x1=43, y1=20, origin_y=18, flags=2),
                _span("(", x0=43.2, y0=10, x1=46, y1=20, origin_y=18),
                _span("x", x0=46.2, y0=10, x1=51, y1=20, origin_y=18, flags=2),
                _span(")", x0=51.2, y0=10, x1=54, y1=20, origin_y=18),
                _span(" (see ", x0=55, y0=10, x1=80, y1=20, origin_y=18),
                _span("y", x0=81, y0=10, x1=86, y1=20, origin_y=18, flags=2),
                _span(").", x0=86.2, y0=10, x1=92, y1=20, origin_y=18),
            ]
        ],
        extra_blocks=[{"type": 1, "bbox": (0, 0, 100, 100)}],
    )
    out = reconstruct_block_text(raw, body_size=10.0)
    assert out == "Compute $f(x)$ (see $y$)."


def test_reconstruct_formula_block_simple_with_tag() -> None:
    raw = _dict_from_lines(
        [
            [
                _span("E", x0=10, y0=10, x1=18, y1=20, origin_y=18, flags=2),
                _span(" = ", x0=19, y0=10, x1=30, y1=20, origin_y=18),
                _span("m", x0=31, y0=10, x1=39, y1=20, origin_y=18, flags=2),
                _span("c", x0=39.5, y0=10, x1=45, y1=20, origin_y=18, flags=2),
                _span("2", x0=45.5, y0=7, x1=50, y1=13, origin_y=12, size=6.5, flags=1),
                _span("(12a)", x0=200, y0=10, x1=225, y1=20, origin_y=18),
            ]
        ]
    )
    latex, needs_image = reconstruct_formula_block(raw, body_size=10.0)
    assert latex == r"$$E = mc^{2} \tag{12a}$$"
    assert needs_image is False


def test_reconstruct_formula_block_needs_image_triggers() -> None:
    # 1. Complex extension font (CMEX)
    cmex = _dict_from_lines([[_span("∑", x0=0, y0=10, x1=12, y1=22, origin_y=20, font="ABCDEF+CMEX10")]])
    _, needs_img = reconstruct_formula_block(cmex, body_size=10.0)
    assert needs_img is True

    # 2. AdvP4C4E46
    adv = _dict_from_lines([[_span("X", x0=0, y0=10, x1=12, y1=22, origin_y=20, font="AdvP4C4E46")]])
    latex_adv, needs_img_adv = reconstruct_formula_block(adv, body_size=10.0)
    assert r"\sum" in latex_adv and needs_img_adv is True

    # 3. Unmapped control char vs mapped AdvP4C4E74 \x02
    ctrl = _dict_from_lines([[_span("x\x03y", x0=0, y0=10, x1=20, y1=20, origin_y=18)]])
    assert reconstruct_formula_block(ctrl, body_size=10.0)[1] is True
    mapped_ctrl = _dict_from_lines([[_span("½x\x02", x0=0, y0=10, x1=20, y1=20, origin_y=18, font="AdvP4C4E74")]])
    latex_mc, needs_img_mc = reconstruct_formula_block(mapped_ctrl, body_size=10.0)
    assert latex_mc == "$$[x]$$" and needs_img_mc is False

    # 4. Tall bracket glyph
    tall = _dict_from_lines([[_span("⎡x⎤", x0=0, y0=10, x1=20, y1=22, origin_y=20)]])
    assert reconstruct_formula_block(tall, body_size=10.0)[1] is True

    # 5. Multi-line stacked fraction (>= 2 visual lines)
    frac = _dict_from_lines(
        [
            [_span("a + b", x0=10, y0=10, x1=40, y1=19, origin_y=17)],
            [_span("c + d", x0=10, y0=24, x1=40, y1=33, origin_y=31)],
        ]
    )
    assert reconstruct_formula_block(frac, body_size=10.0)[1] is True

    # 6. Tall bounding box (> body_size * 2.5)
    tall_box = _dict_from_lines([[_span("x", x0=10, y0=10, x1=20, y1=40, origin_y=35, size=26.0)]])
    assert reconstruct_formula_block(tall_box, body_size=10.0)[1] is True

    # 7. Empty block
    assert reconstruct_formula_block({"blocks": []}, body_size=10.0) == ("", False)
