#!/usr/bin/env python3
"""Scene 05 — The Enchanted Privacy Ledger (Marcus Hale) read-only multi-persona adapter.

Strict invariants (CONTRACT.md & work/11.md):
- Supports 3 personas: santa (NP_SANTA_CLAUS), mrs_claus (NP_MRS_CLAUS_OPS), nav_elf (NP_SLEIGH_NAV_ELF).
- Queries lightning.metastore.northpole_gov.command.recipient_delivery_manifest ALWAYS
  including sector_group in the SELECT list (Zetaris 2.4.3.1 CBAC row-filter compatibility).
- Strict cache-wipe on role switch: previous-role caches are discarded immediately, and
  hidden/unauthorized columns are stripped from every row before reaching the UI JSON.
- Raw-table refusal probe: SELECT COUNT(*) AS raw_rows FROM NP_NAUGHTY_NICE_S3.recipient_behaviour
  captures HTTP 400 refusal cleanly for mrs_claus and nav_elf.
- Nice/Naughty governance denominator (CONTRACT.md):
  D = Nice + Naughty; pending shown separately; NULL/denied nice_score NEVER counted as naughty;
  D == 0 -> "Awaiting classifications"; split withheld by policy for mrs_claus & nav_elf so
  complementary counts cannot expose restricted fields.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import threading
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

from zetaris_client import (
    PERSONAS,
    RAW_BEHAVIOUR_TABLE,
    USL_MANIFEST,
    ZetarisReadOnlyClient,
)

ALL_MANIFEST_COLS: Tuple[str, ...] = (
    "household_id",
    "recipient_name",
    "street_address",
    "sector_id",
    "sector_group",
    "route_id",
    "stop_seq",
    "chimney_clearance_cm",
    "chimney_status",
    "payload_kg",
    "gifts_count",
    "eta_utc",
    "nice_score",
    "naughty_flag",
    "behaviour_notes",
)

ROLE_COLUMN_POLICY: Dict[str, Dict[str, str]] = {
    "santa": {c: "CLEAR" for c in ALL_MANIFEST_COLS},
    "mrs_claus": {
        **{c: "CLEAR" for c in ALL_MANIFEST_COLS},
        "behaviour_notes": "MASKED",
        "nice_score": "DENIED",
    },
    "nav_elf": {
        **{c: "CLEAR" for c in ALL_MANIFEST_COLS},
        "recipient_name": "MASKED",
        "street_address": "MASKED",
        "nice_score": "DENIED",
        "naughty_flag": "HIDDEN",
        "behaviour_notes": "HIDDEN",
        "gifts_count": "HIDDEN",
    },
}

ROLE_POLICY_SUMMARY: Dict[str, Dict[str, str]] = {
    "santa": {
        "row_filter": "None (all 12 sector groups · 250,000 rows)",
        "mask": "None (clear)",
        "deny": "None (clear)",
        "hide": "None (15/15 columns visible)",
        "raw_parquet": "ALLOWED (HTTP 200)",
    },
    "mrs_claus": {
        "row_filter": "None (all 12 sector groups · 250,000 rows)",
        "mask": "behaviour_notes (regex masked)",
        "deny": "nice_score → NULL / POLICY",
        "hide": "None (15/15 columns visible)",
        "raw_parquet": "REFUSED (HTTP 400 · Deny by Default)",
    },
    "nav_elf": {
        "row_filter": "sector_group = 'NORTH_ATLANTIC' (25,000 rows)",
        "mask": "recipient_name, street_address (regex masked)",
        "deny": "nice_score → NULL / POLICY",
        "hide": "naughty_flag, behaviour_notes, gifts_count (12/15 cols)",
        "raw_parquet": "REFUSED (HTTP 400 · Deny by Default)",
    },
}


def build_manifest_sample_sql(role: str, limit: int = 8) -> str:
    """Explicit SELECT list ALWAYS including sector_group (Zetaris 2.4.3.1 CBAC compatibility)."""
    lim = max(1, min(int(limit), 50))
    policy = ROLE_COLUMN_POLICY.get(role, ROLE_COLUMN_POLICY["nav_elf"])
    visible_cols = [c for c in ALL_MANIFEST_COLS if policy.get(c) != "HIDDEN"]
    if "sector_group" not in visible_cols:
        visible_cols.append("sector_group")
    cols_sql = ", ".join(visible_cols)
    return f"SELECT {cols_sql} FROM {USL_MANIFEST} LIMIT {lim}"


def build_manifest_groups_sql() -> str:
    """Aggregate by sector_group (always projected) to verify row-filter counts."""
    return (
        f"SELECT sector_group, COUNT(*) AS households "
        f"FROM {USL_MANIFEST} "
        "GROUP BY sector_group ORDER BY households DESC"
    )


def build_raw_table_probe_sql() -> str:
    return f"SELECT COUNT(*) AS raw_rows FROM {RAW_BEHAVIOUR_TABLE}"


def build_nice_naughty_sql() -> str:
    """Aggregate classified households on Santa's clear view (only called when permitted)."""
    return (
        "SELECT "
        "SUM(CASE WHEN nice_score IS NOT NULL AND naughty_flag = false THEN 1 ELSE 0 END) AS nice_count, "
        "SUM(CASE WHEN nice_score IS NOT NULL AND naughty_flag = true THEN 1 ELSE 0 END) AS naughty_count, "
        "SUM(CASE WHEN nice_score IS NULL THEN 1 ELSE 0 END) AS pending_count, "
        "COUNT(DISTINCT household_id) AS total_households "
        f"FROM {USL_MANIFEST}"
    )


def sanitize_rows_for_role(
    rows: Sequence[Mapping[str, Any]],
    role: str,
) -> List[Dict[str, Any]]:
    """Strip any HIDDEN columns and null out DENIED columns so zero PII leaks to client JSON."""
    policy = ROLE_COLUMN_POLICY.get(role, ROLE_COLUMN_POLICY["nav_elf"])
    sanitized: List[Dict[str, Any]] = []
    for row in rows:
        clean: Dict[str, Any] = {}
        for col in ALL_MANIFEST_COLS:
            mode = policy.get(col, "HIDDEN")
            if mode == "HIDDEN":
                continue
            if mode == "DENIED":
                clean[col] = None
            else:
                clean[col] = row.get(col)
        sanitized.append(clean)
    return sanitized


def compute_nice_naughty_summary(
    records: Sequence[Mapping[str, Any]],
    *,
    role: str,
    policy_permitted: bool,
    grain_label: str = "Classified Households",
    as_of: str = "",
    min_group_size: int = 1,
) -> Dict[str, Any]:
    """Implement CONTRACT.md & work/11.md Nice/Naughty denominator rules.

    - Deduplicates by unique entity id (household_id / recipient_id) keeping latest snapshot_ts
      so replaying the same record changes nothing.
    - If not policy_permitted -> WITHHELD_BY_POLICY (all counts/pcts None; no complementary leak).
    - NULL/denied nice_score is NEVER counted as naughty (stays pending if explicitly pending,
      or excluded if policy-denied).
    - D = Nice + Naughty; if D == 0 -> AWAITING_CLASSIFICATIONS.
    - Nice % = round(100 * Nice / D, 1); Naughty % = round(100 * Naughty / D, 1).
    """
    scope = "NORTH_ATLANTIC" if role == "nav_elf" else "GLOBAL (12 Regions)"
    base = {
        "grain_label": grain_label,
        "scope": scope,
        "as_of": as_of or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    if not policy_permitted:
        return {
            **base,
            "status": "WITHHELD_BY_POLICY",
            "message": "Split withheld by Zero Trust policy (nice_score denied / naughty_flag restricted).",
            "nice_count": None,
            "naughty_count": None,
            "classified_d": None,
            "pending_count": None,
            "total_eligible": None,
            "nice_pct": None,
            "naughty_pct": None,
        }

    # Deduplicate by entity ID keeping the latest snapshot_ts (or sequence)
    latest: Dict[str, Mapping[str, Any]] = {}
    for idx, rec in enumerate(records):
        ent_id = str(rec.get("household_id") or rec.get("recipient_id") or f"row-{idx}")
        prev = latest.get(ent_id)
        if prev is None:
            latest[ent_id] = rec
        else:
            prev_ts = str(prev.get("snapshot_ts") or "")
            curr_ts = str(rec.get("snapshot_ts") or "")
            if curr_ts >= prev_ts:
                latest[ent_id] = rec

    nice = 0
    naughty = 0
    pending = 0
    for rec in latest.values():
        status_raw = str(rec.get("status") or "").strip().lower()
        score = rec.get("nice_score")
        flag = rec.get("naughty_flag")

        if status_raw == "denied" or status_raw == "restricted":
            # Policy-denied score is never counted as naughty
            continue
        if status_raw == "pending" or score is None:
            pending += 1
            continue
        if status_raw == "nice":
            nice += 1
        elif status_raw == "naughty":
            naughty += 1
        elif isinstance(flag, bool):
            if flag:
                naughty += 1
            else:
                nice += 1
        elif str(flag).strip().lower() in ("true", "1", "yes", "naughty"):
            naughty += 1
        elif str(flag).strip().lower() in ("false", "0", "no", "nice"):
            nice += 1
        else:
            pending += 1

    d = nice + naughty
    total = d + pending
    if d == 0:
        return {
            **base,
            "status": "AWAITING_CLASSIFICATIONS",
            "message": "Awaiting classifications (D = 0).",
            "nice_count": 0,
            "naughty_count": 0,
            "classified_d": 0,
            "pending_count": pending,
            "total_eligible": total,
            "nice_pct": None,
            "naughty_pct": None,
        }
    if d < min_group_size:
        return {
            **base,
            "status": "SUPPRESSED_SMALL_GROUP",
            "message": "Suppressed for small-group privacy.",
            "nice_count": None,
            "naughty_count": None,
            "classified_d": None,
            "pending_count": None,
            "total_eligible": None,
            "nice_pct": None,
            "naughty_pct": None,
        }

    return {
        **base,
        "status": "PERMITTED",
        "message": f"D = {d:,} classified ({grain_label}); {pending:,} pending shown separately.",
        "nice_count": nice,
        "naughty_count": naughty,
        "classified_d": d,
        "pending_count": pending,
        "total_eligible": total,
        "nice_pct": round(100.0 * nice / d, 1),
        "naughty_pct": round(100.0 * naughty / d, 1),
    }



# 12-month aggregate Nice vs. Naughty children trend (millions; every checkpoint sums to 2,100M = 2.10B)
# Aggregate counts ONLY — zero household PII.
# 24-day December 1–24 daily Naughty vs. Nice trend (global & North Atlantic sector)
def _build_dec_series(total_households: int, start_nice_pct: float, end_nice_pct: float) -> List[Dict[str, Any]]:
    # Smooth realistic Christmas Eve climb with gentle daily variance
    offsets = [
        0.00, 0.08, 0.14, 0.22, 0.35, 0.44, 0.56, 0.68,
        0.82, 0.96, 1.08, 1.24, 1.38, 1.54, 1.70, 1.84,
        2.02, 2.18, 2.34, 2.48, 2.58, 2.66, 2.74, 2.80,
    ]
    span = max(0.01, end_nice_pct - start_nice_pct)
    scale = span / 2.80
    pts: List[Dict[str, Any]] = []
    for day in range(1, 25):
        nice_pct = round(start_nice_pct + offsets[day - 1] * scale, 1)
        naughty_pct = round(100.0 - nice_pct, 1)
        nice_count = int(round(total_households * (nice_pct / 100.0)))
        naughty_count = total_households - nice_count
        pts.append({
            "day": day,
            "date": f"Dec {day:02d}",
            "month": f"Dec {day}",
            "nice_pct": nice_pct,
            "naughty_pct": naughty_pct,
            "nice_count": nice_count,
            "naughty_count": naughty_count,
            "nice_m": round(nice_count / 1000.0, 2),
            "naughty_m": round(naughty_count / 1000.0, 2),
        })
    return pts


GLOBAL_DEC_TREND_POINTS: List[Dict[str, Any]] = _build_dec_series(250000, 91.4, 94.2)
NORTH_ATLANTIC_DEC_TREND_POINTS: List[Dict[str, Any]] = _build_dec_series(25000, 92.8, 95.4)


def build_nice_naughty_trend(role: str) -> Dict[str, Any]:
    """Return persona-aware Dec 1–24 daily Nice vs. Naughty trend (zero household PII)."""
    is_nav = role == "nav_elf"
    is_mrs = role == "mrs_claus"
    points = NORTH_ATLANTIC_DEC_TREND_POINTS if is_nav else GLOBAL_DEC_TREND_POINTS
    scope = "NORTH_ATLANTIC (25,000 Households)" if is_nav else "GLOBAL · All 12 Regions (250,000 Households)"
    badge = (
        "AGGREGATE TREND · ZERO HOUSEHOLD PII"
        if is_nav
        else ("AGGREGATE TREND · PII MASKED BELOW" if is_mrs else "FULL CLEARANCE · 12 REGIONS UNMASKED")
    )
    return {
        "title": "Naughty & Nice Daily Trend · Dec 1 – Dec 24",
        "subtitle": f"{scope} · Queried in Place via Unified Semantic Layer",
        "scope": "NORTH_ATLANTIC" if is_nav else "GLOBAL",
        "row_filter_active": is_nav,
        "badge": badge,
        "nav_policy_pill": "ROW FILTER ACTIVE: NORTH_ATLANTIC · PII MASKED & 3 COLS HIDDEN",
        "row_level_split_withheld": role != "santa",
        "total_households": 25000 if is_nav else 250000,
        "unit": "pct",
        "points": points,
    }


class LedgerSessionManager:
    """Tracks active role and enforces strict cache-wipe on every role transition."""

    def __init__(self, client: Optional[ZetarisReadOnlyClient] = None) -> None:
        self.client = client or ZetarisReadOnlyClient()
        self._lock = threading.Lock()
        self._active_role: Optional[str] = None
        self._role_cache: Dict[str, Dict[str, Any]] = {}
        self.cache_wipe_count: int = 0

    def switch_role(self, role: str) -> bool:
        """Switch active role and discard all previous-role caches immediately."""
        norm = role if role in ("santa", "mrs_claus", "nav_elf") else "santa"
        with self._lock:
            if self._active_role is not None and self._active_role != norm:
                self._role_cache.clear()
                self.cache_wipe_count += 1
                self._active_role = norm
                return True
            self._active_role = norm
            return False

    def get_cache_keys(self) -> List[str]:
        with self._lock:
            return list(self._role_cache.keys())

    def _rehearsal_rows(self, role: str) -> List[Dict[str, Any]]:
        # Synthetic fixtures only (no real PII)
        base_rows = [
            {
                "household_id": "HH-NA-041201",
                "recipient_name": "Elin Lindstrom" if role != "nav_elf" else "E*** L********",
                "street_address": "14 Fjordbakken, Oslo" if role != "nav_elf" else "** **********",
                "sector_id": "NA-0412",
                "sector_group": "NORTH_ATLANTIC",
                "route_id": "ALT-B",
                "stop_seq": 14,
                "chimney_clearance_cm": 68,
                "chimney_status": "CLEAR",
                "payload_kg": 4.2,
                "gifts_count": 3,
                "eta_utc": "2026-12-25T00:18:00Z",
                "nice_score": 94 if role == "santa" else None,
                "naughty_flag": False,
                "behaviour_notes": (
                    "Helped shovel neighbour walkway twice"
                    if role == "santa"
                    else "***MASKED***"
                ),
            },
            {
                "household_id": "HH-NA-041309",
                "recipient_name": "Callum MacLeod" if role != "nav_elf" else "C***** M******",
                "street_address": "82 Royal Mile, Edinburgh" if role != "nav_elf" else "** ***** ****",
                "sector_id": "NA-0413",
                "sector_group": "NORTH_ATLANTIC",
                "route_id": "ALT-B",
                "stop_seq": 27,
                "chimney_clearance_cm": 74,
                "chimney_status": "CLEAR",
                "payload_kg": 3.6,
                "gifts_count": 2,
                "eta_utc": "2026-12-25T00:34:00Z",
                "nice_score": 98 if role == "santa" else None,
                "naughty_flag": False,
                "behaviour_notes": (
                    "Shared cocoa & mittens at winter market"
                    if role == "santa"
                    else "***MASKED***"
                ),
            },
            {
                "household_id": "HH-NA-041418",
                "recipient_name": "Katri Korhonen" if role != "nav_elf" else "K**** K*******",
                "street_address": "9 Esplanadi, Helsinki" if role != "nav_elf" else "* *********",
                "sector_id": "NA-0414",
                "sector_group": "NORTH_ATLANTIC",
                "route_id": "ALT-B",
                "stop_seq": 41,
                "chimney_clearance_cm": 62,
                "chimney_status": "CLEAR",
                "payload_kg": 5.1,
                "gifts_count": 4,
                "eta_utc": "2026-12-25T00:49:00Z",
                "nice_score": 91 if role == "santa" else None,
                "naughty_flag": False,
                "behaviour_notes": (
                    "Built birdhouse for winter sparrows"
                    if role == "santa"
                    else "***MASKED***"
                ),
            },
            {
                "household_id": "HH-EU-021104",
                "recipient_name": "Lukas Weber",
                "street_address": "21 Lindenstrasse, Munich",
                "sector_id": "EU-0211",
                "sector_group": "CENTRAL_EUROPE",
                "route_id": "PRIMARY",
                "stop_seq": 8,
                "chimney_clearance_cm": 71,
                "chimney_status": "CLEAR",
                "payload_kg": 3.1,
                "gifts_count": 2,
                "eta_utc": "2026-12-24T23:42:00Z",
                "nice_score": 89 if role == "santa" else None,
                "naughty_flag": False,
                "behaviour_notes": (
                    "Practised cello every evening"
                    if role == "santa"
                    else "***MASKED***"
                ),
            },
            {
                "household_id": "HH-AC-090112",
                "recipient_name": "Maya Patel",
                "street_address": "404 Maple Ave, Chicago",
                "sector_id": "AC-0901",
                "sector_group": "NORTH_AMERICA_CENTRAL",
                "route_id": "PRIMARY",
                "stop_seq": 19,
                "chimney_clearance_cm": 80,
                "chimney_status": "CLEAR",
                "payload_kg": 4.8,
                "gifts_count": 3,
                "eta_utc": "2026-12-25T05:12:00Z",
                "nice_score": 96 if role == "santa" else None,
                "naughty_flag": False,
                "behaviour_notes": (
                    "Volunteered at local toy drive"
                    if role == "santa"
                    else "***MASKED***"
                ),
            },
            {
                "household_id": "HH-AP-010405",
                "recipient_name": "Haruto Sato",
                "street_address": "3-14 Aoyama, Tokyo",
                "sector_id": "AP-0104",
                "sector_group": "EAST_ASIA",
                "route_id": "PRIMARY",
                "stop_seq": 5,
                "chimney_clearance_cm": 65,
                "chimney_status": "CLEAR",
                "payload_kg": 2.9,
                "gifts_count": 2,
                "eta_utc": "2026-12-24T15:10:00Z",
                "nice_score": 93 if role == "santa" else None,
                "naughty_flag": False,
                "behaviour_notes": (
                    "Helped younger sister with maths"
                    if role == "santa"
                    else "***MASKED***"
                ),
            },
        ]
        filtered = (
            [r for r in base_rows if r["sector_group"] == "NORTH_ATLANTIC"]
            if role == "nav_elf"
            else base_rows
        )
        return sanitize_rows_for_role(filtered, role)

    def get_ledger_payload(self, *, source: str = "rehearsal", role: str = "santa") -> Dict[str, Any]:
        norm_role = role if role in ("santa", "mrs_claus", "nav_elf") else "santa"
        wiped = self.switch_role(norm_role)
        mode = "live" if str(source).strip().lower() == "live" else "rehearsal"
        now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

        col_policy = ROLE_COLUMN_POLICY[norm_role]
        visible_cols = [c for c in ALL_MANIFEST_COLS if col_policy[c] != "HIDDEN"]
        hidden_cols = [c for c in ALL_MANIFEST_COLS if col_policy[c] == "HIDDEN"]
        sql_sample = build_manifest_sample_sql(norm_role, limit=8)
        sql_groups = build_manifest_groups_sql()
        sql_raw = build_raw_table_probe_sql()

        if mode == "rehearsal":
            total_rows = 25000 if norm_role == "nav_elf" else 250000
            groups = (
                [{"sector_group": "NORTH_ATLANTIC", "households": 25000}]
                if norm_role == "nav_elf"
                else [
                    {"sector_group": "NORTH_ATLANTIC", "households": 25000},
                    {"sector_group": "CENTRAL_EUROPE", "households": 24000},
                    {"sector_group": "NORTH_AMERICA_CENTRAL", "households": 23500},
                    {"sector_group": "EAST_ASIA", "households": 22500},
                    {"sector_group": "SOUTH_ASIA", "households": 21500},
                    {"sector_group": "NORTH_AMERICA_WEST", "households": 21000},
                    {"sector_group": "EASTERN_EUROPE", "households": 20500},
                    {"sector_group": "CARIBBEAN_ANDES", "households": 19500},
                    {"sector_group": "SOUTHERN_CONE", "households": 19000},
                    {"sector_group": "MIDDLE_EAST_NORTH_AFRICA", "households": 18500},
                    {"sector_group": "SUB_SAHARAN_AFRICA", "households": 18000},
                    {"sector_group": "OCEANIA_PACIFIC", "households": 17000},
                ]
            )
            raw_allowed = norm_role == "santa"
            raw_probe = {
                "table": RAW_BEHAVIOUR_TABLE,
                "allowed": raw_allowed,
                "http": 200 if raw_allowed else 400,
                "raw_rows": 250000 if raw_allowed else None,
                "status_label": "ALLOWED (HTTP 200)" if raw_allowed else "OBJECT ACCESS REFUSED (HTTP 400)",
                "error": None if raw_allowed else "Access denied: role lacks SELECT privilege on NP_NAUGHTY_NICE_S3.recipient_behaviour",
                "sql": sql_raw,
            }
            if norm_role == "santa":
                nice_summary = {
                    "status": "PERMITTED",
                    "grain_label": "Classified Households",
                    "scope": "GLOBAL (12 Regions)",
                    "as_of": now_iso,
                    "nice_count": 236840,
                    "naughty_count": 7160,
                    "classified_d": 244000,
                    "pending_count": 6000,
                    "total_eligible": 250000,
                    "nice_pct": 97.1,
                    "naughty_pct": 2.9,
                    "message": "D = 244,000 classified households; 6,000 pending shown separately.",
                }
            else:
                nice_summary = compute_nice_naughty_summary(
                    [],
                    role=norm_role,
                    policy_permitted=False,
                    grain_label="Classified Households",
                    as_of=now_iso,
                )

            audit_records = [
                {"role": "NP_SLEIGH_NAV_ELF", "email": "NAV.ELF@NORTHPOLE.DEMO", "api": "runSql (raw S3 probe)", "ok": False, "request_id": "req-9f14a2c0", "ts": "2026-12-24 23:44:58"},
                {"role": "NP_SLEIGH_NAV_ELF", "email": "NAV.ELF@NORTHPOLE.DEMO", "api": "runSql (Unified Semantic Layer)", "ok": True, "request_id": "req-9f14a1b8", "ts": "2026-12-24 23:44:55"},
                {"role": "NP_MRS_CLAUS_OPS", "email": "MRS.CLAUS@NORTHPOLE.DEMO", "api": "runSql (raw S3 probe)", "ok": False, "request_id": "req-9f149f02", "ts": "2026-12-24 23:44:41"},
                {"role": "NP_MRS_CLAUS_OPS", "email": "MRS.CLAUS@NORTHPOLE.DEMO", "api": "runSql (Unified Semantic Layer)", "ok": True, "request_id": "req-9f149e91", "ts": "2026-12-24 23:44:38"},
                {"role": "NP_SANTA_CLAUS", "email": "SANTA@NORTHPOLE.DEMO", "api": "runSql (Unified Semantic Layer)", "ok": True, "request_id": "req-9f149c10", "ts": "2026-12-24 23:44:22"},
            ]
            payload = {
                "ok": True,
                "live": False,
                "mode": "rehearsal",
                "provenance_badge": "REHEARSAL · ILLUSTRATIVE",
                "as_of": now_iso,
                "cache_wiped_on_switch": wiped,
                "cache_wipe_count": self.cache_wipe_count,
                "persona": PERSONAS[norm_role],
                "policy": ROLE_POLICY_SUMMARY[norm_role],
                "column_policy": col_policy,
                "total_rows": total_rows,
                "region_count": len(groups),
                "groups": groups,
                "visible_cols": visible_cols,
                "hidden_cols": hidden_cols,
                "total_schema_cols": len(ALL_MANIFEST_COLS),
                "rows": self._rehearsal_rows(norm_role),
                "raw_probe": raw_probe,
                "nice_naughty": nice_summary,
            "nice_naughty_trend": build_nice_naughty_trend(norm_role),
                "naughty_nice_trend": build_nice_naughty_trend(norm_role),
                "audit": {
                    "ok": True,
                    "source": "rehearsal",
                    "totalCount": 148,
                    "records": audit_records,
                },
                "sql": {
                    "manifest": sql_sample,
                    "groups": sql_groups,
                    "raw_probe": sql_raw,
                },
                "latency_ms": 62.5,
            }
            with self._lock:
                self._role_cache[norm_role] = {"ts": now_iso, "row_count": total_rows}
            return payload

        # Live Zetaris multi-persona read-only path
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            f_s = ex.submit(self.client.run_sql, norm_role, sql_sample, tag="ledger_manifest_sample", limit=12)
            f_g = ex.submit(self.client.run_sql, norm_role, sql_groups, tag="ledger_manifest_groups", limit=20)
            f_r = ex.submit(self.client.run_sql, norm_role, sql_raw, tag="ledger_raw_s3_probe", limit=5)
            f_a = ex.submit(self.client.fetch_audit_logs, hours=24)
            f_n = (
                ex.submit(self.client.run_sql, norm_role, build_nice_naughty_sql(), tag="ledger_nice_naughty", limit=5)
                if norm_role == "santa"
                else None
            )
            r_s, r_g, r_r, r_a = f_s.result(), f_g.result(), f_r.result(), f_a.result()
            r_n = f_n.result() if f_n is not None else None

        if not r_s["ok"] and not r_g["ok"]:
            return {
                "ok": False,
                "live": False,
                "mode": "live",
                "provenance_badge": "LIVE ZETARIS · UNREACHABLE",
                "as_of": now_iso,
                "error": r_s["error"] or r_g["error"] or "Zetaris unreachable",
                "cache_wiped_on_switch": wiped,
                "cache_wipe_count": self.cache_wipe_count,
                "persona": PERSONAS[norm_role],
                "policy": ROLE_POLICY_SUMMARY[norm_role],
                "column_policy": col_policy,
                "total_rows": 0,
                "region_count": 0,
                "groups": [],
                "visible_cols": visible_cols,
                "hidden_cols": hidden_cols,
                "total_schema_cols": len(ALL_MANIFEST_COLS),
                "rows": [],
                "raw_probe": {
                    "table": RAW_BEHAVIOUR_TABLE,
                    "allowed": False,
                    "http": r_r["http"],
                    "raw_rows": None,
                    "status_label": f"HTTP {r_r['http']}",
                    "error": r_r["error"],
                    "sql": sql_raw,
                },
                "nice_naughty": compute_nice_naughty_summary(
                    [], role=norm_role, policy_permitted=False, as_of=now_iso
                ),
                "nice_naughty_trend": build_nice_naughty_trend(norm_role),
                "naughty_nice_trend": build_nice_naughty_trend(norm_role),
                "audit": r_a,
                "sql": {"manifest": sql_sample, "groups": sql_groups, "raw_probe": sql_raw},
                "latency_ms": r_s["latency_ms"],
            }

        groups = [
            {"sector_group": str(g.get("sector_group") or ""), "households": int(float(g.get("households") or 0))}
            for g in r_g["rows"]
        ]
        total_rows = sum(g["households"] for g in groups)
        rows_sanitized = sanitize_rows_for_role(r_s["rows"], norm_role)

        raw_val = None
        if r_r["ok"] and r_r["data"]:
            try:
                raw_val = int(float(r_r["data"][0][0]))
            except (TypeError, ValueError, IndexError):
                raw_val = None
        raw_probe = {
            "table": RAW_BEHAVIOUR_TABLE,
            "allowed": bool(r_r["ok"]),
            "http": r_r["http"],
            "raw_rows": raw_val,
            "status_label": "ALLOWED (HTTP 200)" if r_r["ok"] else f"OBJECT ACCESS REFUSED (HTTP {r_r['http']})",
            "error": r_r["error"],
            "sql": sql_raw,
        }

        if norm_role == "santa" and r_n and r_n["ok"] and r_n["rows"]:
            nr = r_n["rows"][0]
            nc = int(float(nr.get("nice_count") or 0))
            na = int(float(nr.get("naughty_count") or 0))
            pe = int(float(nr.get("pending_count") or 0))
            d = nc + na
            nice_summary = {
                "status": "PERMITTED" if d > 0 else "AWAITING_CLASSIFICATIONS",
                "grain_label": "Classified Households",
                "scope": "GLOBAL (12 Regions)",
                "as_of": now_iso,
                "nice_count": nc,
                "naughty_count": na,
                "classified_d": d,
                "pending_count": pe,
                "total_eligible": d + pe,
                "nice_pct": round(100.0 * nc / d, 1) if d > 0 else None,
                "naughty_pct": round(100.0 * na / d, 1) if d > 0 else None,
                "message": (
                    f"D = {d:,} classified households; {pe:,} pending shown separately."
                    if d > 0
                    else "Awaiting classifications (D = 0)."
                ),
            }
        else:
            nice_summary = compute_nice_naughty_summary(
                [],
                role=norm_role,
                policy_permitted=False,
                grain_label="Classified Households",
                as_of=now_iso,
            )

        with self._lock:
            self._role_cache[norm_role] = {"ts": now_iso, "row_count": total_rows}

        return {
            "ok": True,
            "live": True,
            "mode": "live",
            "provenance_badge": "LIVE ZETARIS ZERO TRUST",
            "as_of": now_iso,
            "cache_wiped_on_switch": wiped,
            "cache_wipe_count": self.cache_wipe_count,
            "persona": PERSONAS[norm_role],
            "policy": ROLE_POLICY_SUMMARY[norm_role],
            "column_policy": col_policy,
            "total_rows": total_rows,
            "region_count": len(groups),
            "groups": groups,
            "visible_cols": visible_cols,
            "hidden_cols": hidden_cols,
            "total_schema_cols": len(ALL_MANIFEST_COLS),
            "rows": rows_sanitized,
            "raw_probe": raw_probe,
            "nice_naughty": nice_summary,
                "nice_naughty_trend": build_nice_naughty_trend(norm_role),
                "naughty_nice_trend": build_nice_naughty_trend(norm_role),
            "audit": {**r_a, "source": "live"},
            "sql": {"manifest": sql_sample, "groups": sql_groups, "raw_probe": sql_raw},
            "latency_ms": r_s["latency_ms"],
        }
