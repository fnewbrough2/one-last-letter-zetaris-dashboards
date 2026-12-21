#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

# Load .env if present (without overriding already-exported env vars)
if [[ -f "$ROOT/.env" ]]; then
  while IFS='=' read -r k v; do
    [[ -z "$k" || "$k" =~ ^[[:space:]]*# ]] && continue
    k="$(echo "$k" | xargs)"
    v="$(echo "$v" | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
    if [[ -z "${!k:-}" ]]; then
      export "$k=$v"
    fi
  done < "$ROOT/.env"
fi

export DASHBOARD_MODE="${DASHBOARD_MODE:-auto}"
export MASTER_PORT="${MASTER_PORT:-8500}"
export COMMAND_CENTRE_PORT="${COMMAND_CENTRE_PORT:-8510}"
export GLOBE_PORT="${GLOBE_PORT:-8528}"
export WORKSHOP_LEDGER_PORT="${WORKSHOP_LEDGER_PORT:-8529}"
export STORM_CONSOLE_PORT="${STORM_CONSOLE_PORT:-8540}"
export ZETARIS_URL="${ZETARIS_URL:-http://localhost:3000}"

PID_DIR="$ROOT/.pids"
LOG_DIR="$ROOT/.logs"
mkdir -p "$PID_DIR" "$LOG_DIR"

start_svc() {
  local name="$1"
  local port="$2"
  shift 2
  local pid_file="$PID_DIR/$name.pid"
  local log_file="$LOG_DIR/$name.log"

  if [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null; then
    echo "  [skip] $name already running (PID $(cat "$pid_file"), port $port)"
    return
  fi

  nohup "$@" >"$log_file" 2>&1 &
  echo $! > "$pid_file"
  echo "  [start] $name (PID $!, port $port)"
}

echo "Starting North Pole Observatory Dashboards (mode: $DASHBOARD_MODE)..."
start_svc "master"          "$MASTER_PORT"          python3 "$ROOT/dashboards/master/server.py" --port "$MASTER_PORT"
start_svc "command-centre"  "$COMMAND_CENTRE_PORT"  python3 "$ROOT/dashboards/command-centre/server.py"
start_svc "globe"           "$GLOBE_PORT"           python3 "$ROOT/dashboards/globe/server.py" --port "$GLOBE_PORT"
start_svc "workshop-ledger" "$WORKSHOP_LEDGER_PORT" python3 "$ROOT/dashboards/workshop-ledger/server.py" --port "$WORKSHOP_LEDGER_PORT"
start_svc "storm-console"   "$STORM_CONSOLE_PORT"   python3 "$ROOT/dashboards/storm-console/kafka_telemetry.py" --port "$STORM_CONSOLE_PORT"

wait_health() {
  local name="$1"
  local url="$2"
  for _ in $(seq 1 30); do
    if python3 -c "import urllib.request; urllib.request.urlopen('$url', timeout=1.5)" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.25
  done
  echo "  [WARN] $name did not respond on $url (check $LOG_DIR/$name.log)"
  return 1
}

echo "Waiting for health checks..."
wait_health "master"          "http://127.0.0.1:$MASTER_PORT/health"
wait_health "command-centre"  "http://127.0.0.1:$COMMAND_CENTRE_PORT/api/health"
wait_health "globe"           "http://127.0.0.1:$GLOBE_PORT/health"
wait_health "workshop-ledger" "http://127.0.0.1:$WORKSHOP_LEDGER_PORT/health"
wait_health "storm-console"   "http://127.0.0.1:$STORM_CONSOLE_PORT/health"

cat <<EOF

================================================================================
  NORTH POLE OBSERVATORY · DASHBOARD URL DIRECTORY
================================================================================
  START HERE -> Master Dashboard (Hub):   http://localhost:$MASTER_PORT

  Sub-Dashboards:
    1. Mrs. Claus · 3D Observatory Globe: http://localhost:$GLOBE_PORT
    2. Santa & Crew · Command Centre:     http://localhost:$COMMAND_CENTRE_PORT
    3. Theo · Peppermint Workshop Gauge:  http://localhost:$WORKSHOP_LEDGER_PORT/?view=workshop
    4. Marcus · Enchanted Privacy Ledger: http://localhost:$WORKSHOP_LEDGER_PORT/?view=ledger
    5. Dana · Storm Telemetry Console:    http://localhost:$STORM_CONSOLE_PORT

  Live Zetaris UI (when Docker stack is up):
    6. Zetaris SQL Workspace:             $ZETARIS_URL
================================================================================
  Logs: $LOG_DIR/    Stop all: ./stop-dashboards.sh
================================================================================
EOF
