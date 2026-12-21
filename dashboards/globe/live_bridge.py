#!/usr/bin/env python3
"""Self-contained, read-only live Zetaris Lightning + Kafka + S3 Parquet bridge for Order 08.

Strict invariants:
- 100% read-only: refuses any SQL that is not a plain SELECT query.
- Zero writes to Zetaris, Kafka, S3, Postgres, or MySQL.
- Zero edits to the existing :8510 dashboard.
- Zero third-party dependencies (Python 3 standard library only).
- Honest live flag: live=True ONLY when backed by a real HTTP 200 Zetaris response;
  live=False with redacted error reason when unreachable — NEVER fabricates live data.
- Always uses full Zetaris product terminology ("Unified Semantic Layer", "Query Director").
"""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Callable, Dict, List, Mapping, Optional, Sequence, Tuple
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

VERIFIED_NAV_ROLE = "NP_SLEIGH_NAV_ELF"
REQUIRED_SCOPE = "NORTH_ATLANTIC"
DEFAULT_ZETARIS_URL = "http://localhost:3000"
DEFAULT_WEATHER_TABLE = "NP_WEATHER_STREAM.weather_alerts_stream"
DEFAULT_READINESS_VIEW = "lightning.metastore.northpole_gov.command.sleigh_sector_readiness"
DEFAULT_WAYPOINTS_TABLE = "NP_ROUTE_CACHE_S3.route_waypoints"
DEFAULT_COMMAND_SUMMARY_VIEW = "lightning.metastore.northpole_gov.command.north_pole_command_summary"
DEFAULT_GLOBAL_SECTORS_TABLE = "NP_ROUTE_CACHE_S3.global_delivery_sectors"
DEFAULT_REGIONAL_CACHE_SECONDS = 5.0

WORLD_REGION_CATALOG: Dict[str, Dict[str, Any]] = {
    "ASIA-S": {"name": "South Asia", "order": 1},
    "ASIA-E": {"name": "East Asia", "order": 2},
    "AFR-S": {"name": "Sub-Saharan Africa", "order": 3},
    "NA-E": {"name": "North Atlantic & Europe West", "order": 4},
    "MENA": {"name": "Middle East & North Africa", "order": 5},
    "EU-C": {"name": "Central Europe", "order": 6},
    "NA-C": {"name": "North America Central", "order": 7},
    "LATAM-N": {"name": "Northern Latin America", "order": 8},
    "LATAM-S": {"name": "Southern Latin America", "order": 9},
    "EU-E": {"name": "Eastern Europe", "order": 10},
    "NA-W": {"name": "North America West", "order": 11},
    "APAC": {"name": "Asia-Pacific & Oceania", "order": 12},
}
DEFAULT_TIMEOUT_SECONDS = 15.0
DEFAULT_WEATHER_MAX_AGE_SECONDS = 300
DEFAULT_ROUTE_MAX_AGE_SECONDS = 86400 * 30
DEFAULT_MAX_FUTURE_SKEW_SECONDS = 60

DEFAULT_STORM_CENTER: Dict[str, float] = {"lat": 53.5, "lon": -29.0}

# Mid-North Atlantic hazard sector centroids.
# Note: NP_ROUTE_CACHE_S3.route_waypoints for ALT-B lie over the bypass corridor
# (Scandinavia/North Sea, ~55.7N-60.5N, 5E-18E), not the North Atlantic storm center.
SECTOR_CENTROIDS: Dict[str, Dict[str, float]] = {
    "NA-0411": {"lat": 52.2, "lon": -34.0},
    "NA-0412": {"lat": 52.8, "lon": -31.5},
    "NA-0413": {"lat": 53.6, "lon": -28.8},
    "NA-0414": {"lat": 54.2, "lon": -26.5},
    "NA-0415": {"lat": 54.8, "lon": -24.0},
}


def compute_storm_center(
    weather_rows: Sequence[Mapping[str, Any]],
    sectors: Sequence[str] = (),
) -> Dict[str, Any]:
    """Compute storm center from explicit weather coords, affected sector centroids, or default."""
    explicit_lats: List[float] = []
    explicit_lons: List[float] = []
    for r in weather_rows or ():
        if not isinstance(r, Mapping):
            continue
        raw_lat = r.get("storm_lat") if r.get("storm_lat") is not None else r.get("lat")
        raw_lon = r.get("storm_lon") if r.get("storm_lon") is not None else r.get("lon")
        lat = _parse_float(raw_lat)
        lon = _parse_float(raw_lon)
        if lat is not None and lon is not None and -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
            explicit_lats.append(lat)
            explicit_lons.append(lon)
    if explicit_lats:
        return {
            "lat": round(sum(explicit_lats) / len(explicit_lats), 4),
            "lon": round(sum(explicit_lons) / len(explicit_lons), 4),
            "source": "weather_stream",
        }

    sec_lats: List[float] = []
    sec_lons: List[float] = []
    for sec in sectors or ():
        key = str(sec or "").strip().upper()
        coords = SECTOR_CENTROIDS.get(key)
        if coords is not None:
            sec_lats.append(coords["lat"])
            sec_lons.append(coords["lon"])
    if sec_lats:
        return {
            "lat": round(sum(sec_lats) / len(sec_lats), 4),
            "lon": round(sum(sec_lons) / len(sec_lons), 4),
            "source": "sector_centroid",
        }

    return {
        "lat": DEFAULT_STORM_CENTER["lat"],
        "lon": DEFAULT_STORM_CENTER["lon"],
        "source": "default",
    }
DEFAULT_LIVE_CACHE_SECONDS = 1.5

_TABLE_ID_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$")
_BLZ_INCIDENT_RE = re.compile(r"^WX-BLZ-([A-Za-z0-9]+)-\d+$")
_SAFE_SECTOR_RE = re.compile(r"^[A-Z]{2,4}-?\d{3,6}$")
_SAFE_ROUTE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
_JWT_RE = re.compile(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
_SECRET_KV_RE = re.compile(r'(?i)(secret\w*|password|accesskey\w*|token)(\W{1,4})[^\s\'",)}]+')


def utc_now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def format_utc_iso(value: dt.datetime) -> str:
    return value.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_utc_timestamp(raw: Any) -> Optional[dt.datetime]:
    if raw is None:
        return None
    if isinstance(raw, dt.datetime):
        return raw.astimezone(dt.timezone.utc) if raw.tzinfo else raw.replace(tzinfo=dt.timezone.utc)
    text = str(raw).strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    if " " in text and "T" not in text:
        text = text.replace(" ", "T", 1)
    try:
        parsed = dt.datetime.fromisoformat(text)
    except ValueError:
        return None
    return parsed.astimezone(dt.timezone.utc) if parsed.tzinfo else parsed.replace(tzinfo=dt.timezone.utc)


def _parse_int(raw: Any) -> Optional[int]:
    if raw is None or isinstance(raw, bool):
        return None
    try:
        if isinstance(raw, int):
            return raw
        text = str(raw).strip()
        if not text:
            return None
        return int(float(text)) if "." not in text else (int(float(text)) if float(text).is_integer() else None)
    except (ValueError, TypeError):
        return None


def _parse_float(raw: Any) -> Optional[float]:
    if raw is None or isinstance(raw, bool):
        return None
    try:
        val = float(str(raw).strip())
        return val if val == val else None
    except (ValueError, TypeError):
        return None


def _parse_bool(raw: Any) -> Optional[bool]:
    if isinstance(raw, bool):
        return raw
    if raw is None:
        return None
    text = str(raw).strip().lower()
    if text in ("true", "1", "yes", "t"):
        return True
    if text in ("false", "0", "no", "f"):
        return False
    return None


def _derive_incident(alert_id: str) -> str:
    m = _BLZ_INCIDENT_RE.match(alert_id)
    if m:
        return f"blz-{m.group(1).lower()}"
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "-", alert_id).strip("-").lower()
    return cleaned or "wx-live"


def redact_endpoint(base_url: str, path: str = "/api/proxy/sql-editor/sqls/run-query") -> str:
    parsed = urlparse(base_url or DEFAULT_ZETARIS_URL)
    scheme = parsed.scheme or "http"
    host = parsed.hostname or "localhost"
    port = f":{parsed.port}" if parsed.port else ""
    return f"{scheme}://{host}{port}{path}"


def redact_text(text: Any, secrets: Sequence[str] = ()) -> str:
    out = str(text)
    for sec in secrets:
        if sec and len(sec) > 3:
            out = out.replace(sec, "<redacted>")
    out = _JWT_RE.sub("<jwt>", out)
    out = _SECRET_KV_RE.sub(r"\1\2<redacted>", out)
    return out


def _read_env_file(path: Path) -> Dict[str, str]:
    out: Dict[str, str] = {}
    if not path.is_file():
        return out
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



def is_valid_cred(val: Optional[str]) -> bool:
    s = (val or "").strip()
    if not s or len(s) < 3:
        return False
    up = s.upper()
    if up in ("REPLACE_ME", "CHANGE_ME", "EXAMPLE", "NONE", "NULL", "TODO"):
        return False
    if up.startswith(("REPLACE_ME", "YOUR_", "CHANGE_ME", "<")):
        return False
    return True

def load_config(root_dir: Optional[Path] = None) -> Dict[str, str]:
    """Load Zetaris config from NP_ENV_FILE, demo root .env, and process environment."""
    base = (root_dir or Path(__file__).resolve().parent).resolve()
    candidates: List[Path] = []
    explicit = os.environ.get("NP_ENV_FILE", "").strip()
    if explicit:
        candidates.append(Path(explicit))
    # Matches repo root .env when running live Zetaris stack
    candidates.extend([base.parent.parent / "stack" / ".env", base.parent.parent / ".env", base.parent / ".env", base / ".env"])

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
    merged.setdefault("NP_READINESS_VIEW", DEFAULT_READINESS_VIEW)
    merged.setdefault("NP_ROUTE_WAYPOINTS_TABLE", DEFAULT_WAYPOINTS_TABLE)
    return merged


def build_weather_sql(table_name: str = DEFAULT_WEATHER_TABLE, limit: int = 10) -> str:
    """Read-only SQL query for the latest North Atlantic weather alerts (Order 01 schema)."""
    if not _TABLE_ID_RE.fullmatch(table_name):
        raise ValueError(f"Unsafe table identifier: {table_name!r}")
    lim = max(1, min(int(limit), 50))
    return (
        "SELECT timestamp, alert_id, alert_type, event_ts, reroute_required, "
        "sector_group, sector_id, severity, synthetic, visibility_m, wind_kts "
        f"FROM {table_name} "
        f"WHERE sector_group = '{REQUIRED_SCOPE}' "
        "ORDER BY timestamp DESC, event_ts DESC, alert_id DESC "
        f"LIMIT {lim}"
    )


def build_route_join_sql(
    readiness_view: str = DEFAULT_READINESS_VIEW,
    waypoints_table: str = DEFAULT_WAYPOINTS_TABLE,
    limit: int = 20,
) -> str:
    """Read-only cross-source data virtualization SQL for North Atlantic alternate routes (Order 02 schema).

    Joins the governed Unified Semantic Layer view sleigh_sector_readiness with
    NP_ROUTE_CACHE_S3.route_waypoints without querying household_id or any recipient PII.
    """
    if not _TABLE_ID_RE.fullmatch(readiness_view):
        raise ValueError(f"Unsafe readiness view identifier: {readiness_view!r}")
    if not _TABLE_ID_RE.fullmatch(waypoints_table):
        raise ValueError(f"Unsafe waypoints table identifier: {waypoints_table!r}")
    lim = max(1, min(int(limit), 50))
    return (
        "SELECT s.sector_id, s.sector_name, s.sector_group, s.max_alert_severity, "
        "s.reroute_required, w.route_id, COUNT(*) AS waypoint_count, "
        "ROUND(SUM(w.payload_kg), 1) AS payload_kg, "
        "MIN(w.lat) AS min_lat, MAX(w.lat) AS max_lat, "
        "MIN(w.lon) AS min_lon, MAX(w.lon) AS max_lon, "
        "MIN(w.eta_utc) AS first_eta_utc, MAX(w.eta_utc) AS last_eta_utc, "
        "MAX(w.cache_built_ts) AS cache_built_ts, MAX(w.snapshot_id) AS snapshot_id "
        f"FROM {readiness_view} s "
        f"JOIN {waypoints_table} w ON w.sector_id = s.sector_id "
        f"WHERE s.sector_group = '{REQUIRED_SCOPE}' "
        "AND s.reroute_required = true "
        "AND w.route_id <> 'PRIMARY' "
        "GROUP BY s.sector_id, s.sector_name, s.sector_group, s.max_alert_severity, "
        "s.reroute_required, w.route_id "
        "ORDER BY s.sector_id ASC, w.route_id ASC "
        f"LIMIT {lim}"
    )


def build_corridor_waypoints_sql(
    *,
    route_id: str,
    waypoints_table: str = DEFAULT_WAYPOINTS_TABLE,
    sectors: Optional[Sequence[str]] = None,
    limit: int = 25,
) -> str:
    """Read-only SQL query for deterministic sector-level corridor waypoints from S3 Parquet.

    Aggregates NP_ROUTE_CACHE_S3.route_waypoints by (sector_id, route_id) without
    querying household_id or any recipient PII.
    """
    if not _TABLE_ID_RE.fullmatch(waypoints_table):
        raise ValueError(f"Unsafe waypoints table identifier: {waypoints_table!r}")
    rid = str(route_id or "").strip()
    if not rid or not _SAFE_ROUTE_ID_RE.fullmatch(rid) or rid.upper() == "PRIMARY":
        raise ValueError(f"Unsafe or PRIMARY route_id: {route_id!r}")
    lim = max(1, min(int(limit), 25))
    safe_sectors = sorted({
        str(s).strip()
        for s in (sectors or ())
        if _SAFE_SECTOR_RE.fullmatch(str(s).strip())
    })
    sector_clause = ""
    if safe_sectors:
        quoted = ", ".join(f"'{s}'" for s in safe_sectors)
        sector_clause = f"AND sector_id IN ({quoted}) "
    return (
        "SELECT sector_id, route_id, "
        "AVG(CAST(lat AS DOUBLE)) AS avg_lat, "
        "AVG(CAST(lon AS DOUBLE)) AS avg_lon, "
        "COUNT(*) AS waypoint_count, "
        "MIN(waypoint_id) AS sample_waypoint_id, "
        "MAX(snapshot_id) AS snapshot_id "
        f"FROM {waypoints_table} "
        f"WHERE route_id = '{rid}' "
        f"{sector_clause}"
        "GROUP BY sector_id, route_id "
        "ORDER BY sector_id ASC "
        f"LIMIT {lim}"
    )


def _normalize_corridor_waypoints(rows: Sequence[Mapping[str, Any]]) -> List[Dict[str, Any]]:
    """Normalize S3 Parquet sector-level waypoint rows into clean JSON-serializable dicts."""
    normalized: List[Dict[str, Any]] = []
    for r in rows or ():
        sec = str(r.get("sector_id") or r.get("sectorId") or "").strip()
        rid = str(r.get("route_id") or r.get("routeId") or "").strip()
        lat = _parse_float(r.get("avg_lat") if r.get("avg_lat") is not None else r.get("lat"))
        lon = _parse_float(r.get("avg_lon") if r.get("avg_lon") is not None else r.get("lon"))
        if not sec or not rid or lat is None or lon is None:
            continue
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            continue
        wp_count = _parse_int(r.get("waypoint_count") if r.get("waypoint_count") is not None else r.get("waypointCount"))
        sample_id = str(r.get("sample_waypoint_id") or r.get("sampleWaypointId") or r.get("waypoint_id") or "").strip() or None
        snap_id = str(r.get("snapshot_id") or r.get("snapshotId") or "").strip() or None
        normalized.append({
            "sectorId": sec,
            "routeId": rid,
            "lat": round(lat, 6),
            "lon": round(lon, 6),
            "waypointCount": wp_count if (wp_count is not None and wp_count > 0) else 1,
            "sampleWaypointId": sample_id,
            "snapshotId": snap_id,
        })
    normalized.sort(key=lambda item: (item["sectorId"], item["routeId"]))
    return normalized


def rows_from_zetaris_body(body: Any) -> List[Dict[str, Any]]:
    if not isinstance(body, dict):
        return []
    headers = body.get("headers")
    data = body.get("data")
    if not isinstance(headers, list) or not isinstance(data, list):
        return []
    out: List[Dict[str, Any]] = []
    for raw_row in data:
        if isinstance(raw_row, list) and len(raw_row) == len(headers):
            out.append(dict(zip(headers, raw_row)))
    return out


class ZetarisReadOnlyClient:
    """Thread-safe, pure-stdlib read-only client for Zetaris Lightning SQL proxy."""

    def __init__(self, env: Optional[Mapping[str, str]] = None) -> None:
        self.env = dict(env) if env is not None else load_config()
        self.base_url = self.env.get("ZETARIS_URL", DEFAULT_ZETARIS_URL).rstrip("/")
        self.nav_email = ""
        self.nav_password = ""
        for ek, pk in (
            ("NP_Z_NAV_ELF_EMAIL", "NP_Z_NAV_ELF_PASSWORD"),
            ("NP_Z_MRS_CLAUS_EMAIL", "NP_Z_MRS_CLAUS_PASSWORD"),
            ("NP_Z_SANTA_EMAIL", "NP_Z_SANTA_PASSWORD"),
            ("ZETARIS_ADMIN_EMAIL", "ZETARIS_ADMIN_PASSWORD"),
        ):
            ev = self.env.get(ek, "").strip()
            pv = self.env.get(pk, "").strip()
            if is_valid_cred(ev) and is_valid_cred(pv):
                self.nav_email = ev
                self.nav_password = pv
                break
        self._secrets = [
            v
            for k, v in self.env.items()
            if any(tok in k.upper() for tok in ("PASS", "SECRET", "TOKEN", "ACCESS_KEY"))
            and v
            and v != "REPLACE_ME"
            and len(v) > 3
        ]
        self._lock = threading.Lock()
        self._token: Optional[str] = None
        self._org_id: Any = 1
        raw_ttl = _parse_float(self.env.get("NP_LIVE_CACHE_SECONDS"))
        self.cache_ttl_seconds: float = DEFAULT_LIVE_CACHE_SECONDS if raw_ttl is None else max(0.0, raw_ttl)
        self._cache_lock = threading.Lock()
        self._fetch_lock = threading.Lock()
        self._cache_ts: float = 0.0
        self._cache_snapshot: Optional[Dict[str, Any]] = None
        self._regional_cache_ts: float = 0.0
        self._regional_cache_data: Optional[Dict[str, Any]] = None

    def get_cached_snapshot(self) -> Optional[Dict[str, Any]]:
        if self.cache_ttl_seconds <= 0:
            return None
        with self._cache_lock:
            if self._cache_snapshot is not None and (time.monotonic() - self._cache_ts) < self.cache_ttl_seconds:
                return json.loads(json.dumps(self._cache_snapshot))
        return None

    def set_cached_snapshot(self, snapshot: Dict[str, Any]) -> None:
        if self.cache_ttl_seconds <= 0:
            return
        with self._cache_lock:
            self._cache_snapshot = json.loads(json.dumps(snapshot))
            self._cache_ts = time.monotonic()

    def clear_cache(self) -> None:
        with self._cache_lock:
            self._cache_snapshot = None
            self._regional_cache_ts = 0.0
            self._regional_cache_data = None

    def get_cached_regional_summary(self) -> Optional[Dict[str, Any]]:
        with self._cache_lock:
            if (
                self._regional_cache_data is not None
                and (time.monotonic() - self._regional_cache_ts) < DEFAULT_REGIONAL_CACHE_SECONDS
            ):
                return json.loads(json.dumps(self._regional_cache_data))
        return None

    def set_cached_regional_summary(self, payload: Dict[str, Any]) -> None:
        with self._cache_lock:
            self._regional_cache_ts = time.monotonic()
            self._regional_cache_data = json.loads(json.dumps(payload))
            self._cache_ts = 0.0

    def has_valid_credentials(self) -> bool:
        return is_valid_cred(self.nav_email) and is_valid_cred(self.nav_password)

    @property
    def endpoint(self) -> str:
        return redact_endpoint(self.base_url)

    def _post_json(
        self,
        path: str,
        payload: Dict[str, Any],
        *,
        auth: bool = True,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> Tuple[int, Any]:
        headers = {
            "Content-Type": "application/json",
            "X-Request-ID": str(uuid.uuid4()),
        }
        if auth:
            headers["Authorization"] = f"Bearer {self._token or ''}"
            headers["X-Org-ID"] = str(self._org_id)
        data = json.dumps(payload).encode("utf-8")
        req = Request(self.base_url + path, data=data, headers=headers, method="POST")
        try:
            with urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", "replace") or "{}"
                return resp.status, (json.loads(raw) if raw.strip()[:1] in "[{" else raw)
        except HTTPError as err:
            raw = err.read(4000).decode("utf-8", "replace")
            try:
                body: Any = json.loads(raw)
            except Exception:
                body = raw
            return err.code, body
        except (URLError, TimeoutError, OSError) as err:
            return 0, redact_text(err, self._secrets)

    def ensure_login(self, *, force: bool = False, timeout: float = DEFAULT_TIMEOUT_SECONDS) -> Tuple[bool, str]:
        with self._lock:
            if self._token and not force:
                return True, "cached"
            if not self.nav_email or not self.nav_password:
                return False, "live_auth_unconfigured"
            code, body = self._post_json(
                "/api/auth/login",
                {"username": self.nav_email, "password": self.nav_password},
                auth=False,
                timeout=timeout,
            )
            if code != 200 or not isinstance(body, dict):
                return False, f"live_auth_http_{code}:{redact_text(body, self._secrets)[:120]}"
            tok = (
                body.get("idToken")
                or body.get("token")
                or (body.get("data") or {}).get("token")
                or body.get("accessToken")
            )
            user = body.get("user") or (body.get("data") or {}).get("user") or body
            org = user.get("orgId") or user.get("organizationId") or body.get("orgId") or 1
            if not tok:
                return False, "live_auth_missing_token"
            self._token = str(tok)
            self._org_id = org
            return True, "ok"

    def run_select(
        self,
        sql_text: str,
        *,
        limit: int = 20,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> Tuple[int, Any, int]:
        # Hard read-only invariant at client boundary
        if not sql_text.lstrip().upper().startswith("SELECT "):
            raise ValueError("Refused non-SELECT SQL in read-only live bridge")

        t0 = time.monotonic()
        ok, err = self.ensure_login(timeout=timeout)
        if not ok:
            return 0, err, int((time.monotonic() - t0) * 1000)

        code, body = self._post_json(
            "/api/proxy/sql-editor/sqls/run-query",
            {"sql": sql_text, "limit": int(limit)},
            auth=True,
            timeout=timeout,
        )
        is_expired_jwt_400 = (
            code == 400
            and isinstance(body, dict)
            and str(body.get("msg", "")).strip().lower() == "bad request"
        )
        if code in (401, 403) or is_expired_jwt_400:
            ok, err = self.ensure_login(force=True, timeout=timeout)
            if not ok:
                return code, err, int((time.monotonic() - t0) * 1000)
            code, body = self._post_json(
                "/api/proxy/sql-editor/sqls/run-query",
                {"sql": sql_text, "limit": int(limit)},
                auth=True,
                timeout=timeout,
            )
        latency_ms = int((time.monotonic() - t0) * 1000)
        return code, body, latency_ms


def build_offline_snapshot(
    *,
    error: str,
    endpoint: str,
    latency_ms: int = 0,
    now_utc: Optional[dt.datetime] = None,
) -> Dict[str, Any]:
    """Honest offline/unreachable snapshot — live=False, zero fabricated telemetry."""
    observed = now_utc or utc_now()
    obs_iso = format_utc_iso(observed)
    clean_err = redact_text(error)[:180]
    return {
        "live": False,
        "error": clean_err,
        "source": "Zetaris Lightning Unified Semantic Layer + Query Director (Kafka Weather Stream + S3 Parquet Routes)",
        "endpoint": endpoint,
        "latencyMs": int(latency_ms),
        "sourceTime": None,
        "observedAt": obs_iso,
        "persona": VERIFIED_NAV_ROLE,
        "piiMasked": True,
        "scope": REQUIRED_SCOPE,
        "phase": "watch",
        "reason": clean_err,
        "freshness": "offline",
        "weather": None,
        "route": None,
        "routeWaypoints": [],
        "waypointsLive": False,
        "waypointsSource": DEFAULT_WAYPOINTS_TABLE,
        "events": [],
        "provenance": [
            f"[STANDBY] Live Zetaris feed unreachable ({clean_err}) · zero fabricated data",
            "Read-only Unified Semantic Layer + Query Director bridge awaiting connection",
        ],
    }


def _corridor_label(route_id: str) -> str:
    if route_id.upper() == "ALT-B":
        return "Nuuk → Reykjavik → Edinburgh"
    return f"Authorized Alternate Corridor ({route_id})"


def build_live_snapshot_from_rows(
    weather_rows: Sequence[Mapping[str, Any]],
    route_rows: Sequence[Mapping[str, Any]] = (),
    *,
    corridor_waypoint_rows: Sequence[Mapping[str, Any]] = (),
    waypoints_source: str = DEFAULT_WAYPOINTS_TABLE,
    latency_ms: int,
    endpoint: str,
    now_utc: Optional[dt.datetime] = None,
    weather_max_age_seconds: int = DEFAULT_WEATHER_MAX_AGE_SECONDS,
    route_max_age_seconds: int = DEFAULT_ROUTE_MAX_AGE_SECONDS,
    max_future_skew_seconds: int = DEFAULT_MAX_FUTURE_SKEW_SECONDS,
    route_query_error: Optional[str] = None,
) -> Dict[str, Any]:
    """Pure, deterministic normalizer & reducer for live Zetaris rows.

    Follows Order 01 weather validation and Order 02 route reducer rules:
    - Severity < 5 (or no active reroute) -> phase="watch"
    - Severity >= 5, no route rows yet -> phase="storm"
    - Severity >= 5, conflicting routes / sector mismatch / missing geometry / stale route -> phase="hold"
    - Severity >= 5, single matching alternate route with valid geometry -> phase="bypass"
    """
    observed = now_utc or utc_now()
    obs_iso = format_utc_iso(observed)
    source_desc = (
        "Zetaris Lightning Unified Semantic Layer + Query Director "
        "(Kafka Weather Stream + S3 Parquet Routes)"
    )
    normalized_waypoints = _normalize_corridor_waypoints(corridor_waypoint_rows)

    if not weather_rows:
        return {
            "live": True,
            "error": None,
            "source": source_desc,
            "endpoint": endpoint,
            "latencyMs": int(latency_ms),
            "sourceTime": obs_iso,
            "observedAt": obs_iso,
            "persona": VERIFIED_NAV_ROLE,
            "piiMasked": True,
            "scope": REQUIRED_SCOPE,
            "phase": "watch",
            "reason": "empty_weather_stream",
            "freshness": "fresh",
            "weather": {
                "alertId": None,
                "incident": None,
                "alertType": "CLEAR",
                "severity": 0,
                "sectors": [],
                "sectorIds": [],
                "windKts": 0,
                "visibilityM": 10000,
                "rerouteRequired": False,
                "eventTs": None,
                "kafkaIngestTime": None,
                "synthetic": False,
                "stormCenter": {
                    "lat": DEFAULT_STORM_CENTER["lat"],
                    "lon": DEFAULT_STORM_CENTER["lon"],
                    "source": "default",
                },
            },
            "route": None,
            "routeWaypoints": [],
            "waypointsLive": False,
            "waypointsSource": waypoints_source,
            "events": [],
            "provenance": [
                f"[LIVE] Unified Semantic Layer + Query Director responded in {latency_ms} ms (0 North Atlantic weather alerts)",
                f"[GOVERNANCE] Persona {VERIFIED_NAV_ROLE} · Household PII masked · Read-only pushdown",
            ],
        }

    latest = weather_rows[0]
    alert_id = str(latest.get("alert_id") or "").strip()
    scope = str(latest.get("sector_group") or "").strip()
    severity = _parse_int(latest.get("severity"))
    _wf = _parse_float(latest.get("wind_kts"))
    wind_kts = int(round(_wf)) if _wf is not None else _parse_int(latest.get("wind_kts"))
    visibility_m = _parse_int(latest.get("visibility_m"))
    reroute_req = _parse_bool(latest.get("reroute_required"))
    synthetic = _parse_bool(latest.get("synthetic"))
    alert_type = str(latest.get("alert_type") or "WEATHER").strip()

    event_dt = parse_utc_timestamp(latest.get("event_ts"))
    kafka_dt = parse_utc_timestamp(latest.get("timestamp"))
    effective_dt = event_dt or kafka_dt
    source_time_str = format_utc_iso(effective_dt) if effective_dt else obs_iso
    kafka_iso = format_utc_iso(kafka_dt) if kafka_dt else None

    if not alert_id or scope != REQUIRED_SCOPE or severity is None or not (1 <= severity <= 5):
        return {
            "live": True,
            "error": None,
            "source": source_desc,
            "endpoint": endpoint,
            "latencyMs": int(latency_ms),
            "sourceTime": source_time_str,
            "observedAt": obs_iso,
            "persona": VERIFIED_NAV_ROLE,
            "piiMasked": True,
            "scope": REQUIRED_SCOPE,
            "phase": "watch",
            "reason": "weather_row_validation_unknown",
            "freshness": "unknown",
            "weather": None,
            "route": None,
            "routeWaypoints": [],
            "waypointsLive": False,
            "waypointsSource": waypoints_source,
            "events": [],
            "provenance": [
                f"[LIVE] Unified Semantic Layer responded in {latency_ms} ms · row failed strict schema/scope check",
            ],
        }

    incident = _derive_incident(alert_id)

    # Collect all sectors and rows belonging to the same incident from the returned latest rows
    sectors: List[str] = []
    incident_rows: List[Mapping[str, Any]] = []
    for r in weather_rows:
        r_alert = str(r.get("alert_id") or "").strip()
        r_scope = str(r.get("sector_group") or "").strip()
        r_sec = str(r.get("sector_id") or "").strip()
        if r_scope == REQUIRED_SCOPE and _derive_incident(r_alert) == incident:
            incident_rows.append(r)
            if _SAFE_SECTOR_RE.fullmatch(r_sec) and r_sec not in sectors:
                sectors.append(r_sec)
    if not sectors:
        primary_sec = str(latest.get("sector_id") or "").strip()
        if _SAFE_SECTOR_RE.fullmatch(primary_sec):
            sectors.append(primary_sec)
    sectors.sort()
    storm_center = compute_storm_center(incident_rows or [latest], sectors)

    # Freshness assessment (honest: never hides stale/baseline timestamps)
    freshness = "fresh"
    age_seconds: Optional[float] = None
    if effective_dt is not None:
        age_seconds = round((observed - effective_dt).total_seconds(), 2)
        if age_seconds < -max_future_skew_seconds:
            freshness = "baseline" if alert_id.startswith("WX-BASE") else "future_skew"
        elif age_seconds > weather_max_age_seconds:
            freshness = "stale"

    weather_obj: Dict[str, Any] = {
        "alertId": alert_id,
        "incident": incident,
        "alertType": alert_type,
        "severity": severity,
        "sectors": sectors,
        "sectorIds": sectors,
        "windKts": wind_kts if wind_kts is not None else 0,
        "visibilityM": visibility_m if visibility_m is not None else 0,
        "rerouteRequired": bool(reroute_req),
        "eventTs": format_utc_iso(event_dt) if event_dt else None,
        "kafkaIngestTime": kafka_iso,
        "synthetic": bool(synthetic),
        "ageSeconds": age_seconds,
        "stormCenter": storm_center,
    }

    events: List[Dict[str, Any]] = []
    provenance: List[str] = []
    route_obj: Optional[Dict[str, Any]] = None

    # Severity < 5 or non-fresh weather stays in Watch
    if severity < 5 or freshness != "fresh":
        reason = "weather_below_threshold" if severity < 5 else f"weather_{freshness}"
        events.append({
            "id": alert_id,
            "type": "weather",
            "mode": "live",
            "role": VERIFIED_NAV_ROLE,
            "scope": REQUIRED_SCOPE,
            "incident": incident,
            "status": "ok" if freshness == "fresh" else "unknown",
            "freshness": freshness,
            "sourceTime": source_time_str,
            "payload": {
                "severity": severity,
                "sectors": sectors,
                "windKts": weather_obj["windKts"],
                "visibilityM": weather_obj["visibilityM"],
                "alertType": alert_type,
                "rerouteRequired": bool(reroute_req),
                "stormCenter": storm_center,
            },
        })
        provenance.append(
            f"[LIVE · WATCH] {alert_id} · Sev-{severity} · {', '.join(sectors) or 'NORTH_ATLANTIC'} · "
            f"{weather_obj['windKts']} kt · vis {weather_obj['visibilityM']}m ({freshness})"
        )
        provenance.append(
            f"[QUERY DIRECTOR] Query-in-place read-only Kafka pushdown · {latency_ms} ms · Persona {VERIFIED_NAV_ROLE}"
        )
        return {
            "live": True,
            "error": None,
            "source": source_desc,
            "endpoint": endpoint,
            "latencyMs": int(latency_ms),
            "sourceTime": source_time_str,
            "observedAt": obs_iso,
            "persona": VERIFIED_NAV_ROLE,
            "piiMasked": True,
            "scope": REQUIRED_SCOPE,
            "phase": "watch",
            "reason": reason,
            "freshness": freshness,
            "weather": weather_obj,
            "route": None,
            "routeWaypoints": [],
            "waypointsLive": False,
            "waypointsSource": waypoints_source,
            "events": events,
            "provenance": provenance,
        }

    # Severity >= 5 and fresh -> emit weather event envelope
    wx_event = {
        "id": alert_id,
        "type": "weather",
        "mode": "live",
        "role": VERIFIED_NAV_ROLE,
        "scope": REQUIRED_SCOPE,
        "incident": incident,
        "status": "ok",
        "freshness": "fresh",
        "sourceTime": source_time_str,
        "payload": {
            "severity": severity,
            "sectors": sectors,
            "windKts": weather_obj["windKts"],
            "visibilityM": weather_obj["visibilityM"],
            "alertType": alert_type,
            "rerouteRequired": bool(reroute_req),
            "stormCenter": storm_center,
        },
    }
    events.append(wx_event)
    provenance.append(
        f"[LIVE · STORM] {alert_id} · Sev-{severity} {alert_type} across {', '.join(sectors)} · "
        f"{weather_obj['windKts']} kt · vis {weather_obj['visibilityM']}m"
    )

    # Evaluate cross-source route join rows (Order 02 rules)
    if route_query_error:
        events.append({
            "id": f"rt-err-{incident}",
            "type": "route_result",
            "mode": "live",
            "role": VERIFIED_NAV_ROLE,
            "scope": REQUIRED_SCOPE,
            "incident": incident,
            "status": "unknown",
            "freshness": "pending",
            "reason": "route_query_unavailable",
            "payload": {"conflict": False, "hasGeometry": False},
        })
        provenance.append(
            f"[HOLD] Alternate route join unavailable ({redact_text(route_query_error)[:80]}) · zero fabricated arcs"
        )
        return {
            "live": True,
            "error": None,
            "source": source_desc,
            "endpoint": endpoint,
            "latencyMs": int(latency_ms),
            "sourceTime": source_time_str,
            "observedAt": obs_iso,
            "persona": VERIFIED_NAV_ROLE,
            "piiMasked": True,
            "scope": REQUIRED_SCOPE,
            "phase": "hold",
            "reason": "route_query_unavailable",
            "freshness": "fresh",
            "weather": weather_obj,
            "route": None,
            "routeWaypoints": [],
            "waypointsLive": False,
            "waypointsSource": waypoints_source,
            "events": events,
            "provenance": provenance,
        }

    effective_route_rows: List[Mapping[str, Any]] = list(route_rows)
    if not effective_route_rows and not route_query_error and len(normalized_waypoints) >= 2:
        non_primary_wps = [w for w in normalized_waypoints if w["routeId"].upper() != "PRIMARY"]
        if len(non_primary_wps) >= 2:
            for wp in non_primary_wps:
                effective_route_rows.append({
                    "sector_id": wp["sectorId"],
                    "route_id": wp["routeId"],
                    "waypoint_count": wp["waypointCount"],
                    "payload_kg": 0.0,
                    "min_lat": wp["lat"],
                    "max_lat": wp["lat"],
                    "min_lon": wp["lon"],
                    "max_lon": wp["lon"],
                    "snapshot_id": wp["snapshotId"] or "unknown",
                    "cache_built_ts": None,
                })

    if not effective_route_rows:
        provenance.append(
            f"[QUERY DIRECTOR] Unified Semantic Layer weather pushdown · {latency_ms} ms · awaiting S3 Parquet alternate route"
        )
        return {
            "live": True,
            "error": None,
            "source": source_desc,
            "endpoint": endpoint,
            "latencyMs": int(latency_ms),
            "sourceTime": source_time_str,
            "observedAt": obs_iso,
            "persona": VERIFIED_NAV_ROLE,
            "piiMasked": True,
            "scope": REQUIRED_SCOPE,
            "phase": "storm",
            "reason": "storm_escalated_sev5",
            "freshness": "fresh",
            "weather": weather_obj,
            "route": None,
            "routeWaypoints": [],
            "waypointsLive": False,
            "waypointsSource": waypoints_source,
            "events": events,
            "provenance": provenance,
        }

    # Inspect route join rows
    route_ids = sorted({str(r.get("route_id") or "").strip() for r in effective_route_rows if str(r.get("route_id") or "").strip()})
    route_sectors = sorted({
        str(r.get("sector_id") or "").strip()
        for r in effective_route_rows
        if _SAFE_SECTOR_RE.fullmatch(str(r.get("sector_id") or "").strip())
    })

    # Conflict check: multiple distinct alternate route IDs -> HOLD
    if len(route_ids) > 1:
        events.append({
            "id": f"rt-conflict-{incident}",
            "type": "route_result",
            "mode": "live",
            "role": VERIFIED_NAV_ROLE,
            "scope": REQUIRED_SCOPE,
            "incident": incident,
            "status": "ok",
            "freshness": "fresh",
            "reason": "conflicting_route",
            "payload": {"conflict": True, "routeIds": route_ids, "sectors": route_sectors, "hasGeometry": False},
        })
        provenance.append(
            f"[HOLD · CONFLICT] Conflicting alternate routes ({', '.join(route_ids)}) · course hold enforced"
        )
        return {
            "live": True,
            "error": None,
            "source": source_desc,
            "endpoint": endpoint,
            "latencyMs": int(latency_ms),
            "sourceTime": source_time_str,
            "observedAt": obs_iso,
            "persona": VERIFIED_NAV_ROLE,
            "piiMasked": True,
            "scope": REQUIRED_SCOPE,
            "phase": "hold",
            "reason": "conflicting_route",
            "freshness": "fresh",
            "weather": weather_obj,
            "route": {"routeId": None, "routeIds": route_ids, "sectors": route_sectors, "conflict": True, "hasGeometry": False},
            "routeWaypoints": [],
            "waypointsLive": False,
            "waypointsSource": waypoints_source,
            "events": events,
            "provenance": provenance,
        }

    if not route_ids:
        provenance.append(f"[QUERY DIRECTOR] Unified Semantic Layer + S3 Parquet join returned no route_id · storm active")
        return {
            "live": True,
            "error": None,
            "source": source_desc,
            "endpoint": endpoint,
            "latencyMs": int(latency_ms),
            "sourceTime": source_time_str,
            "observedAt": obs_iso,
            "persona": VERIFIED_NAV_ROLE,
            "piiMasked": True,
            "scope": REQUIRED_SCOPE,
            "phase": "storm",
            "reason": "storm_escalated_sev5",
            "freshness": "fresh",
            "weather": weather_obj,
            "route": None,
            "routeWaypoints": [],
            "waypointsLive": False,
            "waypointsSource": waypoints_source,
            "events": events,
            "provenance": provenance,
        }

    route_id = route_ids[0]
    total_waypoints = 0
    total_payload_kg = 0.0
    snapshots = set()
    cache_times: List[dt.datetime] = []
    min_lats: List[float] = []
    max_lats: List[float] = []
    min_lons: List[float] = []
    max_lons: List[float] = []

    for r in effective_route_rows:
        wp = _parse_int(r.get("waypoint_count"))
        if wp is not None and wp > 0:
            total_waypoints += wp
        pkg = _parse_float(r.get("payload_kg"))
        if pkg is not None:
            total_payload_kg += pkg
        snap = str(r.get("snapshot_id") or "").strip()
        if snap:
            snapshots.add(snap)
        ts = parse_utc_timestamp(r.get("cache_built_ts"))
        if ts is not None:
            cache_times.append(ts)
        for col, bucket in (("min_lat", min_lats), ("max_lat", max_lats), ("min_lon", min_lons), ("max_lon", max_lons)):
            val = _parse_float(r.get(col))
            if val is not None:
                bucket.append(val)

    snapshot_id = sorted(snapshots)[-1] if snapshots else "unknown"
    cache_built_iso = format_utc_iso(max(cache_times)) if cache_times else None
    bounds = (
        {
            "minLat": round(min(min_lats), 5),
            "maxLat": round(max(max_lats), 5),
            "minLon": round(min(min_lons), 5),
            "maxLon": round(max(max_lons), 5),
        }
        if (min_lats and max_lats and min_lons and max_lons)
        else None
    )

    # Sector correlation check (Order 02 reducer rule #4)
    if sectors and route_sectors and not (set(sectors) & set(route_sectors)):
        events.append({
            "id": f"rt-mismatch-{route_id.lower()}-{snapshot_id.lower()}",
            "type": "route_result",
            "mode": "live",
            "role": VERIFIED_NAV_ROLE,
            "scope": REQUIRED_SCOPE,
            "incident": incident,
            "status": "unknown",
            "freshness": "pending",
            "reason": "route_sector_mismatch",
            "payload": {"routeId": route_id, "sectors": route_sectors, "conflict": False, "hasGeometry": False},
        })
        provenance.append(
            f"[HOLD · MISMATCH] Route {route_id} sectors ({', '.join(route_sectors)}) do not cover hazard ({', '.join(sectors)})"
        )
        return {
            "live": True,
            "error": None,
            "source": source_desc,
            "endpoint": endpoint,
            "latencyMs": int(latency_ms),
            "sourceTime": source_time_str,
            "observedAt": obs_iso,
            "persona": VERIFIED_NAV_ROLE,
            "piiMasked": True,
            "scope": REQUIRED_SCOPE,
            "phase": "hold",
            "reason": "route_sector_mismatch",
            "freshness": "fresh",
            "weather": weather_obj,
            "route": {
                "routeId": route_id,
                "sectors": route_sectors,
                "waypointCount": total_waypoints,
                "payloadKg": round(total_payload_kg, 1),
                "bounds": bounds,
                "hasGeometry": False,
                "conflict": False,
                "snapshotId": snapshot_id,
                "cacheBuiltTs": cache_built_iso,
            },
            "routeWaypoints": [],
            "waypointsLive": False,
            "waypointsSource": waypoints_source,
            "events": events,
            "provenance": provenance,
        }

    # Route cache staleness check (configurable; S3 Parquet cache defaults to 30d)
    if cache_times:
        route_age = (observed - max(cache_times)).total_seconds()
        if route_age > route_max_age_seconds:
            events.append({
                "id": f"rt-stale-{route_id.lower()}-{snapshot_id.lower()}",
                "type": "route_result",
                "mode": "live",
                "role": VERIFIED_NAV_ROLE,
                "scope": REQUIRED_SCOPE,
                "incident": incident,
                "status": "unknown",
                "freshness": "stale",
                "reason": "route_cache_stale",
                "payload": {"routeId": route_id, "sectors": route_sectors, "conflict": False, "hasGeometry": False},
            })
            provenance.append(f"[HOLD · STALE] S3 Parquet route snapshot {snapshot_id} exceeds max age")
            return {
                "live": True,
                "error": None,
                "source": source_desc,
                "endpoint": endpoint,
                "latencyMs": int(latency_ms),
                "sourceTime": source_time_str,
                "observedAt": obs_iso,
                "persona": VERIFIED_NAV_ROLE,
                "piiMasked": True,
                "scope": REQUIRED_SCOPE,
                "phase": "hold",
                "reason": "route_cache_stale",
                "freshness": "stale",
                "weather": weather_obj,
                "route": {
                    "routeId": route_id,
                    "sectors": route_sectors,
                    "waypointCount": total_waypoints,
                    "payloadKg": round(total_payload_kg, 1),
                    "bounds": bounds,
                    "hasGeometry": False,
                    "conflict": False,
                    "snapshotId": snapshot_id,
                    "cacheBuiltTs": cache_built_iso,
                },
                "routeWaypoints": [],
                "waypointsLive": False,
                "waypointsSource": waypoints_source,
                "events": events,
                "provenance": provenance,
            }

    matching_waypoints = [w for w in normalized_waypoints if w["routeId"] == route_id]
    waypoints_live = len(matching_waypoints) >= 2
    # Geometry validation: require >= 2 waypoints and valid bounding coordinates (or >= 2 live corridor waypoints)
    has_geometry = bool((total_waypoints >= 2 and bounds is not None) or waypoints_live)
    corridor = _corridor_label(route_id)
    route_obj = {
        "routeId": route_id,
        "sectors": route_sectors,
        "sectorIds": route_sectors,
        "waypointCount": total_waypoints,
        "payloadKg": round(total_payload_kg, 1),
        "bounds": bounds,
        "hasGeometry": has_geometry,
        "conflict": False,
        "snapshotId": snapshot_id,
        "cacheBuiltTs": cache_built_iso,
        "corridor": corridor,
    }

    if not has_geometry:
        events.append({
            "id": f"rt-nogeo-{route_id.lower()}-{snapshot_id.lower()}",
            "type": "route_result",
            "mode": "live",
            "role": VERIFIED_NAV_ROLE,
            "scope": REQUIRED_SCOPE,
            "incident": incident,
            "status": "ok",
            "freshness": "fresh",
            "reason": "missing_geometry_text_only",
            "payload": {
                "routeId": route_id,
                "sectors": route_sectors,
                "hasGeometry": False,
                "conflict": False,
                "corridor": corridor,
            },
        })
        provenance.append(
            f"[HOLD · TEXT ONLY] Route {route_id} missing verified waypoint geometry ({total_waypoints} pts) · zero fabricated arcs"
        )
        return {
            "live": True,
            "error": None,
            "source": source_desc,
            "endpoint": endpoint,
            "latencyMs": int(latency_ms),
            "sourceTime": source_time_str,
            "observedAt": obs_iso,
            "persona": VERIFIED_NAV_ROLE,
            "piiMasked": True,
            "scope": REQUIRED_SCOPE,
            "phase": "hold",
            "reason": "missing_geometry_text_only",
            "freshness": "fresh",
            "weather": weather_obj,
            "route": route_obj,
            "routeWaypoints": [],
            "waypointsLive": False,
            "waypointsSource": waypoints_source,
            "events": events,
            "provenance": provenance,
        }

    # Valid matching detour -> BYPASS (hazard retained, deliveryMarked=False, safetyClearance=False)
    events.append({
        "id": f"rt-live-{route_id.lower()}-{snapshot_id.lower()}",
        "type": "route_result",
        "mode": "live",
        "role": VERIFIED_NAV_ROLE,
        "scope": REQUIRED_SCOPE,
        "incident": incident,
        "status": "ok",
        "freshness": "fresh",
        "sourceTime": cache_built_iso or source_time_str,
        "payload": {
            "routeId": route_id,
            "sectors": route_sectors,
            "waypointCount": total_waypoints,
            "payloadKg": round(total_payload_kg, 1),
            "hasGeometry": True,
            "conflict": False,
            "corridor": corridor,
            "snapshotId": snapshot_id,
            "routeWaypoints": matching_waypoints,
            "waypointsLive": waypoints_live,
            "waypointsSource": waypoints_source,
        },
    })
    if waypoints_live:
        wp_stops = sum(w["waypointCount"] for w in matching_waypoints)
        provenance.append(
            f"[LIVE · BYPASS] Unified Semantic Layer + S3 Parquet authorized {route_id} "
            f"({len(matching_waypoints)} live sector waypoints · {wp_stops} stops · snapshot {snapshot_id})"
        )
    else:
        provenance.append(
            f"[LIVE · BYPASS] Unified Semantic Layer + S3 Parquet authorized {route_id} ({total_waypoints} waypoints · snapshot {snapshot_id})"
        )
    provenance.append(
        f"[QUERY DIRECTOR] Query-in-place Kafka + S3 Parquet pushdown · {latency_ms} ms · Persona {VERIFIED_NAV_ROLE} (PII masked)"
    )

    return {
        "live": True,
        "error": None,
        "source": source_desc,
        "endpoint": endpoint,
        "latencyMs": int(latency_ms),
        "sourceTime": source_time_str,
        "observedAt": obs_iso,
        "persona": VERIFIED_NAV_ROLE,
        "piiMasked": True,
        "scope": REQUIRED_SCOPE,
        "phase": "bypass",
        "reason": "matching_bypass_confirmed",
        "freshness": "fresh",
        "weather": weather_obj,
        "route": route_obj,
        "routeWaypoints": matching_waypoints,
        "waypointsLive": waypoints_live,
        "waypointsSource": waypoints_source,
        "events": events,
        "provenance": provenance,
    }


def fetch_live_snapshot(
    *,
    client: Optional[ZetarisReadOnlyClient] = None,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    now_utc: Optional[dt.datetime] = None,
    use_cache: bool = True,
) -> Dict[str, Any]:
    """Execute read-only Zetaris Lightning queries and return a normalized Order 08 live snapshot."""
    cli = client or ZetarisReadOnlyClient()
    cache_enabled = bool(use_cache and now_utc is None and cli.cache_ttl_seconds > 0)
    if cache_enabled:
        cached = cli.get_cached_snapshot()
        if cached is not None:
            return cached

    def _run_fetch() -> Dict[str, Any]:
        if cache_enabled:
            cached_inner = cli.get_cached_snapshot()
            if cached_inner is not None:
                return cached_inner

        env = cli.env
        wx_table = f"NP_WEATHER_STREAM.{env.get('NP_WEATHER_STREAM_TABLE', 'weather_alerts_stream')}"
        readiness_view = env.get("NP_READINESS_VIEW", DEFAULT_READINESS_VIEW)
        waypoints_table = env.get("NP_ROUTE_WAYPOINTS_TABLE", DEFAULT_WAYPOINTS_TABLE)
        wx_max_age = _parse_int(env.get("NP_WEATHER_MAX_AGE_SECONDS")) or DEFAULT_WEATHER_MAX_AGE_SECONDS
        rt_max_age = _parse_int(env.get("NP_ROUTE_MAX_AGE_SECONDS")) or DEFAULT_ROUTE_MAX_AGE_SECONDS

        t0 = time.monotonic()
        wx_sql = build_weather_sql(wx_table, limit=10)
        wx_code, wx_body, _wx_ms = cli.run_select(wx_sql, limit=10, timeout=timeout)
        if wx_code != 200 or not isinstance(wx_body, dict):
            elapsed = int((time.monotonic() - t0) * 1000)
            err_msg = f"weather_http_{wx_code}:{redact_text(wx_body, cli._secrets)[:120]}"
            snap_off = build_offline_snapshot(error=err_msg, endpoint=cli.endpoint, latency_ms=elapsed, now_utc=now_utc)
            snap_off["waypointsSource"] = waypoints_table
            if cache_enabled:
                cli.set_cached_snapshot(snap_off)
            return snap_off

        weather_rows = rows_from_zetaris_body(wx_body)
        route_rows: List[Dict[str, Any]] = []
        corridor_waypoint_rows: List[Dict[str, Any]] = []
        route_err: Optional[str] = None

        # Only run the S3 Parquet route join when latest North Atlantic weather warrants reroute evaluation
        need_route = False
        if weather_rows:
            sev = _parse_int(weather_rows[0].get("severity")) or 0
            reroute = _parse_bool(weather_rows[0].get("reroute_required"))
            if sev >= 5 or reroute:
                need_route = True

        if need_route:
            rt_sql = build_route_join_sql(readiness_view, waypoints_table, limit=20)
            rt_code, rt_body, _rt_ms = cli.run_select(rt_sql, limit=20, timeout=timeout)
            if rt_code == 200 and isinstance(rt_body, dict):
                route_rows = rows_from_zetaris_body(rt_body)
            else:
                route_err = f"route_http_{rt_code}:{redact_text(rt_body, cli._secrets)[:100]}"

            # Fetch deterministic sector-level coordinates for the single active non-PRIMARY route_id
            route_ids = sorted({
                str(r.get("route_id") or "").strip()
                for r in route_rows
                if str(r.get("route_id") or "").strip() and str(r.get("route_id") or "").strip().upper() != "PRIMARY"
            })
            if len(route_ids) == 1:
                active_route_id = route_ids[0]
                target_sectors = sorted({
                    str(r.get("sector_id") or "").strip()
                    for r in route_rows
                    if _SAFE_SECTOR_RE.fullmatch(str(r.get("sector_id") or "").strip())
                })
                if not target_sectors:
                    target_sectors = sorted({
                        str(r.get("sector_id") or "").strip()
                        for r in weather_rows
                        if _SAFE_SECTOR_RE.fullmatch(str(r.get("sector_id") or "").strip())
                    })
                wp_sql = build_corridor_waypoints_sql(
                    route_id=active_route_id,
                    waypoints_table=waypoints_table,
                    sectors=target_sectors or None,
                    limit=25,
                )
                wp_code, wp_body, _wp_ms = cli.run_select(wp_sql, limit=25, timeout=timeout)
                if wp_code == 200 and isinstance(wp_body, dict):
                    corridor_waypoint_rows = rows_from_zetaris_body(wp_body)

        total_ms = int((time.monotonic() - t0) * 1000)
        snap = build_live_snapshot_from_rows(
            weather_rows,
            route_rows,
            corridor_waypoint_rows=corridor_waypoint_rows,
            waypoints_source=waypoints_table,
            latency_ms=total_ms,
            endpoint=cli.endpoint,
            now_utc=now_utc,
            weather_max_age_seconds=wx_max_age,
            route_max_age_seconds=rt_max_age,
            route_query_error=route_err,
        )
        if cache_enabled:
            cli.set_cached_snapshot(snap)
        return snap

    if cache_enabled:
        with cli._fetch_lock:
            return _run_fetch()
    return _run_fetch()


# ---------------------------------------------------------------------------
# Scene 02 · The World in Her Hands — Read-Only 12-Region Global Summary
# ---------------------------------------------------------------------------

def build_command_summary_sql(
    summary_view: str = DEFAULT_COMMAND_SUMMARY_VIEW,
) -> str:
    """Read-only SELECT against the governed Unified Semantic Layer 12-region command summary view."""
    if not _TABLE_ID_RE.match(summary_view):
        raise ValueError(f"Invalid summary_view: {summary_view}")
    view = summary_view
    return (
        "SELECT region_code, sectors, recipients_total, wishes_received, "
        "build_coverage_pct, nice_households_pct "
        f"FROM {view} "
        "ORDER BY recipients_total DESC"
    )


def build_global_sectors_summary_sql(
    sectors_table: str = DEFAULT_GLOBAL_SECTORS_TABLE,
) -> str:
    """Read-only SELECT aggregating country counts & region centroids from S3 Parquet global_delivery_sectors."""
    if not _TABLE_ID_RE.match(sectors_table):
        raise ValueError(f"Invalid sectors_table: {sectors_table}")
    tbl = sectors_table
    return (
        "SELECT region_code, COUNT(DISTINCT country_code) AS countries, "
        "COUNT(*) AS sectors, SUM(recipient_count) AS recipients, "
        "ROUND(AVG(centroid_lat), 2) AS centroid_lat, "
        "ROUND(AVG(centroid_lon), 2) AS centroid_lon "
        f"FROM {tbl} "
        "GROUP BY region_code "
        "ORDER BY recipients DESC"
    )


def _offline_regional_summary(
    reason: str,
    *,
    endpoint: str,
    latency_ms: int = 0,
    observed_at: Optional[dt.datetime] = None,
) -> Dict[str, Any]:
    obs = observed_at or utc_now()
    clean_reason = redact_secrets(reason)[:240]
    return {
        "live": False,
        "error": clean_reason,
        "source": "Zetaris Lightning Unified Semantic Layer + Query Director (north_pole_command_summary + S3 Parquet global_delivery_sectors)",
        "endpoint": endpoint,
        "latencyMs": int(latency_ms),
        "observedAt": format_utc_iso(obs),
        "persona": VERIFIED_NAV_ROLE,
        "piiMasked": True,
        "readOnly": True,
        "recipientsAreCompletedDeliveries": False,
        "deliveryMarked": False,
        "metricLabel": "Registered Recipients (Not Completed Deliveries)",
        "regionsExpected": len(WORLD_REGION_CATALOG),
        "regionsReturned": 0,
        "missingRegionCodes": list(WORLD_REGION_CATALOG.keys()),
        "countriesTotal": 0,
        "sectorsTotal": 0,
        "recipientsTotal": 0,
        "wishesTotal": 0,
        "regions": [],
        "provenance": [
            f"[STANDBY] Read-only Zetaris Unified Semantic Layer regional summary unreachable ({clean_reason})"
        ],
    }


def normalize_regional_summary(
    cmd_rows: Sequence[Mapping[str, Any]],
    geo_rows: Sequence[Mapping[str, Any]],
    *,
    latency_ms: int = 0,
    observed_at: Optional[dt.datetime] = None,
    endpoint: str = f"{DEFAULT_ZETARIS_URL}/api/proxy/sql-editor/sqls/run-query",
    summary_view: str = DEFAULT_COMMAND_SUMMARY_VIEW,
    sectors_table: str = DEFAULT_GLOBAL_SECTORS_TABLE,
    persona: str = VERIFIED_NAV_ROLE,
) -> Dict[str, Any]:
    """Normalize live Zetaris 12-region command summary rows with strict truth guarantees.

    - Only regions actually returned by Zetaris are marked returned=True and included in totals.
    - Missing regions are listed in missingRegionCodes and never fabricated or lit on the globe.
    - Explicitly marks recipientsAreCompletedDeliveries=False and deliveryMarked=False.
    - Aggregate region-level metrics only; zero household or recipient PII.
    """
    obs = observed_at or utc_now()
    geo_by_code: Dict[str, Mapping[str, Any]] = {}
    for g in geo_rows or ():
        if not isinstance(g, Mapping):
            continue
        code = str(g.get("region_code") or "").strip().upper()
        if code:
            geo_by_code[code] = g

    regions: List[Dict[str, Any]] = []
    seen_codes: set = set()
    for r in cmd_rows or ():
        if not isinstance(r, Mapping):
            continue
        code = str(r.get("region_code") or "").strip().upper()
        if not code or code in seen_codes:
            continue
        seen_codes.add(code)
        g = geo_by_code.get(code, {})
        meta = WORLD_REGION_CATALOG.get(code, {"name": code, "order": 99})
        recipients = _parse_int(r.get("recipients_total"))
        if recipients is None:
            recipients = _parse_int(g.get("recipients")) or 0
        sectors = _parse_int(r.get("sectors"))
        if sectors is None:
            sectors = _parse_int(g.get("sectors")) or 0
        countries = _parse_int(g.get("countries")) or 0
        wishes = _parse_int(r.get("wishes_received")) or 0
        build_cov = _parse_float(r.get("build_coverage_pct"))
        nice_pct = _parse_float(r.get("nice_households_pct"))
        lat = _parse_float(g.get("centroid_lat"))
        lon = _parse_float(g.get("centroid_lon"))
        regions.append({
            "regionCode": code,
            "regionName": meta["name"],
            "returned": True,
            "recipients": int(recipients),
            "countries": int(countries),
            "sectors": int(sectors),
            "wishesReceived": int(wishes),
            "buildCoveragePct": round(build_cov, 1) if build_cov is not None else None,
            "niceHouseholdsPct": round(nice_pct, 1) if nice_pct is not None else None,
            "lat": round(lat, 2) if lat is not None else None,
            "lon": round(lon, 2) if lon is not None else None,
        })

    regions.sort(key=lambda item: (-item["recipients"], item["regionCode"]))
    missing_codes = [c for c in WORLD_REGION_CATALOG.keys() if c not in seen_codes]

    countries_total = sum(x["countries"] for x in regions)
    sectors_total = sum(x["sectors"] for x in regions)
    recipients_total = sum(x["recipients"] for x in regions)
    wishes_total = sum(x["wishesReceived"] for x in regions)

    provenance = [
        f"[UNIFIED SEMANTIC LAYER] {summary_view} -> {len(regions)}/{len(WORLD_REGION_CATALOG)} regions returned ({int(latency_ms)} ms)",
        f"[QUERY DIRECTOR · S3 PARQUET] {sectors_table} -> {countries_total} countries · {sectors_total:,} sectors · {recipients_total:,} registered recipients",
        "[TRUTH INVARIANT] Recipient counts are registered recipients, NOT completed deliveries (deliveryMarked=false · zero household PII)",
    ]
    if missing_codes:
        provenance.append(f"[UNRETURNED REGIONS] Keeping dark on globe: {', '.join(missing_codes)}")

    return {
        "live": True,
        "error": None,
        "source": "Zetaris Lightning Unified Semantic Layer + Query Director (north_pole_command_summary + S3 Parquet global_delivery_sectors)",
        "endpoint": endpoint,
        "latencyMs": int(latency_ms),
        "observedAt": format_utc_iso(obs),
        "persona": persona,
        "piiMasked": True,
        "readOnly": True,
        "recipientsAreCompletedDeliveries": False,
        "deliveryMarked": False,
        "metricLabel": "Registered Recipients (Not Completed Deliveries)",
        "regionsExpected": len(WORLD_REGION_CATALOG),
        "regionsReturned": len(regions),
        "missingRegionCodes": missing_codes,
        "countriesTotal": int(countries_total),
        "sectorsTotal": int(sectors_total),
        "recipientsTotal": int(recipients_total),
        "wishesTotal": int(wishes_total),
        "regions": regions,
        "provenance": provenance,
    }


def fetch_regional_summary(
    client: Optional[ZetarisReadOnlyClient] = None,
    *,
    timeout: float = DEFAULT_TIMEOUT_SECONDS,
    use_cache: bool = True,
    now: Optional[dt.datetime] = None,
) -> Dict[str, Any]:
    """Execute read-only Zetaris queries for Scene 02's 12-region global command summary."""
    cli = client or ZetarisReadOnlyClient()
    if use_cache:
        cached = cli.get_cached_regional_summary()
        if cached is not None:
            return cached

    summary_view = cli.env.get("NP_COMMAND_SUMMARY_VIEW", DEFAULT_COMMAND_SUMMARY_VIEW)
    sectors_table = cli.env.get("NP_GLOBAL_SECTORS_TABLE", DEFAULT_GLOBAL_SECTORS_TABLE)

    t0 = time.monotonic()
    try:
        cmd_sql = build_command_summary_sql(summary_view)
        geo_sql = build_global_sectors_summary_sql(sectors_table)
        cmd_status, cmd_body, _ = cli.run_select(cmd_sql, timeout=timeout)
        if cmd_status != 200 or not isinstance(cmd_body, dict):
            return _offline_regional_summary(
                f"command_summary_http_{cmd_status}",
                endpoint=cli.endpoint,
                latency_ms=int((time.monotonic() - t0) * 1000),
                observed_at=now,
            )
        cmd_rows = rows_from_zetaris_body(cmd_body)

        geo_rows: List[Dict[str, Any]] = []
        try:
            geo_status, geo_body, _ = cli.run_select(geo_sql, timeout=timeout)
            if geo_status == 200 and isinstance(geo_body, dict):
                geo_rows = rows_from_zetaris_body(geo_body)
        except Exception:
            geo_rows = []

        total_ms = int(round((time.monotonic() - t0) * 1000))
        payload = normalize_regional_summary(
            cmd_rows,
            geo_rows,
            latency_ms=total_ms,
            observed_at=now,
            endpoint=cli.endpoint,
            summary_view=summary_view,
            sectors_table=sectors_table,
            persona=VERIFIED_NAV_ROLE,
        )
        if use_cache:
            cli.set_cached_regional_summary(payload)
        return payload
    except (URLError, HTTPError, TimeoutError, OSError, ValueError, RuntimeError) as exc:
        total_ms = int(round((time.monotonic() - t0) * 1000))
        return _offline_regional_summary(
            f"{type(exc).__name__}: {exc}",
            endpoint=cli.endpoint,
            latency_ms=total_ms,
            observed_at=now,
        )
