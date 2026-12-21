#!/usr/bin/env python3
"""Smoke test suite for One Last Letter — North Pole Observatory Dashboards.

Usage:
  python3 smoke-test.py --mode rehearsal   # Default: tests all 5 dashboards + APIs + terminology guardrails
  python3 smoke-test.py --mode live        # Also verifies live Zetaris (:3000) & stack/zetaris/50_verify_all.py

Respects environment variables MASTER_PORT, COMMAND_CENTRE_PORT, GLOBE_PORT,
WORKSHOP_LEDGER_PORT, STORM_CONSOLE_PORT, and ZETARIS_URL so you can test on
custom ports without colliding with existing local services.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import List, Tuple
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent

MASTER_PORT = int(os.environ.get("MASTER_PORT", "8500"))
COMMAND_CENTRE_PORT = int(os.environ.get("COMMAND_CENTRE_PORT", "8510"))
GLOBE_PORT = int(os.environ.get("GLOBE_PORT", "8528"))
WORKSHOP_LEDGER_PORT = int(os.environ.get("WORKSHOP_LEDGER_PORT", "8529"))
STORM_CONSOLE_PORT = int(os.environ.get("STORM_CONSOLE_PORT", "8540"))
ZETARIS_URL = os.environ.get("ZETARIS_URL", "http://localhost:3000").rstrip("/")

BANNED_PATTERNS = [
    (re.compile(r"zero[- ]copy", re.I), "retired term 'zero copy'"),
    (re.compile(r"\bfederat(ed|ion)\b", re.I), "retired term 'federated/federation'"),
    (re.compile(r"Query Router", re.I), "retired term 'Query Router'"),
    (re.compile(r'"platform_connectors"\s*:\s*86'), "stale connector count 86"),
    (re.compile(r"\b86\+?\s+connectors\b", re.I), "stale connector count 86/86+"),
]


def http_get(url: str, timeout: float = 5.0) -> Tuple[int, str]:
    req = Request(url, headers={"Accept": "application/json,text/html,*/*"})
    with urlopen(req, timeout=timeout) as resp:
        return resp.status, resp.read().decode("utf-8", errors="replace")


def http_post_json(url: str, payload: dict, timeout: float = 5.0) -> Tuple[int, str]:
    data = json.dumps(payload).encode("utf-8")
    req = Request(url, data=data, method="POST", headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=timeout) as resp:
        return resp.status, resp.read().decode("utf-8", errors="replace")


def check_terminology(label: str, text: str, failures: List[str]) -> None:
    for rx, desc in BANNED_PATTERNS:
        if rx.search(text):
            failures.append(f"[TERMINOLOGY] {label} contains {desc}")


def main() -> int:
    parser = argparse.ArgumentParser(description="North Pole Observatory Smoke Tests")
    parser.add_argument("--mode", choices=("rehearsal", "live"), default="rehearsal")
    args = parser.parse_args()

    failures: List[str] = []
    passed = 0

    def check(label: str, fn) -> None:
        nonlocal passed
        try:
            fn()
            print(f"  [PASS] {label}")
            passed += 1
        except Exception as e:
            print(f"  [FAIL] {label}: {e}")
            failures.append(f"{label}: {e}")

    print(f"=== North Pole Observatory Smoke Test (mode={args.mode}) ===")

    html_checks = [
        ("Master Dashboard UI", f"http://127.0.0.1:{MASTER_PORT}/"),
        ("Command Centre UI", f"http://127.0.0.1:{COMMAND_CENTRE_PORT}/"),
        ("3D Globe UI", f"http://127.0.0.1:{GLOBE_PORT}/"),
        ("Workshop & Ledger UI", f"http://127.0.0.1:{WORKSHOP_LEDGER_PORT}/?view=workshop"),
        ("Storm Console UI", f"http://127.0.0.1:{STORM_CONSOLE_PORT}/"),
    ]
    for label, url in html_checks:
        def _run(u=url, lbl=label):
            code, body = http_get(u)
            assert code == 200 and len(body) > 200, f"HTTP {code}, len={len(body)}"
            check_terminology(lbl, body, failures)
        check(f"GET {label}", _run)

    asset_checks = [
        ("Master Observatory BG WebP", f"http://127.0.0.1:{MASTER_PORT}/assets/observatory_bg.webp"),
        ("Master Mrs. Claus WebP", f"http://127.0.0.1:{MASTER_PORT}/assets/mrs_claus.webp"),
        ("Master Dana WebP", f"http://127.0.0.1:{MASTER_PORT}/assets/dana.webp"),
        ("Master Zetaris Explorer WebP", f"http://127.0.0.1:{MASTER_PORT}/assets/zetaris-explorer.webp"),
        ("Globe Polar v3 Earth Texture", f"http://127.0.0.1:{GLOBE_PORT}/public/earth/observatory_gold_polar_v3.webp"),
    ]
    for label, url in asset_checks:
        def _run_asset(u=url):
            req = Request(u)
            with urlopen(req, timeout=5.0) as resp:
                data = resp.read()
                assert resp.status == 200 and len(data) > 1000, f"HTTP {resp.status}, bytes={len(data)}"
        check(f"ASSET {label}", _run_asset)

    json_checks = [
        ("Master /health", f"http://127.0.0.1:{MASTER_PORT}/health", lambda d: d.get("ok") is True and d.get("governed_personas") == 3),
        ("Master /api/status", f"http://127.0.0.1:{MASTER_PORT}/api/status", lambda d: d.get("ok") is True and d.get("kpis", {}).get("live_sources") == 4),
        ("Master /api/sql-examples", f"http://127.0.0.1:{MASTER_PORT}/api/sql-examples", lambda d: d.get("ok") is True and len(d.get("examples", [])) >= 4),
        ("Command Centre /api/health", f"http://127.0.0.1:{COMMAND_CENTRE_PORT}/api/health", lambda d: d.get("ok") is True and d.get("live_sources") == 4),
        ("Command Centre /api/overview", f"http://127.0.0.1:{COMMAND_CENTRE_PORT}/api/overview?persona=santa", lambda d: "kpis" in d and "regions" in d),
        ("Command Centre /api/governance (nav_elf)", f"http://127.0.0.1:{COMMAND_CENTRE_PORT}/api/governance?persona=nav_elf", lambda d: d.get("col_count") == 12),
        ("Command Centre /api/audit", f"http://127.0.0.1:{COMMAND_CENTRE_PORT}/api/audit", lambda d: d.get("ok") is True),
        ("Command Centre /api/provenance", f"http://127.0.0.1:{COMMAND_CENTRE_PORT}/api/provenance", lambda d: d.get("ok") is True),
        ("Globe /health", f"http://127.0.0.1:{GLOBE_PORT}/health", lambda d: d.get("ok") is True or "status" in d),
        ("Workshop-Ledger /health", f"http://127.0.0.1:{WORKSHOP_LEDGER_PORT}/health", lambda d: d.get("ok") is True),
        ("Workshop /api/workshop", f"http://127.0.0.1:{WORKSHOP_LEDGER_PORT}/api/workshop?source=rehearsal", lambda d: "items" in d),
        ("Ledger /api/ledger (nav_elf)", f"http://127.0.0.1:{WORKSHOP_LEDGER_PORT}/api/ledger?source=rehearsal&role=nav_elf", lambda d: "rows" in d),
        ("Storm Console /health", f"http://127.0.0.1:{STORM_CONSOLE_PORT}/health", lambda d: d.get("ok") is True),
        ("Storm Console /api/telemetry", f"http://127.0.0.1:{STORM_CONSOLE_PORT}/api/telemetry", lambda d: "telemetry" in d or "metrics" in d),
    ]
    for label, url, pred in json_checks:
        def _run_json(u=url, p=pred, lbl=label):
            code, body = http_get(u)
            assert code == 200, f"HTTP {code}"
            check_terminology(lbl, body, failures)
            data = json.loads(body)
            assert p(data), f"predicate failed on keys={list(data.keys())}"
        check(f"JSON {label}", _run_json)

    def _check_varied_inventories():
        # Verify Command Centre workshop categories have genuinely varied, non-identical inventories
        code, body = http_get(f"http://127.0.0.1:{COMMAND_CENTRE_PORT}/api/overview?persona=santa")
        assert code == 200, f"HTTP {code}"
        d = json.loads(body)
        w_rows = (d.get("workshop") or {}).get("rows") or []
        assert len(w_rows) >= 6, f"expected >=6 workshop categories, got {len(w_rows)}"
        stocks = [int(r.get("units_on_hand") or 0) for r in w_rows]
        assert len(set(stocks)) >= 6, f"category inventories must be varied, got {stocks}"
        assert max(stocks) > min(stocks) * 2, f"inventory spread too flat: min={min(stocks)}, max={max(stocks)}"

        # Verify Workshop Gauge categories also have varied inventories
        code2, body2 = http_get(f"http://127.0.0.1:{WORKSHOP_LEDGER_PORT}/api/workshop?source=rehearsal")
        assert code2 == 200, f"HTTP {code2}"
        d2 = json.loads(body2)
        items = [it for it in (d2.get("items") or []) if it.get("stock") is not None]
        assert len(items) >= 6, f"expected >=6 known workshop items, got {len(items)}"
        w_stocks = [int(it["stock"]) for it in items]
        assert len(set(w_stocks)) >= 6, f"workshop stocks must be varied, got {w_stocks}"
    check("DATA Varied non-identical category inventories", _check_varied_inventories)

    def _check_naughty_nice_trend():
        # Verify Santa gets 24-day Dec 1-24 global trend
        code, body = http_get(f"http://127.0.0.1:{WORKSHOP_LEDGER_PORT}/api/ledger?source=rehearsal&role=santa")
        assert code == 200, f"HTTP {code}"
        d = json.loads(body)
        trend = d.get("naughty_nice_trend")
        assert isinstance(trend, dict) and len(trend.get("points") or []) == 24, "missing 24-day naughty_nice_trend for santa"
        assert trend.get("scope") == "GLOBAL"

        # Verify Nav Elf gets North Atlantic row-filtered trend
        code2, body2 = http_get(f"http://127.0.0.1:{WORKSHOP_LEDGER_PORT}/api/ledger?source=rehearsal&role=nav_elf")
        assert code2 == 200, f"HTTP {code2}"
        d2 = json.loads(body2)
        trend2 = d2.get("naughty_nice_trend")
        assert isinstance(trend2, dict) and len(trend2.get("points") or []) == 24, "missing 24-day naughty_nice_trend for nav_elf"
        assert trend2.get("scope") == "NORTH_ATLANTIC" and trend2.get("row_filter_active") is True
    check("DATA Marcus Privacy Ledger naughty_nice_trend (Santa + Nav Elf)", _check_naughty_nice_trend)

    def _post_raw():
        code, body = http_post_json(f"http://127.0.0.1:{COMMAND_CENTRE_PORT}/api/governance/test-raw", {"persona": "nav_elf"})
        assert code == 200
        d = json.loads(body)
        assert d.get("ok") is True
    check("POST Command Centre /api/governance/test-raw", _post_raw)

    if args.mode == "live":
        def _check_zetaris():
            req = Request(ZETARIS_URL + "/")
            with urlopen(req, timeout=4.0) as resp:
                assert 200 <= resp.status < 500
        check(f"LIVE Zetaris reachable ({ZETARIS_URL})", _check_zetaris)

        verify_script = ROOT / "stack/zetaris/50_verify_all.py"
        if verify_script.is_file():
            def _run_verify():
                proc = subprocess.run([sys.executable, str(verify_script)], capture_output=True, text=True, timeout=180)
                assert proc.returncode == 0, proc.stderr[-300:] or proc.stdout[-300:]
            check("LIVE stack/zetaris/50_verify_all.py", _run_verify)
        else:
            print("  [INFO] stack/zetaris/50_verify_all.py not present yet (skipping stack verifier)")

    print(f"=== Summary: {passed} passed, {len(failures)} failed ===")
    if failures:
        for f in failures:
            print("  ERROR:", f)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
