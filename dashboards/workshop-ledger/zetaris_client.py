#!/usr/bin/env python3
"""Shared read-only Zetaris REST client for North Pole Special Part 2 props (:8529).

Strict invariants:
- 100% read-only: refuses any SQL that is not a plain SELECT/WITH query.
- Zero writes to Zetaris, Kafka, S3, PostgreSQL, or MySQL.
- Zero third-party dependencies (Python 3 stdlib only).
- Reuses the exact .env / NP_ENV_FILE persona credential convention from order08 & stack/dashboard.
- Secret scrubbing on all error strings and logs.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

DEFAULT_ZETARIS_URL = "http://localhost:3000"
DEFAULT_TIMEOUT_SECONDS = 15.0
TOKEN_TTL_SECONDS = 11 * 60

USL_NS = "lightning.metastore.northpole_gov.command"
USL_MANIFEST = f"{USL_NS}.recipient_delivery_manifest"
RAW_BEHAVIOUR_TABLE = "NP_NAUGHTY_NICE_S3.recipient_behaviour"

PERSONAS: Dict[str, Dict[str, str]] = {
    "santa": {
        "id": "santa",
        "label": "Santa Claus",
        "role": "NP_SANTA_CLAUS",
        "email_key": "NP_Z_SANTA_EMAIL",
        "pass_key": "NP_Z_SANTA_PASSWORD",
        "scope": "Global · All 12 Regions · Unmasked Clear Access",
        "badge": "FULL CLEARANCE",
    },
    "mrs_claus": {
        "id": "mrs_claus",
        "label": "Mrs. Claus (Ops)",
        "role": "NP_MRS_CLAUS_OPS",
        "email_key": "NP_Z_MRS_CLAUS_EMAIL",
        "pass_key": "NP_Z_MRS_CLAUS_PASSWORD",
        "scope": "Global · All 12 Regions · Notes Masked · Nice Score Denied",
        "badge": "OPS GOVERNED",
    },
    "nav_elf": {
        "id": "nav_elf",
        "label": "Sleigh Nav Elf",
        "role": "NP_SLEIGH_NAV_ELF",
        "email_key": "NP_Z_NAV_ELF_EMAIL",
        "pass_key": "NP_Z_NAV_ELF_PASSWORD",
        "scope": "NORTH_ATLANTIC Only (25k rows) · PII Masked · 3 Cols Hidden",
        "badge": "ROW FILTERED",
    },
    "admin": {
        "id": "admin",
        "label": "Zetaris Admin",
        "role": "ADMIN",
        "email_key": "ZETARIS_ADMIN_EMAIL",
        "pass_key": "ZETARIS_ADMIN_PASSWORD",
        "scope": "Audit API",
        "badge": "ADMIN",
    },
}

_FORBIDDEN_SQL_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|MERGE|GRANT|REVOKE|COPY|CALL|EXEC|EXECUTE|SET|PUT)\b",
    re.IGNORECASE,
)


def assert_readonly_select(sql: str) -> str:
    """Ensure SQL is a single read-only SELECT or WITH ... SELECT statement."""
    cleaned = str(sql or "").strip()
    if not cleaned:
        raise ValueError("Empty SQL query")
    # Strip trailing semicolon only
    if cleaned.endswith(";"):
        cleaned = cleaned[:-1].strip()
    if ";" in cleaned:
        raise ValueError("Multi-statement SQL is forbidden in read-only client")
    head = cleaned.split(None, 1)[0].upper()
    if head not in ("SELECT", "WITH"):
        raise ValueError(f"Only SELECT/WITH read-only queries are permitted, got: {head}")
    if _FORBIDDEN_SQL_RE.search(cleaned):
        raise ValueError("Refusing SQL containing write/DDL keyword")
    return cleaned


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


def load_config(root_dir: Optional[Path] = None) -> Dict[str, str]:
    """Load Zetaris config from NP_ENV_FILE, demo root .env, and process environment."""
    base = (root_dir or Path(__file__).resolve().parent).resolve()
    candidates: List[Path] = []
    explicit = os.environ.get("NP_ENV_FILE", "").strip()
    if explicit:
        candidates.append(Path(explicit))
    candidates.extend([
        base.parent.parent / "stack" / ".env",
        base.parent.parent / ".env",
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
    return merged


class ZetarisReadOnlyClient:
    """Thread-safe, multi-persona, strictly read-only Zetaris REST client."""

    def __init__(self, env: Optional[Mapping[str, str]] = None) -> None:
        self.env: Dict[str, str] = dict(env) if env is not None else load_config()
        self.base_url: str = self.env.get("ZETARIS_URL", DEFAULT_ZETARIS_URL).rstrip("/")
        self._secrets: List[str] = [
            v
            for k, v in self.env.items()
            if any(tok in k.upper() for tok in ("PASS", "SECRET", "TOKEN", "ACCESS_KEY"))
            and v
            and v != "REPLACE_ME"
            and len(v) > 3
        ]
        self._tok_lock = threading.Lock()
        self._tokens: Dict[str, Tuple[str, str, float]] = {}

    def scrub(self, value: Any) -> str:
        s = json.dumps(value, default=str) if not isinstance(value, str) else value
        for sec in self._secrets:
            s = s.replace(sec, "<redacted>")
        s = re.sub(r"eyJ[\w-]+\.[\w-]+\.[\w-]+", "<jwt>", s)
        return re.sub(
            r'(?i)(password|secret\w*|token|accesskey\w*)(\W{1,4})[^\s\'",)]+',
            r"\1\2<redacted>",
            s,
        )

    def clear_token_cache(self, persona: Optional[str] = None) -> None:
        with self._tok_lock:
            if persona is None:
                self._tokens.clear()
            else:
                self._tokens.pop(persona, None)

    def _http(
        self,
        path: str,
        *,
        method: str = "GET",
        payload: Optional[Dict[str, Any]] = None,
        token: Optional[str] = None,
        org: Optional[str] = None,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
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

    def reload_config(self) -> None:
        fresh = load_config()
        self.env = fresh
        self.base_url = fresh.get("ZETARIS_URL", DEFAULT_ZETARIS_URL).rstrip("/")
        self._secrets = [
            v
            for k, v in self.env.items()
            if any(tok in k.upper() for tok in ("PASS", "SECRET", "TOKEN", "ACCESS_KEY"))
            and v
            and v != "REPLACE_ME"
            and len(v) > 3
        ]

    @staticmethod
    def _is_valid_cred(val: Optional[str]) -> bool:
        v = (val or "").strip()
        return bool(v) and v.upper() != "REPLACE_ME" and "YOUR_" not in v.upper()

    def ensure_login(
        self,
        persona: str,
        *,
        force: bool = False,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> Tuple[bool, str, Optional[str], Optional[str]]:
        spec = PERSONAS.get(persona)
        if not spec:
            return False, f"Unknown persona: {persona}", None, None
        now = time.time()
        with self._tok_lock:
            cached = self._tokens.get(persona)
            if not force and cached and cached[2] > now:
                return True, "", cached[0], cached[1]

        email = self.env.get(spec["email_key"], "").strip()
        password = self.env.get(spec["pass_key"], "").strip()
        if not self._is_valid_cred(email) or not self._is_valid_cred(password):
            self.reload_config()
            email = self.env.get(spec["email_key"], "").strip()
            password = self.env.get(spec["pass_key"], "").strip()
        if not self._is_valid_cred(email) or not self._is_valid_cred(password):
            return False, f"Credentials not configured for {spec['role']} in stack/.env (run python3 stack/init_env.py)", None, None

        code, body = self._http(
            "/api/auth/login",
            method="POST",
            payload={"username": email, "password": password},
            timeout=timeout,
        )
        if code != 200 or not isinstance(body, dict):
            return False, f"Login failed (HTTP {code}): {self.scrub(body)[:180]}", None, None

        tok = (
            body.get("idToken")
            or body.get("token")
            or body.get("accessToken")
            or (body.get("data") or {}).get("token")
            or (body.get("data") or {}).get("accessToken")
        )
        org = (
            body.get("orgId")
            or body.get("organizationId")
            or (body.get("user") or {}).get("orgId")
            or (body.get("data") or {}).get("orgId")
            or ""
        )
        if not tok:
            return False, "Login response missing bearer token", None, None

        with self._tok_lock:
            self._tokens[persona] = (str(tok), str(org), now + TOKEN_TTL_SECONDS)
        return True, "", str(tok), str(org)

    def run_sql(
        self,
        persona: str,
        sql: str,
        *,
        tag: str = "query",
        limit: int = 100,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> Dict[str, Any]:
        safe_sql = assert_readonly_select(sql)
        t0 = time.perf_counter()
        ok, err, tok, org = self.ensure_login(persona, timeout=timeout)
        if not ok or not tok:
            return {
                "ok": False,
                "http": 0,
                "headers": [],
                "data": [],
                "rows": [],
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
                "error": self.scrub(err),
                "sql": safe_sql,
                "tag": tag,
            }

        payload = {"sql": safe_sql, "limit": max(1, min(int(limit), 500))}
        code, body = self._http(
            "/api/proxy/sql-editor/sqls/run-query",
            method="POST",
            payload=payload,
            token=tok,
            org=org,
            timeout=timeout,
        )
        if code == 401:
            ok2, err2, tok2, org2 = self.ensure_login(persona, force=True, timeout=timeout)
            if ok2 and tok2:
                code, body = self._http(
                    "/api/proxy/sql-editor/sqls/run-query",
                    method="POST",
                    payload=payload,
                    token=tok2,
                    org=org2,
                    timeout=timeout,
                )

        ms = round((time.perf_counter() - t0) * 1000.0, 1)
        if code == 200 and isinstance(body, dict):
            headers = list(body.get("headers") or body.get("columns") or [])
            data = list(body.get("data") or body.get("rows") or [])
            dict_rows = [
                {str(headers[i]): row[i] if i < len(row) else None for i in range(len(headers))}
                for row in data
                if isinstance(row, (list, tuple))
            ]
            return {
                "ok": True,
                "http": code,
                "headers": [str(h) for h in headers],
                "data": data,
                "rows": dict_rows,
                "latency_ms": ms,
                "error": None,
                "sql": safe_sql,
                "tag": tag,
            }

        err_msg = ""
        if isinstance(body, dict):
            err_msg = str(body.get("message") or body.get("error") or body)
        else:
            err_msg = str(body)
        return {
            "ok": False,
            "http": code,
            "headers": [],
            "data": [],
            "rows": [],
            "latency_ms": ms,
            "error": self.scrub(err_msg)[:280],
            "sql": safe_sql,
            "tag": tag,
        }

    def fetch_audit_logs(self, *, hours: int = 24, timeout: float = 20.0) -> Dict[str, Any]:
        ok, err, tok, org = self.ensure_login("admin", timeout=timeout)
        if not ok or not tok:
            return {"ok": False, "http": 0, "error": self.scrub(err), "totalCount": 0, "records": []}
        end_ms = int(time.time() * 1000)
        start_ms = end_ms - hours * 3600 * 1000
        code, body = self._http(
            f"/api/proxy/audit/logs?startTime={start_ms}&endTime={end_ms}&pageLimit=50&pageNumber=1",
            method="GET",
            token=tok,
            org=org,
            timeout=timeout,
        )
        if code != 200 or not isinstance(body, dict):
            return {
                "ok": False,
                "http": code,
                "error": self.scrub(body)[:220],
                "totalCount": 0,
                "records": [],
            }
        total_pages = int(body.get("totalPages") or 1)
        total_count = int(body.get("totalCount") or 0)
        recs = list(body.get("records") or [])
        if total_pages > 1:
            _, b_last = self._http(
                f"/api/proxy/audit/logs?startTime={start_ms}&endTime={end_ms}&pageLimit=50&pageNumber={total_pages}",
                method="GET",
                token=tok,
                org=org,
                timeout=timeout,
            )
            if isinstance(b_last, dict) and b_last.get("records"):
                recs = list(b_last.get("records") or [])
        cleaned: List[Dict[str, Any]] = []
        for r in reversed(recs):
            if not isinstance(r, dict):
                continue
            em_raw = str(r.get("userEmail") or "")
            if "NORTHPOLE.DEMO" not in em_raw.upper():
                continue
            m_em = re.search(r"[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+", em_raw)
            em = m_em.group(0).upper() if m_em else em_raw.upper()
            who = (
                "NP_SANTA_CLAUS"
                if "SANTA" in em
                else ("NP_MRS_CLAUS_OPS" if "MRS" in em else ("NP_SLEIGH_NAV_ELF" if "NAV" in em else em))
            )
            cleaned.append({
                "role": who,
                "email": em,
                "api": str(r.get("apiName") or r.get("actionType") or "runSql"),
                "ok": bool(r.get("finishSuccessfully", True)),
                "request_id": str(r.get("requestId") or "")[:18],
                "ts": str(r.get("startTime") or r.get("timestamp") or "")[:19].replace("T", " "),
            })
        return {
            "ok": True,
            "http": 200,
            "totalCount": total_count,
            "records": cleaned[:18],
        }
