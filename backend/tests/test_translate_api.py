"""Tests for /api/translate/block and /api/translate/word endpoints."""

from __future__ import annotations

import sqlite3
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient

from backend.main import app
from backend.tests.conftest import SAMPLE_PAPER_ID, seed_sample_paper


def _make_fake_completion(content: str) -> SimpleNamespace:
    return SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
    )


def _create_temp_ecdict(db_path: Path) -> None:
    with sqlite3.connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE stardict (
                id INTEGER PRIMARY KEY,
                word TEXT NOT NULL,
                phonetic TEXT,
                definition TEXT,
                translation TEXT,
                pos TEXT,
                exchange TEXT
            )
            """
        )
        conn.execute(
            """
            INSERT INTO stardict (word, phonetic, definition, translation, pos, exchange)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                "heterogeneous",
                "ˌhetərəˈdʒiːniəs",
                "consisting of dissimilar elements",
                "adj. 异构的；由不同成分组成的",
                "a:100",
                "",
            ),
        )
        conn.commit()


def test_translate_block_cache_hit_and_skip_non_prose(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "")
    seed_sample_paper(tmp_path)

    with TestClient(app) as client:
        cached_resp = client.post(
            "/api/translate/block",
            json={"paper_id": SAMPLE_PAPER_ID, "block_id": "p1_b2"},
        )
        assert cached_resp.status_code == 200
        body = cached_resp.json()
        assert body["cached"] is True
        assert body["skipped"] is False
        assert body["source"] == "cache"
        assert "$\\Omega \\subset \\mathbb{R}^2$" in body["translated_text"]

        for block_id in ("p1_b4", "p2_b4", "p3_b3"):
            skip_resp = client.post(
                "/api/translate/block",
                json={"paper_id": SAMPLE_PAPER_ID, "block_id": block_id},
            )
            assert skip_resp.status_code == 200
            skip_body = skip_resp.json()
            assert skip_body["skipped"] is True
            assert skip_body["source"] == "skipped"


def test_translate_block_unconfigured_llm_returns_503(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "")
    seed_sample_paper(tmp_path)

    with TestClient(app) as client:
        resp = client.post(
            "/api/translate/block",
            json={"paper_id": SAMPLE_PAPER_ID, "block_id": "p1_b3"},
        )
        assert resp.status_code == 503
        assert resp.json()["detail"]["code"] == "llm_not_configured"


def test_translate_block_formula_safe_llm_and_caches_result(
    tmp_path, monkeypatch
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "sk-test-key")
    seed_sample_paper(tmp_path)

    captured_messages: list[dict[str, str]] = []

    class FakeCompletions:
        def create(self, **kwargs):
            captured_messages.extend(kwargs["messages"])
            return _make_fake_completion(
                "与在所有低频索引 [[MATH_0]] 上使用稠密权重的标准 FNO 不同，"
                "SSA 使用学习到的阻尼因子 [[MATH_2]] 对每个傅里叶系数 [[MATH_1]] 打分。"
            )

    fake_client = SimpleNamespace(chat=SimpleNamespace(completions=FakeCompletions()))
    monkeypatch.setattr(
        "backend.services.translator._build_client",
        lambda _cfg: fake_client,
    )

    with TestClient(app) as client:
        first = client.post(
            "/api/translate/block",
            json={"paper_id": SAMPLE_PAPER_ID, "block_id": "p1_b3"},
        )
        assert first.status_code == 200
        first_body = first.json()
        assert first_body["cached"] is False
        assert first_body["source"] == "llm"
        # All 3 inline LaTeX formulas from p1_b3 must survive verbatim.
        assert "$k \\le k_{\\max}$" in first_body["translated_text"]
        assert "$\\hat{u}_k$" in first_body["translated_text"]
        assert "$\\lambda_k > 0$" in first_body["translated_text"]
        # Glossary context must be included in system prompt.
        assert any("FNO" in msg["content"] for msg in captured_messages)

        # Second call hits SQLite cache without invoking LLM again.
        second = client.post(
            "/api/translate/block",
            json={"paper_id": SAMPLE_PAPER_ID, "block_id": "p1_b3"},
        )
        assert second.status_code == 200
        assert second.json()["cached"] is True
        assert second.json()["source"] == "cache"
        assert second.json()["translated_text"] == first_body["translated_text"]


def test_translate_word_builtin_ecdict_fallback_and_llm(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "")
    monkeypatch.delenv("ECDICT_DB_PATH", raising=False)

    with TestClient(app) as client:
        # Built-in academic dict works out of the box without ecdict.db or LLM_API_KEY
        builtin_resp = client.get("/api/translate/word", params={"q": "fourier"})
        assert builtin_resp.status_code == 200
        builtin_body = builtin_resp.json()
        assert builtin_body["source"] == "builtin"
        assert builtin_body["is_single_word"] is True
        assert "傅里叶" in builtin_body["meaning"]

        builtin_het = client.get("/api/translate/word", params={"q": "heterogeneous"})
        assert builtin_het.status_code == 200
        assert builtin_het.json()["source"] == "builtin"
        assert "异构" in builtin_het.json()["meaning"]

        # Unknown single word without ecdict.db or LLM_API_KEY -> graceful 200 fallback
        fallback_resp = client.get("/api/translate/word", params={"q": "quuxblargle"})
        assert fallback_resp.status_code == 200
        assert fallback_resp.json()["source"] == "fallback"

        # Add local ecdict.db -> takes priority over built-in dict
        _create_temp_ecdict(tmp_path / "ecdict.db")
        ecdict_resp = client.get("/api/translate/word", params={"q": "Heterogeneous"})
        assert ecdict_resp.status_code == 200
        ecdict_body = ecdict_resp.json()
        assert ecdict_body["source"] == "ecdict"
        assert ecdict_body["pos"] == "adj."
        assert "异构" in ecdict_body["meaning"]

        # Phrase lookup with mocked LLM
        monkeypatch.setenv("LLM_API_KEY", "sk-test-key")
        monkeypatch.setattr(
            "backend.services.translator._build_client",
            lambda _cfg: SimpleNamespace(
                chat=SimpleNamespace(
                    completions=SimpleNamespace(
                        create=lambda **_kw: _make_fake_completion(
                            '{"phonetic": "", "pos": "phrase", "meaning": "稀疏谱注意力"}'
                        )
                    )
                )
            ),
        )
        phrase_resp = client.get(
            "/api/translate/word",
            params={
                "q": "Sparse Spectral Attention",
                "context": "We introduce Sparse Spectral Attention (SSA).",
            },
        )
        assert phrase_resp.status_code == 200
        phrase_body = phrase_resp.json()
        assert phrase_body["source"] == "llm"
        assert phrase_body["is_single_word"] is False
        assert phrase_body["meaning"] == "稀疏谱注意力"


def test_translate_word_punctuation_and_possessive_hit_local_without_llm(
    tmp_path, monkeypatch
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "sk-test-key")
    monkeypatch.delenv("ECDICT_DB_PATH", raising=False)

    ecdict_path = tmp_path / "ecdict.db"
    _create_temp_ecdict(ecdict_path)
    with sqlite3.connect(ecdict_path) as conn:
        conn.execute(
            "INSERT INTO stardict (word, phonetic, definition, translation, pos, exchange) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ("system", "ˈsɪstəm", "a set of connected things", "n. 系统；体系", "n:100", ""),
        )
        conn.execute(
            "INSERT INTO stardict (word, phonetic, definition, translation, pos, exchange) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ("in general", "", "usually", "通常；一般而言", "", ""),
        )
        conn.commit()

    llm_calls = 0

    def _fail_if_called(*_args, **_kwargs):
        nonlocal llm_calls
        llm_calls += 1
        raise AssertionError("LLM should not be called for local dictionary hits")

    monkeypatch.setattr("backend.routers.translate.lookup_with_llm", _fail_if_called)

    with TestClient(app) as client:
        for query, expected_source, expected_substr in (
            ("manifold.", "builtin", "流形"),
            ("(gradient),", "builtin", "梯度"),
            ("“convergence”", "builtin", "收敛"),
            ("system's", "ecdict", "系统"),
            ("system’s", "ecdict", "系统"),
        ):
            resp = client.get("/api/translate/word", params={"q": query})
            assert resp.status_code == 200
            body = resp.json()
            assert body["source"] == expected_source
            assert body["is_single_word"] is True
            assert expected_substr in body["meaning"]

        phrase_resp = client.get("/api/translate/word", params={"q": "in general."})
        assert phrase_resp.status_code == 200
        phrase_body = phrase_resp.json()
        assert phrase_body["source"] == "ecdict"
        assert phrase_body["is_single_word"] is False
        assert "通常" in phrase_body["meaning"]

    assert llm_calls == 0


def test_translate_word_caches_llm_result_in_sqlite(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "sk-test-key")
    monkeypatch.delenv("ECDICT_DB_PATH", raising=False)

    llm_calls = 0

    def _fake_llm_lookup(query: str, context: str = "", settings=None) -> dict[str, str]:
        nonlocal llm_calls
        llm_calls += 1
        return {
            "phonetic": "/ˈkwɒntəm/",
            "pos": "phrase",
            "meaning": "量子神经算子",
        }

    monkeypatch.setattr("backend.routers.translate.lookup_with_llm", _fake_llm_lookup)

    with TestClient(app) as client:
        first = client.get(
            "/api/translate/word",
            params={"q": "Quantum Neural Operator", "context": "We study QNO."},
        )
        assert first.status_code == 200
        first_body = first.json()
        assert first_body["source"] == "llm"
        assert first_body["meaning"] == "量子神经算子"
        assert llm_calls == 1

        # Second lookup (different case / punctuation / extra spaces) hits SQLite word_cache.
        second = client.get(
            "/api/translate/word",
            params={"q": "  quantum   neural operator. "},
        )
        assert second.status_code == 200
        second_body = second.json()
        assert second_body["source"] == "cache"
        assert second_body["meaning"] == "量子神经算子"
        assert second_body["phonetic"] == "/ˈkwɒntəm/"
        assert llm_calls == 1
