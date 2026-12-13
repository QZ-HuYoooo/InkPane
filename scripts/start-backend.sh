#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UVICORN_BIN="$ROOT_DIR/.venv/bin/uvicorn"
HOST="${INKPANE_BACKEND_HOST:-127.0.0.1}"
PORT="${INKPANE_BACKEND_PORT:-8000}"

if [[ ! -x "$UVICORN_BIN" ]]; then
  echo "[InkPane] Backend virtualenv not found at $ROOT_DIR/.venv" >&2
  echo "Run:" >&2
  echo "  python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt" >&2
  exit 1
fi

cd "$ROOT_DIR"
echo "[InkPane] Starting FastAPI backend on http://${HOST}:${PORT} (docs: /docs)"
exec "$UVICORN_BIN" backend.main:app --reload --host "$HOST" --port "$PORT" "$@"
