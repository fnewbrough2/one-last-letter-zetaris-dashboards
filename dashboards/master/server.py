#!/usr/bin/env python3
"""North Pole Master Dashboard — One Last Letter Observatory Hub (:8500).

Pure Python 3 stdlib HTTP server providing:
  - GET /                  -> Master Dashboard UI (North Pole Observatory Hub)
  - GET /health            -> Server health & configured dashboard URLs
  - GET /api/status        -> Live health polling of :8510, :8528, :8529, :8540, and Zetaris (:3000)
  - GET /api/sql-examples  -> Copy-pasteable Unified Semantic Layer & Query Director SQL queries
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
import mimetypes
import os
import socket
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
REPO_ROOT = HERE.parent.parent


def load_env_file() -> Dict[str, str]:
    out: Dict[str, str] = {}
    env_file = Path(os.environ.get("NP_ENV_FILE") or (REPO_ROOT / "stack" / ".env" if (REPO_ROOT / "stack" / ".env").is_file() else REPO_ROOT / ".env"))
    if env_file.is_file():
        for line in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            k, v = s.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    for k, v in os.environ.items():
        if v != "":
            out[k] = v
    return out


ENV = load_env_file()
HOST = ENV.get("MASTER_HOST", "127.0.0.1")
MASTER_PORT = int(ENV.get("MASTER_PORT", "8500"))
COMMAND_CENTRE_PORT = int(ENV.get("COMMAND_CENTRE_PORT", "8510"))
GLOBE_PORT = int(ENV.get("GLOBE_PORT", "8528"))
WORKSHOP_LEDGER_PORT = int(ENV.get("WORKSHOP_LEDGER_PORT", "8529"))
STORM_CONSOLE_PORT = int(ENV.get("STORM_CONSOLE_PORT", "8540"))
ZETARIS_URL = ENV.get("ZETARIS_URL", "http://localhost:3000").rstrip("/")


def _probe_json(url: str, timeout: float = 1.2) -> Dict[str, Any]:
    req = Request(url, headers={"Accept": "application/json", "User-Agent": "NorthPoleMaster/1.0"})
    try:
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            try:
                data = json.loads(raw)
            except Exception:
                data = {}
            return {"reachable": True, "http": resp.status, "data": data}
    except HTTPError as e:
        return {"reachable": True, "http": e.code, "data": {}}
    except (URLError, TimeoutError, OSError):
        return {"reachable": False, "http": 0, "data": {}}


def _probe_zetaris(base_url: str) -> Dict[str, Any]:
    # Require a healthy 2xx/3xx response (never treat an unrelated 404 listener as live Zetaris)
    for path in ("/api/proxy/health", "/health", "/"):
        r = _probe_json(f"{base_url}{path}", timeout=1.0)
        if r["reachable"] and 200 <= r["http"] < 400:
            return {"status": "live", "label": "LIVE ZETARIS", "url": base_url, "http": r["http"]}
    return {"status": "offline", "label": "REHEARSAL PREVIEW", "url": base_url, "http": 0}



def _probe_tcp(host: str, port: int, timeout: float = 0.4) -> bool:
    try:
        with socket.create_connection((host, int(port)), timeout=timeout):
            return True
    except OSError:
        return False


def _probe_sources(zetaris_info: Dict[str, Any]) -> List[Dict[str, Any]]:
    zu = urllib.parse.urlparse(ZETARIS_URL)
    z_port = zu.port or (443 if zu.scheme == "https" else 80)
    bind_host = ENV.get("NP_BIND_ADDR", "127.0.0.1") or "127.0.0.1"
    if bind_host == "0.0.0.0":
        bind_host = "127.0.0.1"

    specs = [
        ("pg", "PostgreSQL 16", "Workshop ERP", bind_host, int(ENV.get("NP_PG_PUBLISH_PORT", "25432"))),
        ("mysql", "MySQL 8.4", "Regional Post", bind_host, int(ENV.get("NP_MYSQL_PUBLISH_PORT", "23306"))),
        ("s3", "RustFS S3 Parquet", "Naughty & Nice + Routes", bind_host, int(ENV.get("NP_S3_API_PORT", "29000"))),
        ("kafka", "Apache Kafka", "Weather & Sleigh Streams", bind_host, int(ENV.get("NP_KAFKA_PUBLISH_PORT", "29092"))),
    ]
    out: List[Dict[str, Any]] = [
        {
            "id": "zetaris",
            "name": "Zetaris Engine",
            "role": "USL & Query Director",
            "port": z_port,
            "status": "online" if zetaris_info.get("status") == "live" else "offline",
        }
    ]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        futs = [(spec, ex.submit(_probe_tcp, spec[3], spec[4], 0.4)) for spec in specs]
        for (sid, name, role, _h, port), fut in futs:
            up = False
            try:
                up = bool(fut.result())
            except Exception:
                up = False
            out.append({
                "id": sid,
                "name": name,
                "role": role,
                "port": port,
                "status": "online" if up else "offline",
            })
    return out


def build_status() -> Dict[str, Any]:
    targets = {
        "command_centre": f"http://127.0.0.1:{COMMAND_CENTRE_PORT}/api/health",
        "globe": f"http://127.0.0.1:{GLOBE_PORT}/health",
        "workshop_ledger": f"http://127.0.0.1:{WORKSHOP_LEDGER_PORT}/health",
        "storm_console": f"http://127.0.0.1:{STORM_CONSOLE_PORT}/health",
    }
    results: Dict[str, Any] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
        futs = {k: ex.submit(_probe_json, u, 1.2) for k, u in targets.items()}
        z_fut = ex.submit(_probe_zetaris, ZETARIS_URL)
        for k, f in futs.items():
            results[k] = f.result()
        zetaris = z_fut.result()

    z_live = zetaris["status"] == "live"

    def svc_badge(key: str, url: str) -> Dict[str, Any]:
        r = results[key]
        if not r["reachable"]:
            return {"status": "offline", "label": "OFFLINE", "url": url}
        d = r.get("data") or {}
        mode = str(d.get("mode") or ("live" if z_live else "rehearsal")).lower()
        if z_live and mode in ("live", "auto"):
            return {"status": "live", "label": "LIVE ZETARIS", "url": url}
        return {"status": "rehearsal", "label": "REHEARSAL PREVIEW", "url": url}

    services = {
        "globe": svc_badge("globe", f"http://localhost:{GLOBE_PORT}"),
        "command_centre": svc_badge("command_centre", f"http://localhost:{COMMAND_CENTRE_PORT}"),
        "workshop": svc_badge("workshop_ledger", f"http://localhost:{WORKSHOP_LEDGER_PORT}/?view=workshop"),
        "ledger": svc_badge("workshop_ledger", f"http://localhost:{WORKSHOP_LEDGER_PORT}/?view=ledger"),
        "storm_console": svc_badge("storm_console", f"http://localhost:{STORM_CONSOLE_PORT}"),
        "zetaris": zetaris,
    }

    return {
        "ok": True,
        "service": "North Pole Master Dashboard",
        "ts_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "mode": "live" if z_live else "rehearsal",
        "mode_label": "LIVE ZETARIS" if z_live else "REHEARSAL PREVIEW",
        "ports": {
            "master": MASTER_PORT,
            "command_centre": COMMAND_CENTRE_PORT,
            "globe": GLOBE_PORT,
            "workshop_ledger": WORKSHOP_LEDGER_PORT,
            "storm_console": STORM_CONSOLE_PORT,
        },
        "kpis": {
            "global_deliveries": "2.1B",
            "global_regions": 12,
            "live_sources": 4,
            "governed_personas": 3,
        },
        "services": services,
        "sources": _probe_sources(zetaris),
    }


SQL_EXAMPLES: List[Dict[str, str]] = [
    {
        "id": "command_summary",
        "title": "1. Regional Command Readiness (Unified Semantic Layer View)",
        "engine": "Query Director -> Routed to best, most cost-efficient engine (Spark + source pushdown)",
        "sources": "PostgreSQL (Workshop ERP) + MySQL (Post Offices) + S3/RustFS Parquet (Naughty/Nice)",
        "description": "Queries all 12 global Christmas Eve regions in place with zero ETL pipelines.",
        "sql": """SELECT
  region_code,
  sectors,
  recipients_total,
  wishes_received,
  ROUND(wishes_matched_pct, 1) AS wishes_matched_pct,
  ROUND(build_coverage_pct, 1) AS build_coverage_pct,
  elves_on_shift,
  ROUND(nice_households_pct, 1) AS nice_households_pct
FROM lightning.metastore.northpole_gov.north_pole_command_summary
ORDER BY recipients_total DESC;""",
    },
    {
        "id": "sector_readiness",
        "title": "2. Live Storm Reroute Readiness (Kafka + S3 Parquet Join)",
        "engine": "Query Director -> Push down to sources + streaming aggregation",
        "sources": "Apache Kafka (weather_alerts_stream) + S3/RustFS Parquet (sleigh_routes)",
        "description": "Joins real-time North Atlantic weather alerts against planned sleigh corridors to flag ALT-B bypasses.",
        "sql": """SELECT
  sector_id,
  sector_name,
  region_code,
  sleigh_id,
  recipient_count,
  active_alerts,
  max_alert_severity,
  reroute_required,
  ROUND(latest_airspeed_kts, 1) AS airspeed_kts
FROM lightning.metastore.northpole_gov.sleigh_sector_readiness
WHERE reroute_required = true OR max_alert_severity >= 4
ORDER BY max_alert_severity DESC, active_alerts DESC;""",
    },
    {
        "id": "privacy_manifest",
        "title": "3. Zero-Trust Privacy Ledger (Role-Based Governance Test)",
        "engine": "Unified Semantic Layer -> Column Masking, Deny, Hide & Row-Level Filters",
        "sources": "S3/RustFS Parquet + PostgreSQL + MySQL (governed via northpole_gov)",
        "description": "Run this exact same SQL as Santa Claus, Mrs. Claus, and Navigation Elf to watch Zetaris enforce masking, NULL deny, column hiding, and row filtering live.",
        "sql": """SELECT *
FROM lightning.metastore.northpole_gov.recipient_delivery_manifest
LIMIT 20;""",
    },
    {
        "id": "workshop_join",
        "title": "4. Peppermint Workshop Cross-Source Pushdown (PostgreSQL x MySQL)",
        "engine": "Query Director -> Pre-aggregated push down to PostgreSQL 16 & MySQL 8.4",
        "sources": "NP_WORKSHOP_ERP (PostgreSQL) x NP_POST_OFFICES (MySQL)",
        "description": "Compares toy-line production capacity against incoming wish demand in place without copying tables.",
        "sql": """SELECT
  w.toy_category,
  w.units_on_hand,
  w.units_queued,
  p.wish_demand,
  ROUND(100.0 * w.units_on_hand / NULLIF(p.wish_demand, 0), 1) AS readiness_pct
FROM (
  SELECT toy_category, SUM(units_on_hand) AS units_on_hand, SUM(units_queued) AS units_queued
  FROM np_workshop_erp.public.workshop_inventory
  GROUP BY toy_category
) w
JOIN (
  SELECT toy_category, COUNT(*) AS wish_demand
  FROM np_post_offices.postoffice.wish_letters
  GROUP BY toy_category
) p ON w.toy_category = p.toy_category
ORDER BY readiness_pct ASC;""",
    },
]


class MasterHandler(BaseHTTPRequestHandler):
    server_version = "NorthPoleMaster/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        if os.environ.get("MASTER_QUIET", "").strip() == "1":
            return
        super().log_message(fmt, *args)

    def _send_json(self, payload: Dict[str, Any], status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, path: Path) -> None:
        if not path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "Not found")
            return
        ctype, _ = mimetypes.guess_type(str(path))
        if path.suffix.lower() == ".webp":
            ctype = "image/webp"
        data = path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        cache = "public, max-age=3600" if "/assets/" in str(path) else "no-cache"
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        u = urllib.parse.urlparse(self.path)
        p = u.path
        if p in ("/health", "/api/health"):
            self._send_json({
                "ok": True,
                "service": "North Pole Master Dashboard",
                "port": MASTER_PORT,
                "governed_personas": 3,
                "sources": 5,
                "zetaris_url": ZETARIS_URL,
            })
            return
        if p == "/api/status":
            self._send_json(build_status())
            return
        if p == "/api/sql-examples":
            self._send_json({
                "ok": True,
                "zetaris_url": ZETARIS_URL,
                "examples": SQL_EXAMPLES,
            })
            return

        rel = "index.html" if p in ("/", "") else p.lstrip("/")
        full = (WEB / rel).resolve()
        if not str(full).startswith(str(WEB.resolve())):
            self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
            return
        self._send_file(full)


class MasterServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main() -> None:
    parser = argparse.ArgumentParser(description="North Pole Master Dashboard (:8500)")
    parser.add_argument("--host", default=HOST)
    parser.add_argument("--port", type=int, default=MASTER_PORT)
    args = parser.parse_args()
    srv = MasterServer((args.host, args.port), MasterHandler)
    print(f"North Pole Master Dashboard serving at http://{args.host}:{args.port}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
