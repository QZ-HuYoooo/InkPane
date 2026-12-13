"""Tests for /api/settings/llm runtime configuration and connectivity testing."""

from __future__ import annotations

from fastapi.testclient import TestClient

from backend.config import get_settings
from backend.main import app
from backend.schemas import LlmTestResponse
from backend.services.translator import is_llm_configured


def test_get_llm_settings_unconfigured_and_env_sources(
    tmp_path, monkeypatch
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "")
    monkeypatch.setenv("LLM_BASE_URL", "https://api.openai.com/v1")
    monkeypatch.setenv("LLM_MODEL", "gpt-4o-mini")

    with TestClient(app) as client:
        resp = client.get("/api/settings/llm")
        assert resp.status_code == 200
        body = resp.json()
        assert body["configured"] is False
        assert body["has_api_key"] is False
        assert body["api_key_masked"] == ""
        assert body["base_url"] == "https://api.openai.com/v1"
        assert body["model"] == "gpt-4o-mini"
        assert body["source"] == "none"
        assert body["updated_at"] is None

        # Configure via environment variables
        env_secret = "sk-env-secret-987654321"
        monkeypatch.setenv("LLM_API_KEY", env_secret)
        monkeypatch.setenv("LLM_MODEL", "gpt-4.1-mini")

        env_resp = client.get("/api/settings/llm")
        assert env_resp.status_code == 200
        env_body = env_resp.json()
        assert env_body["configured"] is True
        assert env_body["has_api_key"] is True
        assert env_body["api_key_masked"] == "sk-••••••4321"
        assert env_secret not in env_resp.text
        assert env_body["model"] == "gpt-4.1-mini"
        assert env_body["source"] == "env"
        assert env_body["updated_at"] is None


def test_put_delete_llm_settings_overrides_and_validation(
    tmp_path, monkeypatch
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "sk-env-fallback-1111")
    monkeypatch.setenv("LLM_BASE_URL", "https://api.openai.com/v1")
    monkeypatch.setenv("LLM_MODEL", "gpt-4o-mini")

    with TestClient(app) as client:
        # Invalid base_url -> 400
        bad_url = client.put(
            "/api/settings/llm",
            json={"base_url": "ftp://invalid.example.com/v1"},
        )
        assert bad_url.status_code == 400

        # Empty model -> 400
        bad_model = client.put(
            "/api/settings/llm",
            json={"model": "   "},
        )
        assert bad_model.status_code == 400

        # Save full DB override
        db_secret = "sk-deepseek-override-5678"
        save_resp = client.put(
            "/api/settings/llm",
            json={
                "api_key": db_secret,
                "base_url": "https://api.deepseek.com/v1",
                "model": "deepseek-chat",
            },
        )
        assert save_resp.status_code == 200
        saved = save_resp.json()
        assert saved["configured"] is True
        assert saved["has_api_key"] is True
        assert saved["api_key_masked"] == "sk-••••••5678"
        assert db_secret not in save_resp.text
        assert saved["base_url"] == "https://api.deepseek.com/v1"
        assert saved["model"] == "deepseek-chat"
        assert saved["source"] == "database"
        assert saved["updated_at"] is not None

        # get_settings() and is_llm_configured() immediately reflect SQLite overrides
        effective = get_settings()
        assert effective.llm_api_key == db_secret
        assert effective.llm_base_url == "https://api.deepseek.com/v1"
        assert effective.llm_model == "deepseek-chat"
        assert is_llm_configured() is True

        # Partial update (model & base_url only, empty api_key) preserves existing DB api_key
        partial_resp = client.put(
            "/api/settings/llm",
            json={
                "api_key": "",
                "base_url": "https://openrouter.ai/api/v1",
                "model": "qwen/qwen-2.5-72b-instruct",
            },
        )
        assert partial_resp.status_code == 200
        partial = partial_resp.json()
        assert partial["api_key_masked"] == "sk-••••••5678"
        assert partial["base_url"] == "https://openrouter.ai/api/v1"
        assert partial["model"] == "qwen/qwen-2.5-72b-instruct"
        assert get_settings().llm_api_key == db_secret

        # clear_api_key=True removes DB api_key (falls back to env key here)
        clear_key_resp = client.put(
            "/api/settings/llm",
            json={"clear_api_key": True},
        )
        assert clear_key_resp.status_code == 200
        cleared = clear_key_resp.json()
        assert cleared["api_key_masked"] == "sk-••••••1111"
        assert cleared["source"] == "database"  # base_url & model still in DB
        assert get_settings().llm_api_key == "sk-env-fallback-1111"

        # DELETE reverts everything back to env defaults
        del_resp = client.delete("/api/settings/llm")
        assert del_resp.status_code == 200
        reverted = del_resp.json()
        assert reverted["configured"] is True
        assert reverted["api_key_masked"] == "sk-••••••1111"
        assert reverted["base_url"] == "https://api.openai.com/v1"
        assert reverted["model"] == "gpt-4o-mini"
        assert reverted["source"] == "env"
        assert reverted["updated_at"] is None


def test_masking_for_short_keys(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "")

    with TestClient(app) as client:
        # Length 5..8 -> •••• + last 2
        r1 = client.put("/api/settings/llm", json={"api_key": "abcde12"})
        assert r1.status_code == 200
        assert r1.json()["api_key_masked"] == "••••12"
        assert "abcde12" not in r1.text

        # Length 1..4 -> ••••
        r2 = client.put("/api/settings/llm", json={"api_key": "abcd"})
        assert r2.status_code == 200
        assert r2.json()["api_key_masked"] == "••••"
        assert "abcd" not in r2.text


def test_llm_connection_endpoint_missing_success_failure_and_unsaved_fields(
    tmp_path, monkeypatch
) -> None:
    monkeypatch.setenv("INKPANE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LLM_API_KEY", "")
    monkeypatch.setenv("LLM_BASE_URL", "https://api.openai.com/v1")
    monkeypatch.setenv("LLM_MODEL", "gpt-4o-mini")

    with TestClient(app) as client:
        # Missing API key
        missing_resp = client.post("/api/settings/llm/test", json={})
        assert missing_resp.status_code == 200
        missing = missing_resp.json()
        assert missing["ok"] is False
        assert "API Key" in missing["message"]
        assert missing["latency_ms"] == 0

        # Invalid base_url returns ok=False without calling OpenAI
        bad_url_resp = client.post(
            "/api/settings/llm/test",
            json={"api_key": "sk-live-test-9999", "base_url": "not-a-url"},
        )
        assert bad_url_resp.status_code == 200
        assert bad_url_resp.json()["ok"] is False

        # Save an API key in DB, then test with unsaved form base_url & model
        client.put(
            "/api/settings/llm",
            json={"api_key": "sk-saved-db-key-4444"},
        )

        captured: dict[str, str] = {}

        def fake_test_success(
            api_key: str, base_url: str, model: str
        ) -> LlmTestResponse:
            captured["api_key"] = api_key
            captured["base_url"] = base_url
            captured["model"] = model
            return LlmTestResponse(
                ok=True, message="连接成功", latency_ms=128, model=model
            )

        monkeypatch.setattr(
            "backend.routers.settings.test_llm_connection",
            fake_test_success,
        )

        ok_resp = client.post(
            "/api/settings/llm/test",
            json={
                "base_url": "https://api.deepseek.com/v1",
                "model": "deepseek-chat",
            },
        )
        assert ok_resp.status_code == 200
        ok_body = ok_resp.json()
        assert ok_body == {
            "ok": True,
            "message": "连接成功",
            "latency_ms": 128,
            "model": "deepseek-chat",
        }
        assert captured == {
            "api_key": "sk-saved-db-key-4444",
            "base_url": "https://api.deepseek.com/v1",
            "model": "deepseek-chat",
        }

        # Mocked failure
        monkeypatch.setattr(
            "backend.routers.settings.test_llm_connection",
            lambda api_key, base_url, model: LlmTestResponse(
                ok=False,
                message="连接失败：Invalid API key",
                latency_ms=64,
                model=model,
            ),
        )

        fail_resp = client.post("/api/settings/llm/test", json={})
        assert fail_resp.status_code == 200
        fail_body = fail_resp.json()
        assert fail_body["ok"] is False
        assert "Invalid API key" in fail_body["message"]
        assert fail_body["latency_ms"] == 64
