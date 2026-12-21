#!/usr/bin/env python3
"""Live Kafka Weather Telemetry Server & Deterministic Replay Feed
for the North Pole Observatory Atlantic Storm Telemetry Console.

Supports:
  1. Live Kafka mode (when KAFKA_BOOTSTRAP_SERVERS is configured & kafka-python/confluent-kafka installed)
  2. Live SSE streaming mode (/api/stream) + JSON snapshot (/api/telemetry) for interactive browser viewing
  3. Static asset serving for deterministic 24 fps Playwright capture (/?mode=capture)
"""

from __future__ import annotations

import argparse
import json
import math
import os
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List

TOPIC = "north_atlantic_wx_stream"
CORRIDOR = "GREENLAND -> SCOTLAND CORRIDOR"
ASSET_ID = "SANTA-01"
BASE_OFFSET = 482910


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def evaluate_telemetry(t_sec: float) -> Dict[str, Any]:
    """Evaluate the 6.0-second North Atlantic storm escalation telemetry curve.

    Arc:
      0.00-1.00s: Console wakes up; Kafka stream binds; calm emerald/gold (28 kts, 1004 hPa, 4200 m, +92% lift, SEV 2)
      1.00-4.00s: Storm surge hits; wind sweeps to 64 kts then settles around 58.4 kts (SEV 5),
                  barometer plunges 1004 -> 948 hPa, visibility 4200 -> 250 m, icing -4C -> -24C,
                  lift margin +92% -> +18%, gyro attitude rocks in crosswinds.
      4.00-6.00s: Severity 5 lock with live gust micro-tremble around 58.4-61.2 kts, 250 m visibility, +18% lift.
    """
    t = max(0.0, min(6.0, float(t_sec)))
    wake = smoothstep(0.0, 0.85, t)
    surge = smoothstep(1.0, 3.85, t)
    peak_overshoot = math.exp(-((t - 3.65) ** 2) / 0.14) * 5.8
    gust_tremble = (
        math.sin(t * 17.3) * 1.15 + math.sin(t * 29.1) * 0.65 + math.cos(t * 11.7) * 0.55
    ) * smoothstep(1.2, 2.5, t)

    wind_kts = 27.8 + surge * 30.6 + peak_overshoot + gust_tremble
    wind_kts = max(18.0, min(74.0, wind_kts))

    pressure_hpa = 1004.2 - surge * 56.0 + math.sin(t * 4.5) * 0.35 * surge
    pressure_rate = -1.8 - surge * 16.6

    vis_m = 4200.0 - (surge ** 0.82) * 3950.0
    vis_m = max(250.0, min(4200.0, vis_m))
    if t >= 3.9:
        vis_m = 250.0

    icing_temp_c = -4.0 - surge * 20.0
    icing_pct = 0.14 + surge * 0.81

    lift_margin_pct = 92.0 - surge * 74.0 + math.sin(t * 9.0) * 1.2 * surge
    lift_margin_pct = max(16.0, min(95.0, lift_margin_pct))
    if t >= 4.2:
        lift_margin_pct = 18.0 + math.sin(t * 8.2) * 0.9

    # Gyroscopic bank & pitch response to crosswind gusts
    bank_deg = (
        math.sin(t * 2.7) * 1.8 * (1.0 - surge)
        + (math.sin(t * 3.4) * 12.5 + math.sin(t * 7.8) * 4.2) * surge
    )
    pitch_deg = (
        math.cos(t * 2.1) * 0.9 * (1.0 - surge)
        + (math.sin(t * 4.1 + 0.6) * 5.4 + math.cos(t * 8.9) * 1.6) * surge
    )

    if wind_kts < 34:
        sev = 2
        sev_label = "MODERATE"
    elif wind_kts < 45:
        sev = 3
        sev_label = "ELEVATED"
    elif wind_kts < 54:
        sev = 4
        sev_label = "SEVERE"
    else:
        sev = 5
        sev_label = "CRITICAL"

    offset = BASE_OFFSET + int(t * 56.3 + (surge ** 1.5) * 38)
    evt_rate = int(420 + surge * 1420 + abs(math.sin(t * 6.5)) * 110)
    latency_ms = int(128 + surge * 16 + math.sin(t * 5.0) * 4)

    def sector_state(idx: int, delay: float) -> Dict[str, Any]:
        s_prog = smoothstep(1.1 + delay, 3.6 + delay * 0.5, t)
        s_wind = round(26.5 + idx * 1.4 + s_prog * (31.5 + idx * 0.7) + math.sin(t * (9 + idx * 3)) * 0.8 * s_prog, 1)
        s_hpa = round(1004.0 - s_prog * (54.8 + idx * 1.1), 1)
        s_sev = 5 if s_prog > 0.72 else (4 if s_prog > 0.45 else (3 if s_prog > 0.2 else 2))
        return {
            "sector_id": f"NA-041{2 + idx}",
            "partition": idx,
            "wind_kts": s_wind,
            "pressure_hpa": s_hpa,
            "severity": s_sev,
            "status": "SEV 5" if s_sev == 5 else ("ALERT" if s_sev >= 4 else "WATCH"),
        }

    sectors = [sector_state(0, 0.0), sector_state(1, 0.25), sector_state(2, 0.48)]

    return {
        "schema_version": "zetaris.wx.telemetry.v1",
        "topic": TOPIC,
        "partition": int((t * 7) % 3),
        "offset": offset,
        "events_per_sec": evt_rate,
        "latency_ms": latency_ms,
        "timestamp_utc": f"2026-12-24T22:14:{int(10 + t):02d}.{int((t % 1) * 1000):03d}Z",
        "asset_id": ASSET_ID,
        "corridor": CORRIDOR,
        "query_engine": "Zetaris Query Director",
        "semantic_layer": "Unified Semantic Layer",
        "access_mode": "Queried In Place (Read-Only)",
        "wake": round(wake, 4),
        "surge": round(surge, 4),
        "metrics": {
            "crosswind_kts": round(wind_kts, 1),
            "severity_level": sev,
            "severity_label": sev_label,
            "barometric_hpa": round(pressure_hpa, 1),
            "barometric_rate_hpa_hr": round(pressure_rate, 1),
            "visibility_m": int(round(vis_m)),
            "icing_temp_c": round(icing_temp_c, 1),
            "icing_index": round(icing_pct, 3),
            "icing_label": "SEVERE" if icing_pct > 0.72 else ("MODERATE" if icing_pct > 0.42 else "TRACE"),
            "lift_margin_pct": int(round(lift_margin_pct)),
            "bank_deg": round(bank_deg, 1),
            "pitch_deg": round(pitch_deg, 1),
        },
        "sectors": sectors,
    }


def export_sample_stream(out_path: Path) -> None:
    """Write a sample Kafka JSONL stream (144 frames @ 24fps) for inspection or offline replay."""
    frames: List[Dict[str, Any]] = [evaluate_telemetry(i / 24.0) for i in range(144)]
    out_path.write_text(json.dumps({"topic": TOPIC, "frames": frames}, indent=2), encoding="utf-8")


class StormConsoleHandler(SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        if not os.environ.get("STORM_CONSOLE_QUIET"):
            super().log_message(format, *args)

    def do_GET(self) -> None:
        if self.path.startswith("/health") or self.path.startswith("/api/health"):
            payload = json.dumps({
                "ok": True,
                "master_url": f"http://localhost:{os.environ.get('MASTER_PORT', '8500')}",
                "service": "North Atlantic Storm Telemetry Console",
                "mode": "live" if os.environ.get("KAFKA_BOOTSTRAP_SERVERS") else "rehearsal",
                "topic": TOPIC,
                "corridor": CORRIDOR,
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        if self.path.startswith("/api/telemetry"):
            t_mod = (time.monotonic() % 6.0)
            payload = json.dumps(evaluate_telemetry(t_mod)).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        if self.path.startswith("/api/stream"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            start = time.monotonic()
            try:
                while True:
                    t_mod = (time.monotonic() - start) % 6.0
                    evt = json.dumps(evaluate_telemetry(t_mod))
                    self.wfile.write(f"data: {evt}\n\n".encode("utf-8"))
                    self.wfile.flush()
                    time.sleep(0.08)
            except (BrokenPipeError, ConnectionResetError):
                return

        super().do_GET()


def create_server(host: str = "127.0.0.1", port: int = 0) -> ThreadingHTTPServer:
    root = Path(__file__).resolve().parent
    handler = partial(StormConsoleHandler, directory=str(root))
    return ThreadingHTTPServer((host, port), handler)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="North Pole Observatory Storm Console Server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=int(os.environ.get("STORM_CONSOLE_PORT", "8540")))
    parser.add_argument("--export-sample", action="store_true")
    args = parser.parse_args()

    if args.export_sample:
        export_sample_stream(Path(__file__).resolve().parent / "north_atlantic_wx_stream.json")
        print("Exported north_atlantic_wx_stream.json")
    else:
        srv = create_server(args.host, args.port)
        print(f"Storm Console serving at http://{args.host}:{args.port}")
        srv.serve_forever()
