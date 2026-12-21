#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_DIR="$ROOT/.pids"

if [[ ! -d "$PID_DIR" ]]; then
  echo "No running dashboards found (.pids/ does not exist)."
  exit 0
fi

for f in "$PID_DIR"/*.pid; do
  [[ -e "$f" ]] || continue
  name="$(basename "$f" .pid)"
  pid="$(cat "$f")"
  if kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 1 15); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    kill -9 "$pid" 2>/dev/null || true
    echo "  [stop] $name (PID $pid)"
  else
    echo "  [clean] $name (stale PID $pid)"
  fi
  rm -f "$f"
done

echo "All North Pole Observatory dashboards stopped."
