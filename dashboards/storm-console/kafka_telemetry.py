#!/usr/bin/env python3
"""Live Kafka / Zetaris Weather Telemetry Server & Deterministic Replay Feed
for the North Pole Observatory Atlantic Storm Telemetry Console (:8540).

Supports:
  1. Live Zetaris/Kafka mode (/api/telemetry?source=live) querying live weather_alerts_stream
     and sleigh_telemetry_stream in place via Zetaris REST SQL (resolving NP_ENV_FILE,
     stack/.env, and repo .env) with clean HTTP 200 fallback to Rehearsal Preview +
     inline status notice when credentials or live stack are unavailable.
  2. Live SSE streaming mode (/api/stream) + JSON snapshot (/api/telemetry?source=rehearsal)
  3. Static asset serving for deterministic 24 fps Playwright capture (/?mode=capture)
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import re
import threading
import time
import urllib.parse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

TOPIC = "north_atlantic_wx_stream"
CORRIDOR = "GREENLAND -> SCOTLAND CORRIDOR"
ASSET_ID = "SANTA-01"
BASE_OFFSET = 482910
DEFAULT_ZETARIS_URL = "http://localhost:3000"
TOKEN_TTL_SECONDS = 11 * 60
LIVE_CACHE_TTL_SECONDS = 3.0


def _read_env_file(path: Path) -> Dict[str, str]:
    out: Dict[str, str] = {}
    try:
        with path.open("r", encoding="utf-8") as fh:
            for line in fh:
                s = line.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
    except OSError:
        return out
    return out


def load_config() -> Dict[str, str]:
    base = Path(__file__).resolve().parent
    repo_root = base.parent.parent
    candidates: List[Path] = []
    explicit = os.environ.get("NP_ENV_FILE", "").strip()
    if explicit:
        candidates.append(Path(explicit))
    candidates.extend([
        repo_root / "stack" / ".env",
        repo_root / ".env",
        base.parent / ".env",
        base / ".env",
    ])
    merged: Dict[str, str] = {}
    for cand in candidates:
        if cand.is_file():
            merged.update(_read_env_file(cand))
            merged["_ENV_PATH"] = str(cand)
            break
    for k, v in os.environ.items():
        if v != "":
            merged[k] = v
    merged.setdefault("ZETARIS_URL", DEFAULT_ZETARIS_URL)
    merged.setdefault("NP_WEATHER_STREAM_TABLE", "weather_alerts_stream")
    merged.setdefault("NP_SLEIGH_STREAM_TABLE", "sleigh_telemetry_stream")
    return merged


def _valid_cred(val: Optional[str]) -> bool:
    v = (val or "").strip()
    return bool(v) and v.upper() != "REPLACE_ME" and "YOUR_" not in v.upper()


class LiveTelemetryClient:
    """Thread-safe, strictly read-only Zetaris SQL client for Storm Console live telemetry."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.env: Dict[str, str] = load_config()
        self._token: Optional[Tuple[str, str, float]] = None
        self._cache: Tuple[float, Optional[Dict[str, Any]], str] = (0.0, None, "")

    @property
    def base_url(self) -> str:
        return self.env.get("ZETARIS_URL", DEFAULT_ZETARIS_URL).rstrip("/")

    def reload_config(self) -> None:
        self.env = load_config()

    def _scrub(self, text: Any) -> str:
        s = str(text)
        s = re.sub(r"eyJ[\w-]+\.[\w-]+\.[\w-]+", "<jwt>", s)
        return re.sub(r'(?i)(password|secret\w*|token)(\W{1,4})[^\s\'",)]+', r"\1\2<redacted>", s)

    def _http(
        self,
        path: str,
        *,
        method: str = "GET",
        payload: Optional[Dict[str, Any]] = None,
        token: Optional[str] = None,
        org: Optional[str] = None,
        timeout: float = 5.0,
    ) -> Tuple[int, Any]:
        url = f"{self.base_url}{path}"
        headers: Dict[str, str] = {"Accept": "application/json"}
        data: Optional[bytes] = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if token:
            headers["Authorization"] = f"Bearer {token}"
        if org:
            headers["x-org-id"] = str(org)
        req = Request(url, data=data, headers=headers, method=method)
        try:
            with urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                try:
                    return resp.status, json.loads(raw)
                except json.JSONDecodeError:
                    return resp.status, raw
        except HTTPError as exc:
            raw = exc.read().decode("utf-8", errors="replace") if exc.fp else str(exc)
            try:
                return exc.code, json.loads(raw)
            except json.JSONDecodeError:
                return exc.code, raw
        except URLError as exc:
            return 0, f"unreachable: {exc.reason}"
        except Exception as exc:
            return 0, f"error: {exc}"

    def _credentials(self) -> Tuple[str, str]:
        for ek, pk in (
            ("NP_Z_SANTA_EMAIL", "NP_Z_SANTA_PASSWORD"),
            ("ZETARIS_ADMIN_EMAIL", "ZETARIS_ADMIN_PASSWORD"),
        ):
            e = self.env.get(ek, "").strip()
            p = self.env.get(pk, "").strip()
            if _valid_cred(e) and _valid_cred(p):
                return e, p
        return "", ""

    def has_credentials(self) -> bool:
        e, p = self._credentials()
        if not e or not p:
            self.reload_config()
            e, p = self._credentials()
        return bool(e and p)

    def _ensure_login(self, force: bool = False) -> Tuple[bool, str, str, str]:
        now = time.time()
        with self._lock:
            if not force and self._token and self._token[2] > now:
                return True, "", self._token[0], self._token[1]
        email, password = self._credentials()
        if not email or not password:
            self.reload_config()
            email, password = self._credentials()
        if not email or not password:
            return False, "Missing Zetaris credentials in stack/.env (run python3 stack/init_env.py)", "", ""
        code, body = self._http(
            "/api/auth/login",
            method="POST",
            payload={"username": email, "password": password},
            timeout=5.0,
        )
        if code != 200 or not isinstance(body, dict):
            return False, f"Zetaris login failed (HTTP {code}): {self._scrub(body)[:140]}", "", ""
        tok = (
            body.get("idToken")
            or body.get("token")
            or body.get("accessToken")
            or (body.get("data") or {}).get("token")
            or (body.get("data") or {}).get("accessToken")
            or ""
        )
        org = (
            body.get("orgId")
            or body.get("organizationId")
            or (body.get("user") or {}).get("orgId")
            or (body.get("data") or {}).get("orgId")
            or ""
        )
        if not tok:
            return False, "Zetaris login response missing bearer token", "", ""
        with self._lock:
            self._token = (str(tok), str(org), now + TOKEN_TTL_SECONDS)
        return True, "", str(tok), str(org)

    def _run_sql(self, sql: str, limit: int = 20) -> Tuple[bool, List[Dict[str, Any]], float, str]:
        t0 = time.perf_counter()
        ok, err, tok, org = self._ensure_login()
        if not ok:
            return False, [], round((time.perf_counter() - t0) * 1000.0, 1), err
        code, body = self._http(
            "/api/proxy/sql-editor/sqls/run-query",
            method="POST",
            payload={"sql": sql, "limit": limit},
            token=tok,
            org=org,
            timeout=6.0,
        )
        if code == 401:
            ok2, err2, tok2, org2 = self._ensure_login(force=True)
            if ok2:
                code, body = self._http(
                    "/api/proxy/sql-editor/sqls/run-query",
                    method="POST",
                    payload={"sql": sql, "limit": limit},
                    token=tok2,
                    org=org2,
                    timeout=6.0,
                )
        lat = round((time.perf_counter() - t0) * 1000.0, 1)
        if code != 200 or not isinstance(body, dict):
            return False, [], lat, f"SQL query failed (HTTP {code}): {self._scrub(body)[:140]}"
        headers = body.get("headers") or body.get("columns") or []
        raw_rows = body.get("data") or body.get("rows") or []
        rows: List[Dict[str, Any]] = []
        for r in raw_rows:
            if isinstance(r, dict):
                rows.append(r)
            elif isinstance(r, (list, tuple)) and headers:
                rows.append({str(headers[i]): r[i] for i in range(min(len(headers), len(r)))})
        return True, rows, lat, ""

    def fetch_live_telemetry(self) -> Tuple[bool, Optional[Dict[str, Any]], str]:
        now = time.monotonic()
        with self._lock:
            ts, cached, last_err = self._cache
            if (now - ts) < LIVE_CACHE_TTL_SECONDS:
                return (cached is not None), cached, last_err

        usl_ns = "lightning.metastore.northpole_gov.command"
        wx_raw = (self.env.get("NP_WEATHER_STREAM_TABLE") or "weather_alerts_stream").strip()
        tel_raw = (self.env.get("NP_SLEIGH_STREAM_TABLE") or "sleigh_telemetry_stream").strip()
        wx_tbl = wx_raw if "." in wx_raw else f"{usl_ns}.{wx_raw}"
        tel_tbl = tel_raw if "." in tel_raw else f"{usl_ns}.{tel_raw}"

        q_wx = (
            f"SELECT sector_id, sector_group, alert_type, severity, wind_kts, visibility_m, reroute_required, event_ts "
            f"FROM {wx_tbl} ORDER BY severity DESC, event_ts DESC LIMIT 12"
        )
        q_tel = (
            f"SELECT COUNT(*) AS total_events, ROUND(AVG(airspeed_kts), 1) AS avg_airspeed_kts, "
            f"ROUND(AVG(reindeer_fatigue_pct), 1) AS avg_fatigue_pct FROM {tel_tbl}"
        )

        ok_wx, wx_rows, lat_wx, err_wx = self._run_sql(q_wx, limit=12)
        if not ok_wx:
            with self._lock:
                self._cache = (now, None, err_wx)
            return False, None, err_wx

        ok_tel, tel_rows, lat_tel, _ = self._run_sql(q_tel, limit=5)
        tel_row = tel_rows[0] if (ok_tel and tel_rows) else {}

        # Derive live telemetry metrics from real Zetaris Kafka stream rows
        if wx_rows:
            winds = [float(r.get("wind_kts") or 0) for r in wx_rows if r.get("wind_kts") is not None]
            sevs = [int(float(r.get("severity") or 2)) for r in wx_rows if r.get("severity") is not None]
            viss = [float(r.get("visibility_m") or 2400) for r in wx_rows if r.get("visibility_m") is not None]
            wind_kts = max(winds) if winds else 28.0
            sev = max(sevs) if sevs else 2
            vis_m = int(min(viss)) if viss else 2400
        else:
            wind_kts, sev, vis_m = 24.5, 2, 4200

        sev = max(1, min(5, sev))
        sev_label = {1: "NOMINAL", 2: "MODERATE", 3: "ELEVATED", 4: "SEVERE", 5: "CRITICAL"}[sev]
        surge = max(0.0, min(1.0, (wind_kts - 24.0) / 36.0))
        pressure_hpa = round(max(940.0, min(1015.0, 1006.0 - surge * 58.0)), 1)
        pressure_rate = round(-1.5 - surge * 16.5, 1)
        icing_temp_c = round(-4.0 - surge * 20.0, 1)
        icing_pct = round(max(0.1, min(0.96, 0.14 + surge * 0.80)), 3)

        fatigue = float(tel_row.get("avg_fatigue_pct") or (14.0 + surge * 20.0))
        lift_margin = int(round(max(16.0, min(95.0, 92.0 - surge * 64.0 - max(0.0, fatigue - 15.0) * 0.4))))
        total_events = int(float(tel_row.get("total_events") or len(wx_rows)))
        bank_deg = round(math.sin(now * 2.4) * (2.0 + surge * 10.5), 1)
        pitch_deg = round(math.cos(now * 1.9) * (1.0 + surge * 4.5), 1)

        # Build 3 sector tiles from real rows (falling back to NA-0412..0414 if fewer than 3 distinct sectors)
        seen_sectors: Dict[str, Dict[str, Any]] = {}
        for idx, r in enumerate(wx_rows):
            sid = str(r.get("sector_id") or f"NA-041{2 + idx}")
            if sid in seen_sectors:
                continue
            s_wind = round(float(r.get("wind_kts") or wind_kts), 1)
            s_sev = max(1, min(5, int(float(r.get("severity") or sev))))
            s_hpa = round(max(942.0, 1005.0 - max(0.0, (s_wind - 24.0) / 36.0) * 56.0), 1)
            seen_sectors[sid] = {
                "sector_id": sid,
                "partition": len(seen_sectors),
                "wind_kts": s_wind,
                "pressure_hpa": s_hpa,
                "severity": s_sev,
                "status": "SEV 5" if s_sev >= 5 else ("ALERT" if s_sev >= 4 else "WATCH"),
            }
            if len(seen_sectors) >= 3:
                break
        sectors = list(seen_sectors.values())
        while len(sectors) < 3:
            i = len(sectors)
            sectors.append({
                "sector_id": f"NA-041{2 + i}",
                "partition": i,
                "wind_kts": round(wind_kts, 1),
                "pressure_hpa": pressure_hpa,
                "severity": sev,
                "status": "SEV 5" if sev >= 5 else ("ALERT" if sev >= 4 else "WATCH"),
            })

        payload = {
            "ok": True,
            "live": True,
            "mode": "live",
            "provenance_badge": "LIVE ZETARIS · KAFKA",
            "zetaris_url": self.base_url,
            "schema_version": "zetaris.wx.telemetry.v1",
            "topic": self.env.get("NP_KAFKA_WEATHER_TOPIC", "northpole.weather_alerts"),
            "partition": 0,
            "offset": BASE_OFFSET + total_events,
            "events_per_sec": max(120, int(total_events / 10) if total_events > 0 else 420),
            "latency_ms": int(round(lat_wx)),
            "timestamp_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
            "asset_id": ASSET_ID,
            "corridor": CORRIDOR,
            "query_engine": "Zetaris Query Director",
            "semantic_layer": "Unified Semantic Layer",
            "access_mode": "Live Kafka Queried In Place (Read-Only)",
            "wake": 1.0,
            "surge": round(surge, 4),
            "metrics": {
                "crosswind_kts": round(wind_kts, 1),
                "severity_level": sev,
                "severity_label": sev_label,
                "barometric_hpa": pressure_hpa,
                "barometric_rate_hpa_hr": pressure_rate,
                "visibility_m": vis_m,
                "icing_temp_c": icing_temp_c,
                "icing_index": icing_pct,
                "icing_label": "SEVERE" if icing_pct > 0.72 else ("MODERATE" if icing_pct > 0.42 else "TRACE"),
                "lift_margin_pct": lift_margin,
                "bank_deg": bank_deg,
                "pitch_deg": pitch_deg,
            },
            "sectors": sectors,
        }
        with self._lock:
            self._cache = (now, payload, "")
        return True, payload, ""


_LIVE_CLIENT = LiveTelemetryClient()


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def evaluate_telemetry(t_sec: float) -> Dict[str, Any]:
    """Evaluate the 6.0-second North Atlantic storm escalation telemetry curve."""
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

    bank_deg = (
        math.sin(t * 2.7) * 1.8 * (1.0 - surge)
        + (math.sin(t * 3.4) * 12.5 + math.sin(t * 7.8) * 4.2) * surge
    )
    pitch_deg = (
        math.cos(t * 2.1) * 0.9 * (1.0 - surge)
        + (math.sin(t * 4.1 + 0.6) * 5.4 + math.cos(t * 8.9) * 1.6) * surge
    )

    if wind_kts < 34:
        sev, sev_label = 2, "MODERATE"
    elif wind_kts < 45:
        sev, sev_label = 3, "ELEVATED"
    elif wind_kts < 54:
        sev, sev_label = 4, "SEVERE"
    else:
        sev, sev_label = 5, "CRITICAL"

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
        "ok": True,
        "live": False,
        "mode": "rehearsal",
        "provenance_badge": "REHEARSAL PREVIEW",
        "zetaris_url": _LIVE_CLIENT.base_url,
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


def get_telemetry_payload(source: str = "rehearsal") -> Dict[str, Any]:
    src = (source or "rehearsal").strip().lower()
    if src == "live":
        ok, live_data, err = _LIVE_CLIENT.fetch_live_telemetry()
        if ok and live_data is not None:
            return live_data
        t_mod = time.monotonic() % 6.0
        fb = evaluate_telemetry(t_mod)
        fb["live"] = False
        fb["live_requested"] = True
        fb["live_unavailable"] = True
        fb["mode"] = "rehearsal"
        fb["provenance_badge"] = "REHEARSAL · LIVE UNAVAILABLE"
        fb["error"] = err
        fb["live_notice"] = (
            f"Live Zetaris/Kafka ({_LIVE_CLIENT.base_url}) unavailable: {err}. "
            "Running smooth Rehearsal Telemetry — configure stack/.env and start the live stack (docker compose up) for real Kafka data."
        )
        return fb
    return evaluate_telemetry(time.monotonic() % 6.0)


def export_sample_stream(out_path: Path) -> None:
    """Write a sample Kafka JSONL stream (144 frames @ 24fps) for inspection or offline replay."""
    frames: List[Dict[str, Any]] = [evaluate_telemetry(i / 24.0) for i in range(144)]
    out_path.write_text(json.dumps({"topic": TOPIC, "frames": frames}, indent=2), encoding="utf-8")


class StormConsoleHandler(SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        if not os.environ.get("STORM_CONSOLE_QUIET"):
            super().log_message(format, *args)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        path = parsed.path

        if path in ("/health", "/api/health"):
            payload = json.dumps({
                "ok": True,
                "master_url": f"http://localhost:{os.environ.get('MASTER_PORT', '8500')}",
                "service": "North Atlantic Storm Telemetry Console",
                "mode": "live" if _LIVE_CLIENT.has_credentials() else "rehearsal",
                "zetaris_url": _LIVE_CLIENT.base_url,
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

        if path == "/api/telemetry":
            source = (qs.get("source") or ["rehearsal"])[0]
            payload = json.dumps(get_telemetry_payload(source)).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        if path == "/api/stream":
            source = (qs.get("source") or ["rehearsal"])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            try:
                while True:
                    evt = json.dumps(get_telemetry_payload(source))
                    self.wfile.write(f"data: {evt}\n\n".encode("utf-8"))
                    self.wfile.flush()
                    time.sleep(0.25 if source == "live" else 0.08)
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
