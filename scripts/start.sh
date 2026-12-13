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
AUTO_OPEN="${INKPANE_OPEN_BROWSER:-1}"

for arg in "$@"; do
  case "$arg" in
    --no-open)
      AUTO_OPEN=0
      ;;
    --open)
      AUTO_OPEN=1
      ;;
    -h|--help)
      echo "Usage: ./scripts/start.sh [--open | --no-open]"
      echo "  --open      Automatically open InkPane in the default browser (default)"
      echo "  --no-open   Start services without opening a browser"
      exit 0
      ;;
    *)
      echo "[InkPane] Unknown option: $arg (use --help for usage)" >&2
      exit 1
      ;;
  esac
done

BACKEND_PID_FILE="$RUN_DIR/backend.pid"
FRONTEND_PID_FILE="$RUN_DIR/frontend.pid"
BACKEND_LOG="$RUN_DIR/backend.log"
FRONTEND_LOG="$RUN_DIR/frontend.log"
FRONTEND_URL="http://${FRONTEND_HOST}:${FRONTEND_PORT}"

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

wait_for_url() {
  local url="$1"
  local attempts=20
  if ! command -v curl >/dev/null 2>&1; then
    sleep 2
    return 0
  fi
  while [[ "$attempts" -gt 0 ]]; do
    if curl -fsS --max-time 1 "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.5
    attempts=$((attempts - 1))
  done
  return 0
}

open_browser() {
  local url="$1"
  if command -v xdg-open >/dev/null 2>&1; then
    nohup xdg-open "$url" >/dev/null 2>&1 &
  elif command -v open >/dev/null 2>&1; then
    open "$url" >/dev/null 2>&1 &
  elif command -v wslview >/dev/null 2>&1; then
    wslview "$url" >/dev/null 2>&1 &
  else
    echo "[InkPane] Could not detect a browser opener; please open $url manually."
  fi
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
  echo "[InkPane] Starting Vite frontend on ${FRONTEND_URL} ..."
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

if [[ "$AUTO_OPEN" == "1" ]]; then
  wait_for_url "$FRONTEND_URL"
  open_browser "$FRONTEND_URL"
fi

echo ""
echo "[InkPane] Services started:"
echo "  Frontend : ${FRONTEND_URL}"
echo "  Backend  : http://${BACKEND_HOST}:${BACKEND_PORT}/docs"
echo "  Logs     : $BACKEND_LOG | $FRONTEND_LOG"
echo "  Stop all : ./scripts/stop.sh"
