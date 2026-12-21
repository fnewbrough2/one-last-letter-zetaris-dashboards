#!/usr/bin/env python3
"""Order 08 Playable Proof & Read-Only Live Zetaris Bridge Server.

Default port: 8528.
- Static files served from order08/ (100% backward-compatible with rehearsal & prop modes).
- GET /health              -> server health & live-bridge capability status
- GET /api/live-snapshot   -> single read-only Zetaris Lightning + Kafka + S3 Parquet snapshot
- GET /api/live-stream     -> Server-Sent Events (SSE) stream of read-only live snapshots

Strict invariants: Zero edits to :8510. Zero writes to Zetaris or Kafka.
"""

from __future__ import annotations

import argparse
import json
import os
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Dict, Optional
from urllib.parse import parse_qs, urlparse

import live_bridge

ROOT = Path(__file__).resolve().parent



USL_COMMAND_NS = "lightning.metastore.northpole_gov.command"
OBS_SUMMARY_VIEW = f"{USL_COMMAND_NS}.north_pole_command_summary"
OBS_WEATHER_VIEW = f"{USL_COMMAND_NS}.weather_alerts_stream"

_OBS_CACHE: Dict[str, Any] = {"ts": 0.0, "payload": None}


def _rehearsal_sectors() -> list:
    return [
        {
            "id": "global",
            "label": "Global Command",
            "short_label": "Global",
            "region_code": "GLOBAL",
            "lat": 52.0,
            "lon": -32.0,
            "camera_range_m": 16800000,
            "status": "ALT-B ACTIVE",
            "recipients": "2,100,000,000",
            "build_coverage_pct": 99.4,
            "airspeed_kts": 214.6,
            "weather_summary": "11/12 Regions Clear · North Atlantic Sev-5 Bypassed",
            "corridor_route": "North Pole -> Nuuk -> Reykjavik -> Edinburgh (ALT-B)",
            "sources": ["PostgreSQL", "MySQL", "S3/RustFS Parquet", "Kafka"],
            "sql_summary": (
                f"SELECT region_code, sectors, recipients_total, "
                f"ROUND(build_coverage_pct, 1) AS build_coverage_pct, elves_on_shift\n"
                f"FROM {OBS_SUMMARY_VIEW}\n"
                f"ORDER BY recipients_total DESC LIMIT 12;"
            ),
            "sql_weather": (
                f"SELECT sector_id, sector_group, alert_type, severity, wind_kts, visibility_m, reroute_required\n"
                f"FROM {OBS_WEATHER_VIEW}\n"
                f"ORDER BY severity DESC, event_ts DESC LIMIT 10;"
            ),
            "latency_ms": 38,
            "row_count": 12,
        },
        {
            "id": "north_pole",
            "label": "North Pole Hub",
            "short_label": "North Pole",
            "region_code": "ARCTIC_HUB",
            "lat": 84.5,
            "lon": -25.0,
            "camera_range_m": 9200000,
            "status": "HUB",
            "recipients": "42,800,000",
            "build_coverage_pct": 100.0,
            "airspeed_kts": 198.4,
            "weather_summary": "Polar Clear · -24 C · Visibility 18 km",
            "corridor_route": "Launch Pad 01 -> Nuuk Polar Gate -> Atlantic Vector",
            "sources": ["PostgreSQL", "MySQL", "S3/RustFS Parquet", "Kafka"],
            "sql_summary": (
                f"SELECT region_code, sectors, recipients_total, build_coverage_pct, elves_on_shift\n"
                f"FROM {OBS_SUMMARY_VIEW}\n"
                f"WHERE region_code IN ('EUROPE_NORTH', 'NORTH_AMERICA_EAST')\n"
                f"ORDER BY recipients_total DESC;"
            ),
            "sql_weather": (
                f"SELECT sector_id, alert_type, severity, wind_kts, visibility_m\n"
                f"FROM {OBS_WEATHER_VIEW}\n"
                f"WHERE sector_group = 'NORTH_ATLANTIC' ORDER BY event_ts DESC LIMIT 5;"
            ),
            "latency_ms": 29,
            "row_count": 2,
        },
        {
            "id": "reykjavik",
            "label": "Reykjavik · ALT-B Gate",
            "short_label": "Reykjavik",
            "region_code": "EUROPE_NORTH",
            "lat": 64.15,
            "lon": -21.94,
            "camera_range_m": 6200000,
            "status": "ALT-B BYPASS",
            "recipients": "118,450,000",
            "build_coverage_pct": 99.7,
            "airspeed_kts": 218.2,
            "weather_summary": "Northern Corridor Cleared · Crosswind 24 kts",
            "corridor_route": "Nuuk -> Reykjavik (ALT-B Waypoint) -> Edinburgh",
            "sources": ["PostgreSQL", "MySQL", "S3/RustFS Parquet", "Kafka"],
            "sql_summary": (
                f"SELECT region_code, sectors, recipients_total, build_coverage_pct, nice_households_pct\n"
                f"FROM {OBS_SUMMARY_VIEW}\n"
                f"WHERE region_code = 'EUROPE_NORTH';"
            ),
            "sql_weather": (
                f"SELECT sector_id, alert_type, severity, wind_kts, reroute_required\n"
                f"FROM {OBS_WEATHER_VIEW}\n"
                f"WHERE sector_id IN ('NA-0412', 'NA-0413', 'NA-0414') ORDER BY event_ts DESC LIMIT 6;"
            ),
            "latency_ms": 34,
            "row_count": 1,
        },
        {
            "id": "edinburgh",
            "label": "Edinburgh · Sev-5 Storm",
            "short_label": "Edinburgh · Storm",
            "region_code": "EUROPE_WEST",
            "lat": 55.95,
            "lon": -3.19,
            "camera_range_m": 5800000,
            "status": "SEV-5 STORM",
            "recipients": "246,900,000",
            "build_coverage_pct": 99.2,
            "airspeed_kts": 214.6,
            "weather_summary": "Blizzard Gale Sev 5 · 62 kts · ALT-B Bypass Engaged",
            "corridor_route": "ALT-B Northern Approach -> Edinburgh Final Stop",
            "sources": ["PostgreSQL", "MySQL", "S3/RustFS Parquet", "Kafka"],
            "sql_summary": (
                f"SELECT region_code, sectors, recipients_total, build_coverage_pct, elves_on_shift\n"
                f"FROM {OBS_SUMMARY_VIEW}\n"
                f"WHERE region_code = 'EUROPE_WEST';"
            ),
            "sql_weather": (
                f"SELECT sector_id, alert_type, severity, wind_kts, visibility_m, reroute_required\n"
                f"FROM {OBS_WEATHER_VIEW}\n"
                f"WHERE severity >= 4 ORDER BY severity DESC, event_ts DESC LIMIT 6;"
            ),
            "latency_ms": 41,
            "row_count": 1,
        },
        {
            "id": "frankfurt",
            "label": "Frankfurt · Central EU",
            "short_label": "Frankfurt",
            "region_code": "EUROPE_CENTRAL",
            "lat": 50.11,
            "lon": 8.68,
            "camera_range_m": 6400000,
            "status": "NOMINAL",
            "recipients": "312,600,000",
            "build_coverage_pct": 99.6,
            "airspeed_kts": 221.0,
            "weather_summary": "Light Snow · 14 kts · All Sectors Nominal",
            "corridor_route": "Edinburgh -> London -> Frankfurt -> Alpine Express",
            "sources": ["PostgreSQL", "MySQL", "S3/RustFS Parquet", "Kafka"],
            "sql_summary": (
                f"SELECT region_code, sectors, recipients_total, build_coverage_pct, wishes_matched_pct\n"
                f"FROM {OBS_SUMMARY_VIEW}\n"
                f"WHERE region_code = 'EUROPE_CENTRAL';"
            ),
            "sql_weather": (
                f"SELECT sector_id, alert_type, severity, wind_kts, visibility_m\n"
                f"FROM {OBS_WEATHER_VIEW}\n"
                f"ORDER BY event_ts DESC LIMIT 5;"
            ),
            "latency_ms": 33,
            "row_count": 1,
        },
        {
            "id": "boston",
            "label": "Boston · North America",
            "short_label": "Boston",
            "region_code": "NORTH_AMERICA_EAST",
            "lat": 42.36,
            "lon": -71.06,
            "camera_range_m": 6800000,
            "status": "NOMINAL",
            "recipients": "284,100,000",
            "build_coverage_pct": 99.1,
            "airspeed_kts": 216.8,
            "weather_summary": "Crisp Coastal Air · 18 kts · Clear Approach",
            "corridor_route": "Nuuk -> St. John's -> Boston -> New York",
            "sources": ["PostgreSQL", "MySQL", "S3/RustFS Parquet", "Kafka"],
            "sql_summary": (
                f"SELECT region_code, sectors, recipients_total, build_coverage_pct, elves_on_shift\n"
                f"FROM {OBS_SUMMARY_VIEW}\n"
                f"WHERE region_code = 'NORTH_AMERICA_EAST';"
            ),
            "sql_weather": (
                f"SELECT sector_id, alert_type, severity, wind_kts, visibility_m\n"
                f"FROM {OBS_WEATHER_VIEW}\n"
                f"WHERE sector_group = 'NORTH_ATLANTIC' ORDER BY event_ts DESC LIMIT 5;"
            ),
            "latency_ms": 36,
            "row_count": 1,
        },
        {
            "id": "tokyo",
            "label": "Tokyo · Asia-Pacific",
            "short_label": "Tokyo",
            "region_code": "ASIA_PACIFIC",
            "lat": 35.68,
            "lon": 139.65,
            "camera_range_m": 7800000,
            "status": "NOMINAL",
            "recipients": "618,200,000",
            "build_coverage_pct": 99.8,
            "airspeed_kts": 224.5,
            "weather_summary": "Clear Pacific Corridor · 12 kts · Completed Ahead of Schedule",
            "corridor_route": "Sydney -> Tokyo -> Seoul -> Polar Return",
            "sources": ["PostgreSQL", "MySQL", "S3/RustFS Parquet", "Kafka"],
            "sql_summary": (
                f"SELECT region_code, sectors, recipients_total, build_coverage_pct, nice_households_pct\n"
                f"FROM {OBS_SUMMARY_VIEW}\n"
                f"WHERE region_code = 'ASIA_PACIFIC';"
            ),
            "sql_weather": (
                f"SELECT sector_id, alert_type, severity, wind_kts, visibility_m\n"
                f"FROM {OBS_WEATHER_VIEW}\n"
                f"ORDER BY event_ts DESC LIMIT 5;"
            ),
            "latency_ms": 31,
            "row_count": 1,
        },
    ]


def _default_events(mode: str, latency_ms: int, regions_count: int) -> list:
    now_hhmmss = time.strftime("%H:%M:%S", time.gmtime())
    src_tag = "LIVE ZETARIS" if mode == "live" else "REHEARSAL"
    return [
        {"ts": now_hhmmss, "tag": "USL", "tone": "info", "message": f"Governed view north_pole_command_summary refreshed · {regions_count} regions · {latency_ms} ms ({src_tag})"},
        {"ts": now_hhmmss, "tag": "KAFKA", "tone": "alarm", "message": "NA-0412 Blizzard Gale Sev-5 detected (62 kts) · Query Director routed ALT-B northern bypass"},
        {"ts": now_hhmmss, "tag": "GOV", "tone": "info", "message": "Mrs. Claus persona verified (NP_MRS_CLAUS_OPS) · PII masked (nice_score / notes)"},
        {"ts": now_hhmmss, "tag": "ROUTE", "tone": "bypass", "message": "SANTA-01 Nuuk -> Reykjavik -> Edinburgh ALT-B corridor nominal · 214.6 kts"},
        {"ts": now_hhmmss, "tag": "QD", "tone": "info", "message": "Query Director pushed predicates down to PostgreSQL, MySQL, S3/RustFS Parquet & Kafka"},
        {"ts": now_hhmmss, "tag": "AUDIT", "tone": "info", "message": "4 live sources queried in place · zero ETL copies created · lineage receipt sealed"},
    ]


def _build_observatory_payload(client: live_bridge.ZetarisReadOnlyClient, source_req: str) -> Dict[str, Any]:
    req_mode = (source_req or "auto").strip().lower()
    if req_mode not in ("auto", "live", "rehearsal"):
        req_mode = "auto"

    sectors = _rehearsal_sectors()
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    zetaris_url = client.base_url or live_bridge.DEFAULT_ZETARIS_URL
    live_notice: Optional[str] = None
    actual_mode = "rehearsal"
    latency_ms = 38
    row_count = 12
    global_readiness = 99.4
    airspeed_kts = 214.6

    want_live = (req_mode == "live") or (req_mode == "auto" and client.has_valid_credentials())
    if want_live:
        now_m = time.monotonic()
        if _OBS_CACHE["payload"] is not None and (now_m - _OBS_CACHE["ts"]) < 6.0:
            cached = json.loads(json.dumps(_OBS_CACHE["payload"]))
            cached["requested_source"] = req_mode
            return cached

        if not client.has_valid_credentials():
            live_notice = "Live Zetaris credentials not configured in stack/.env — showing Rehearsal Preview."
        else:
            q_sum = (
                f"SELECT region_code, sectors, recipients_total, "
                f"ROUND(build_coverage_pct, 1) AS build_coverage_pct, elves_on_shift "
                f"FROM {OBS_SUMMARY_VIEW} ORDER BY recipients_total DESC LIMIT 12"
            )
            q_wx = (
                f"SELECT sector_id, sector_group, alert_type, severity, wind_kts, visibility_m, reroute_required "
                f"FROM {OBS_WEATHER_VIEW} ORDER BY severity DESC, event_ts DESC LIMIT 10"
            )
            code_s, body_s, lat_s = client.run_select(q_sum, limit=12, timeout=4.0)
            if code_s == 200:
                sum_rows = live_bridge.rows_from_zetaris_body(body_s)
                code_w, body_w, lat_w = client.run_select(q_wx, limit=10, timeout=3.0)
                wx_rows = live_bridge.rows_from_zetaris_body(body_w) if code_w == 200 else []
                actual_mode = "live"
                latency_ms = max(1, int(lat_s))
                row_count = len(sum_rows) or 12

                # Merge live Zetaris regional numbers into sector cards
                by_reg = {str(r.get("region_code") or "").upper(): r for r in sum_rows}
                total_recip = sum(int(float(r.get("recipients_total") or 0)) for r in sum_rows)
                covs = [float(r.get("build_coverage_pct") or 0) for r in sum_rows if r.get("build_coverage_pct") is not None]
                if covs:
                    global_readiness = round(sum(covs) / len(covs), 1)
                if total_recip > 0:
                    sectors[0]["recipients"] = f"{total_recip:,}"
                sectors[0]["build_coverage_pct"] = global_readiness
                sectors[0]["latency_ms"] = latency_ms
                sectors[0]["row_count"] = row_count

                top_wx = wx_rows[0] if wx_rows else None
                for sec in sectors[1:]:
                    sec["latency_ms"] = latency_ms
                    r = by_reg.get(sec["region_code"].upper())
                    if r:
                        rc = int(float(r.get("recipients_total") or 0))
                        if rc > 0:
                            sec["recipients"] = f"{rc:,}"
                        if r.get("build_coverage_pct") is not None:
                            sec["build_coverage_pct"] = round(float(r["build_coverage_pct"]), 1)
                        sec["row_count"] = 1
                    if sec["id"] == "edinburgh" and top_wx:
                        w_kts = top_wx.get("wind_kts") or 62
                        sev = top_wx.get("severity") or 5
                        sec["weather_summary"] = f"Live Kafka {top_wx.get('alert_type') or 'Blizzard'} Sev {sev} · {w_kts} kts · ALT-B"
            else:
                live_notice = f"Live Zetaris unreachable (HTTP {code_s}) — displaying Rehearsal Preview."

    payload = {
        "ok": True,
        "mode": actual_mode,
        "requested_source": req_mode,
        "live_notice": live_notice,
        "zetaris_url": zetaris_url,
        "updated_utc": now_iso,
        "latency_ms": latency_ms,
        "row_count": row_count,
        "kpis": {
            "active_corridor": "NORTH ATLANTIC · ALT-B",
            "sleigh_airspeed_kts": airspeed_kts,
            "global_readiness_pct": global_readiness,
            "sources_queried": "4 Live Sources",
            "sources_detail": "PostgreSQL · MySQL · S3/RustFS Parquet · Kafka",
        },
        "sectors": sectors,
        "events": _default_events(actual_mode, latency_ms, row_count),
    }
    if actual_mode == "live":
        _OBS_CACHE["ts"] = time.monotonic()
        _OBS_CACHE["payload"] = json.loads(json.dumps(payload))
    return payload


class Order08HTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(
        self,
        server_address,
        handler_cls,
        *,
        snapshot_fn: Optional[Callable[[float], Dict[str, Any]]] = None,
        regional_summary_fn: Optional[Callable[[float], Dict[str, Any]]] = None,
    ):
        super().__init__(server_address, handler_cls)
        self.live_client = live_bridge.ZetarisReadOnlyClient()
        self.snapshot_fn = snapshot_fn
        self.regional_summary_fn = regional_summary_fn


class Order08Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _get_snapshot(self, timeout: float, *, use_cache: bool = True) -> Dict[str, Any]:
        srv: Order08HTTPServer = self.server  # type: ignore[assignment]
        if srv.snapshot_fn is not None:
            return srv.snapshot_fn(timeout)
        return live_bridge.fetch_live_snapshot(client=srv.live_client, timeout=timeout, use_cache=use_cache)

    def _get_regional_summary(self, timeout: float, *, use_cache: bool = True) -> Dict[str, Any]:
        srv: Order08HTTPServer = self.server  # type: ignore[assignment]
        if srv.regional_summary_fn is not None:
            return srv.regional_summary_fn(timeout)
        return live_bridge.fetch_regional_summary(client=srv.live_client, timeout=timeout, use_cache=use_cache)

    def _send_json(self, payload: Dict[str, Any], status: int = 200) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _handle_sse(self, query: Dict[str, list]) -> None:
        try:
            interval = float((query.get("interval") or ["2.0"])[0])
        except ValueError:
            interval = 2.0
        interval = max(0.5, min(interval, 30.0))

        try:
            timeout = float((query.get("timeout") or [str(live_bridge.DEFAULT_TIMEOUT_SECONDS)])[0])
        except ValueError:
            timeout = live_bridge.DEFAULT_TIMEOUT_SECONDS
        timeout = max(1.0, min(timeout, 15.0))

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-store")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        try:
            while True:
                snap = self._get_snapshot(timeout)
                frame = f"event: snapshot\ndata: {json.dumps(snap, ensure_ascii=False)}\n\n".encode("utf-8")
                self.wfile.write(frame)
                self.wfile.flush()
                time.sleep(interval)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            return

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        if path == "/health":
            srv: Order08HTTPServer = self.server  # type: ignore[assignment]
            self._send_json({
                "ok": True,
                "master_url": f"http://localhost:{os.environ.get('MASTER_PORT', '8500')}",
                "order": "08",
                "liveBridge": True,
                "endpoint": srv.live_client.endpoint,
                "persona": live_bridge.VERIFIED_NAV_ROLE,
                "readOnly": True,
                "cacheSeconds": srv.live_client.cache_ttl_seconds,
                "waypointsSource": srv.live_client.env.get("NP_ROUTE_WAYPOINTS_TABLE", live_bridge.DEFAULT_WAYPOINTS_TABLE),
                "regionalSummaryEndpoint": "/api/regional-summary",
                "observatoryEndpoint": "/api/observatory",
                "mode": "live" if srv.live_client.has_valid_credentials() else "rehearsal",
                "zetaris_url": srv.live_client.base_url,
            })
            return

        if path == "/api/observatory":
            srv: Order08HTTPServer = self.server  # type: ignore[assignment]
            src = (query.get("source") or ["auto"])[0]
            payload = _build_observatory_payload(srv.live_client, src)
            self._send_json(payload, status=200)
            return

        if path == "/api/live-snapshot":
            try:
                timeout = float((query.get("timeout") or [str(live_bridge.DEFAULT_TIMEOUT_SECONDS)])[0])
            except ValueError:
                timeout = live_bridge.DEFAULT_TIMEOUT_SECONDS
            timeout = max(1.0, min(timeout, 15.0))
            nocache = (query.get("nocache") or ["0"])[0] in ("1", "true", "yes")
            snap = self._get_snapshot(timeout, use_cache=not nocache)
            self._send_json(snap, status=200)
            return

        if path == "/api/regional-summary":
            try:
                timeout = float((query.get("timeout") or [str(live_bridge.DEFAULT_TIMEOUT_SECONDS)])[0])
            except ValueError:
                timeout = live_bridge.DEFAULT_TIMEOUT_SECONDS
            timeout = max(1.0, min(timeout, 25.0))
            nocache = (query.get("nocache") or ["0"])[0] in ("1", "true", "yes")
            summary = self._get_regional_summary(timeout, use_cache=not nocache)
            self._send_json(summary, status=200)
            return

        if path == "/api/live-stream":
            self._handle_sse(query)
            return

        super().do_GET()

    def log_message(self, fmt, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description="Order 08 Playable Proof & Read-Only Live Zetaris Bridge")
    parser.add_argument("--port", type=int, default=int(os.environ.get("ORDER08_PORT", "8528")))
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()
    srv = Order08HTTPServer((args.host, args.port), Order08Handler)
    print(
        f"Order 08 Playable Proof serving at http://{args.host}:{args.port}/ "
        f"(rehearsal + ?source=live read-only bridge -> {srv.live_client.endpoint})",
        flush=True,
    )
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
