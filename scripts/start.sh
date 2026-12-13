#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONTEND_DIR="$ROOT_DIR/frontend"
RUN_DIR="$ROOT_DIR/data/run"
UVICORN_BIN="$ROOT_DIR/.venv/bin/uvicorn"

BACKEND_HOST="${INKPANE_BACKEND_HOST:-127.0.0.1}"
BACKEND_PORT="${INKPANE_BACKEND_PORT:-8000}"
FRONTEND_HOST="${INKPANE_FRONTEND_HOST:-127.0.0.1}"
FRONTEND_PORT="${INKPANE_FRONTEND_PORT:-5173}"

BACKEND_PID_FILE="$RUN_DIR/backend.pid"
FRONTEND_PID_FILE="$RUN_DIR/frontend.pid"
BACKEND_LOG="$RUN_DIR/backend.log"
FRONTEND_LOG="$RUN_DIR/frontend.log"

is_running() {
  local pid_file="$1"
  if [[ -f "$pid_file" ]]; then
    local pid
    pid="$(cat "$pid_file" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

if [[ ! -x "$UVICORN_BIN" ]]; then
  echo "[InkPane] Backend virtualenv not found at $ROOT_DIR/.venv" >&2
  echo "Run:" >&2
  echo "  python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt" >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "[InkPane] npm is not installed. Please install Node.js and npm first." >&2
  exit 1
fi

if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
  echo "[InkPane] Frontend dependencies not found. Installing..."
  npm --prefix "$FRONTEND_DIR" install
fi

mkdir -p "$RUN_DIR"

if is_running "$BACKEND_PID_FILE"; then
  echo "[InkPane] Backend is already running (PID $(cat "$BACKEND_PID_FILE"))."
else
  rm -f "$BACKEND_PID_FILE"
  echo "[InkPane] Starting FastAPI backend on http://${BACKEND_HOST}:${BACKEND_PORT} ..."
  (
    cd "$ROOT_DIR"
    nohup "$UVICORN_BIN" backend.main:app --reload \
      --host "$BACKEND_HOST" --port "$BACKEND_PORT" \
      >"$BACKEND_LOG" 2>&1 &
    echo $! >"$BACKEND_PID_FILE"
  )
fi

if is_running "$FRONTEND_PID_FILE"; then
  echo "[InkPane] Frontend is already running (PID $(cat "$FRONTEND_PID_FILE"))."
else
  rm -f "$FRONTEND_PID_FILE"
  echo "[InkPane] Starting Vite frontend on http://${FRONTEND_HOST}:${FRONTEND_PORT} ..."
  (
    cd "$FRONTEND_DIR"
    nohup npm run dev -- --host "$FRONTEND_HOST" --port "$FRONTEND_PORT" \
      >"$FRONTEND_LOG" 2>&1 &
    echo $! >"$FRONTEND_PID_FILE"
  )
fi

sleep 1

FAILED=0
if ! is_running "$BACKEND_PID_FILE"; then
  echo "[InkPane] Backend failed to start. Check log: $BACKEND_LOG" >&2
  FAILED=1
fi
if ! is_running "$FRONTEND_PID_FILE"; then
  echo "[InkPane] Frontend failed to start. Check log: $FRONTEND_LOG" >&2
  FAILED=1
fi

if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi

echo ""
echo "[InkPane] Services started:"
echo "  Frontend : http://${FRONTEND_HOST}:${FRONTEND_PORT}"
echo "  Backend  : http://${BACKEND_HOST}:${BACKEND_PORT}/docs"
echo "  Logs     : $BACKEND_LOG | $FRONTEND_LOG"
echo "  Stop all : ./scripts/stop.sh"
