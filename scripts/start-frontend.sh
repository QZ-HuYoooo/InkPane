#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FRONTEND_DIR="$ROOT_DIR/frontend"
HOST="${INKPANE_FRONTEND_HOST:-127.0.0.1}"
PORT="${INKPANE_FRONTEND_PORT:-5173}"

if ! command -v npm >/dev/null 2>&1; then
  echo "[InkPane] npm is not installed. Please install Node.js and npm first." >&2
  exit 1
fi

if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
  echo "[InkPane] Frontend dependencies not found. Installing..."
  npm --prefix "$FRONTEND_DIR" install
fi

cd "$FRONTEND_DIR"
echo "[InkPane] Starting Vite frontend on http://${HOST}:${PORT}"
exec npm run dev -- --host "$HOST" --port "$PORT" "$@"
