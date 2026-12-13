"""Unit tests for LaTeX math masking, unmasking, and placeholder integrity."""

from __future__ import annotations

import pytest

from backend.services.math_masker import (
    MaskedText,
    mask_math,
    unmask_math,
    verify_placeholders_intact,
)


def test_inline_dollar_subscripts_and_superscripts() -> None:
    text = (
        "Given state $u_t$, the rollout error "
        r"$\|u_{t+1} - \hat{u}_{t+1}\|_{L^2}$ remains bounded."
    )
    masked = mask_math(text)

    assert isinstance(masked, MaskedText)
    assert masked.masked_text == (
        "Given state [[MATH_0]], the rollout error [[MATH_1]] remains bounded."
    )
    assert masked.placeholders == {
        "[[MATH_0]]": "$u_t$",
        "[[MATH_1]]": r"$\|u_{t+1} - \hat{u}_{t+1}\|_{L^2}$",
    }
    assert unmask_math(masked.masked_text, masked.placeholders) == text


def test_display_double_dollar_single_and_multiline() -> None:
    single = r"We define $$E(u) = \frac{1}{2}\int_\Omega |\nabla u|^2\,dx$$ on the domain."
    m_single = mask_math(single)
    assert m_single.masked_text == "We define [[MATH_0]] on the domain."
    assert m_single.placeholders["[[MATH_0]]"] == r"$$E(u) = \frac{1}{2}\int_\Omega |\nabla u|^2\,dx$$"
    assert unmask_math(m_single.masked_text, m_single.placeholders) == single

    multiline = (
        "The operator satisfies:\n"
        "$$\n"
        r"\partial_t u + (u \cdot \nabla) u = \nu \Delta u," + "\n"
        r"\quad \nabla \cdot u = 0" + "\n"
        "$$\n"
        "for all $t > 0$."
    )
    m_multi = mask_math(multiline)
    assert m_multi.masked_text == "The operator satisfies:\n[[MATH_0]]\nfor all [[MATH_1]]."
    assert len(m_multi.placeholders) == 2
    assert unmask_math(m_multi.masked_text, m_multi.placeholders) == multiline


def test_latex_paren_and_bracket_delimiters() -> None:
    text = (
        r"Inline \(\alpha + \beta = 1\) and display:" + "\n"
        r"\[\sum_{i=1}^{N} x_i^2 \le C\]"
    )
    masked = mask_math(text)

    assert masked.masked_text == "Inline [[MATH_0]] and display:\n[[MATH_1]]"
    assert masked.placeholders == {
        "[[MATH_0]]": r"\(\alpha + \beta = 1\)",
        "[[MATH_1]]": r"\[\sum_{i=1}^{N} x_i^2 \le C\]",
    }
    assert unmask_math(masked.masked_text, masked.placeholders) == text


def test_greek_letters_and_unicode_greek_inside_math() -> None:
    text = (
        r"For $\alpha \in (0, 1]$ on $\Omega \subset \mathbb{R}^2$, "
        r"eigenvalues $\lambda_k > 0$ and $\rho(M_\theta) \le 1 - \epsilon$, "
        r"with Unicode $\Psi_t = \Omega_0$ and $α + β$."
    )
    masked = mask_math(text)

    assert len(masked.placeholders) == 6
    assert masked.placeholders["[[MATH_0]]"] == r"$\alpha \in (0, 1]$"
    assert masked.placeholders["[[MATH_1]]"] == r"$\Omega \subset \mathbb{R}^2$"
    assert masked.placeholders["[[MATH_2]]"] == r"$\lambda_k > 0$"
    assert masked.placeholders["[[MATH_3]]"] == r"$\rho(M_\theta) \le 1 - \epsilon$"
    assert masked.placeholders["[[MATH_4]]"] == r"$\Psi_t = \Omega_0$"
    assert masked.placeholders["[[MATH_5]]"] == "$α + β$"
    assert unmask_math(masked.masked_text, masked.placeholders) == text


def test_deeply_nested_braces_in_display_math() -> None:
    formula = (
        r"$$\mathcal{A}_{\text{SSA}}(\hat{u}) = "
        r"\sum_{k \in \mathcal{S}_\alpha} "
        r"\mathrm{softmax}\!\left(\frac{q_k^\top v_k}{\sqrt{d}}\right) "
        r"e^{-\lambda_k \Delta t}\, \hat{u}_k$$"
    )
    text = f"Equation: {formula} completes the update."
    masked = mask_math(text)

    assert masked.masked_text == "Equation: [[MATH_0]] completes the update."
    assert masked.placeholders == {"[[MATH_0]]": formula}
    assert unmask_math(masked.masked_text, masked.placeholders) == text


def test_escaped_dollars_and_currency_vs_numeric_math() -> None:
    currency_text = "The GPU costs $500 and the dataset is $100."
    m_currency = mask_math(currency_text)
    assert m_currency.masked_text == currency_text
    assert m_currency.placeholders == {}

    range_text = "Budget is $50-$100 (or \\$200 total), with $4\\times$ speedup and $H = 200$."
    m_range = mask_math(range_text)
    assert m_range.masked_text == (
        "Budget is $50-$100 (or \\$200 total), with [[MATH_0]] speedup and [[MATH_1]]."
    )
    assert m_range.placeholders == {
        "[[MATH_0]]": r"$4\times$",
        "[[MATH_1]]": "$H = 200$",
    }
    assert unmask_math(m_range.masked_text, m_range.placeholders) == range_text

    numeric_math = r"We test $1 - \epsilon$, $2\pi$, and $0$ with price \$50."
    m_num = mask_math(numeric_math)
    assert m_num.masked_text == "We test [[MATH_0]], [[MATH_1]], and [[MATH_2]] with price \\$50."
    assert unmask_math(m_num.masked_text, m_num.placeholders) == numeric_math


def test_currency_followed_by_valid_inline_math() -> None:
    text = "It costs $50 and $x_t$ is updated at step $t$."
    masked = mask_math(text)

    assert masked.masked_text == "It costs $50 and [[MATH_0]] is updated at step [[MATH_1]]."
    assert masked.placeholders == {
        "[[MATH_0]]": "$x_t$",
        "[[MATH_1]]": "$t$",
    }
    assert unmask_math(masked.masked_text, masked.placeholders) == text


def test_inline_math_does_not_span_blank_line() -> None:
    text = "Unclosed $a + b\n\nNext paragraph has $c$."
    masked = mask_math(text)

    assert masked.masked_text == "Unclosed $a + b\n\nNext paragraph has [[MATH_0]]."
    assert masked.placeholders == {"[[MATH_0]]": "$c$"}


@pytest.mark.parametrize(
    "drifted_translation",
    [
        "对于 [[MATH_0]]，误差 [[MATH_1]] 收敛。",
        "对于 [[ MATH_0 ]]，误差 [[ math_1 ]] 收敛。",
        "对于 【【MATH_0】】，误差 ［［MATH_1］］ 收敛。",
        "对于 [ [ MATH 0 ] ]，误差 【【 MATH-1 】】 收敛。",
    ],
)
def test_chinese_translation_round_trip_and_tolerant_unmasking(
    drifted_translation: str,
) -> None:
    source = r"For $\alpha \in (0, 1]$, the error $\|u_{t+1} - \hat{u}_{t+1}\|_{L^2}$ converges."
    masked = mask_math(source)

    assert verify_placeholders_intact(drifted_translation, masked.placeholders) == []
    restored = unmask_math(drifted_translation, masked.placeholders)
    assert restored == (
        r"对于 $\alpha \in (0, 1]$，误差 $\|u_{t+1} - \hat{u}_{t+1}\|_{L^2}$ 收敛。"
    )


def test_verify_placeholders_intact_detects_missing() -> None:
    source = r"Given $a$, $b$, and $\frac{c}{d}$."
    masked = mask_math(source)

    assert verify_placeholders_intact("给定 [[MATH_0]]、[[MATH_1]] 和 [[MATH_2]]。", masked.placeholders) == []
    assert verify_placeholders_intact("给定 [[MATH_0]] 和 [[MATH_2]]。", masked.placeholders) == ["[[MATH_1]]"]
    assert verify_placeholders_intact("公式全部丢失。", masked.placeholders) == [
        "[[MATH_0]]",
        "[[MATH_1]]",
        "[[MATH_2]]",
    ]
