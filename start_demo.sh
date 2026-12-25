#!/usr/bin/env bash
# AURA Twin one-click launcher (macOS / Linux).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

PY="$ROOT/backend/.venv/bin/python"
if [ ! -x "$PY" ]; then
  echo "Creating backend virtual environment..."
  python3 -m venv backend/.venv
  "$PY" -m pip install --quiet -r backend/requirements.txt
fi

if [ ! -d frontend/node_modules ]; then
  echo "Installing frontend dependencies..."
  (cd frontend && npm install)
fi

cleanup() {
  [ -n "${API_PID:-}" ] && kill "$API_PID" 2>/dev/null || true
  [ -n "${WEB_PID:-}" ] && kill "$WEB_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

"$PY" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 &
API_PID=$!
(cd frontend && npm run dev -- --host 127.0.0.1 --strictPort) &
WEB_PID=$!

READY=0
for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:8000/api/v1/health >/dev/null 2>&1 && curl -fsS http://127.0.0.1:5173/ >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 0.5
done

if [ "$READY" = "1" ]; then
  echo "AURA Twin is running: http://localhost:5173"
  echo "API docs: http://localhost:8000/docs"
  echo "Press Ctrl+C to stop both servers."
else
  echo "Servers did not become healthy in time; check the output above." >&2
fi

wait
