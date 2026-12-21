"""Rehearsal preview dataset for North Pole Command Centre (:8510).

Used ONLY when DASHBOARD_MODE=rehearsal or when DASHBOARD_MODE=auto and local Zetaris
is not yet running. Every response carries mode="rehearsal" so the UI transparently
displays a REHEARSAL PREVIEW badge and switches to LIVE ZETARIS automatically once
Zetaris is reachable.
"""

from __future__ import annotations

import datetime as dt
import time
from typing import Any, Dict, List

_BLIZZARD_ACTIVE = False
_PROVENANCE_LOG: List[Dict[str, Any]] = []

REGIONS = [
    {"region_code": "NORTH_AMERICA", "sectors": 18, "recipients_total": 312000000, "wishes_received": 309800000, "wishes_matched_pct": 99.3, "mail_backlog": 18400, "units_on_hand": 298400000, "units_queued": 13600000, "units_blocked": 0, "build_coverage_pct": 99.4, "elves_on_shift": 1840, "nice_households_pct": 91.2},
    {"region_code": "EUROPE_WEST", "sectors": 16, "recipients_total": 268000000, "wishes_received": 266500000, "wishes_matched_pct": 99.4, "mail_backlog": 14200, "units_on_hand": 259200000, "units_queued": 8800000, "units_blocked": 0, "build_coverage_pct": 99.6, "elves_on_shift": 1620, "nice_households_pct": 92.8},
    {"region_code": "NORTH_ATLANTIC", "sectors": 8, "recipients_total": 94000000, "wishes_received": 93600000, "wishes_matched_pct": 99.6, "mail_backlog": 4100, "units_on_hand": 91200000, "units_queued": 2800000, "units_blocked": 0, "build_coverage_pct": 99.7, "elves_on_shift": 840, "nice_households_pct": 93.4},
    {"region_code": "ASIA_EAST", "sectors": 20, "recipients_total": 445000000, "wishes_received": 441200000, "wishes_matched_pct": 99.1, "mail_backlog": 22900, "units_on_hand": 430100000, "units_queued": 14900000, "units_blocked": 0, "build_coverage_pct": 99.2, "elves_on_shift": 2310, "nice_households_pct": 90.6},
    {"region_code": "ASIA_SOUTH", "sectors": 18, "recipients_total": 388000000, "wishes_received": 384100000, "wishes_matched_pct": 99.0, "mail_backlog": 19500, "units_on_hand": 374800000, "units_queued": 13200000, "units_blocked": 0, "build_coverage_pct": 99.1, "elves_on_shift": 1980, "nice_households_pct": 91.5},
    {"region_code": "SOUTH_AMERICA", "sectors": 14, "recipients_total": 216000000, "wishes_received": 214400000, "wishes_matched_pct": 99.3, "mail_backlog": 11300, "units_on_hand": 209500000, "units_queued": 6500000, "units_blocked": 0, "build_coverage_pct": 99.5, "elves_on_shift": 1240, "nice_households_pct": 92.1},
    {"region_code": "AFRICA_NORTH", "sectors": 10, "recipients_total": 124000000, "wishes_received": 122800000, "wishes_matched_pct": 99.0, "mail_backlog": 7400, "units_on_hand": 119800000, "units_queued": 4200000, "units_blocked": 0, "build_coverage_pct": 99.3, "elves_on_shift": 760, "nice_households_pct": 91.8},
    {"region_code": "AFRICA_SOUTH", "sectors": 10, "recipients_total": 112000000, "wishes_received": 110900000, "wishes_matched_pct": 99.0, "mail_backlog": 6900, "units_on_hand": 108400000, "units_queued": 3600000, "units_blocked": 0, "build_coverage_pct": 99.2, "elves_on_shift": 710, "nice_households_pct": 92.0},
    {"region_code": "MIDDLE_EAST", "sectors": 8, "recipients_total": 76000000, "wishes_received": 75400000, "wishes_matched_pct": 99.2, "mail_backlog": 4800, "units_on_hand": 73800000, "units_queued": 2200000, "units_blocked": 0, "build_coverage_pct": 99.4, "elves_on_shift": 540, "nice_households_pct": 91.9},
    {"region_code": "OCEANIA", "sectors": 6, "recipients_total": 28000000, "wishes_received": 27850000, "wishes_matched_pct": 99.5, "mail_backlog": 1600, "units_on_hand": 27300000, "units_queued": 700000, "units_blocked": 0, "build_coverage_pct": 99.8, "elves_on_shift": 320, "nice_households_pct": 94.1},
    {"region_code": "EUROPE_EAST", "sectors": 10, "recipients_total": 79000000, "wishes_received": 78400000, "wishes_matched_pct": 99.2, "mail_backlog": 5100, "units_on_hand": 76600000, "units_queued": 2400000, "units_blocked": 0, "build_coverage_pct": 99.5, "elves_on_shift": 620, "nice_households_pct": 92.4},
    {"region_code": "ARCTIC_RIM", "sectors": 4, "recipients_total": 12000000, "wishes_received": 11960000, "wishes_matched_pct": 99.7, "mail_backlog": 620, "units_on_hand": 11800000, "units_queued": 200000, "units_blocked": 0, "build_coverage_pct": 99.9, "elves_on_shift": 240, "nice_households_pct": 95.3},
]

WORKSHOP_ROWS = [
    {"toy_category": "Wooden Trains", "units_on_hand": 42800, "units_queued": 1400, "wish_demand": 43100, "readiness_pct": 99.3},
    {"toy_category": "Plush Bears", "units_on_hand": 58400, "units_queued": 900, "wish_demand": 58900, "readiness_pct": 99.2},
    {"toy_category": "STEM Robotics", "units_on_hand": 36200, "units_queued": 2100, "wish_demand": 37400, "readiness_pct": 96.8},
    {"toy_category": "Storybooks", "units_on_hand": 64900, "units_queued": 500, "wish_demand": 65100, "readiness_pct": 99.7},
    {"toy_category": "Brass Compasses", "units_on_hand": 19500, "units_queued": 420, "wish_demand": 19650, "readiness_pct": 99.2},
    {"toy_category": "Sleds & Skates", "units_on_hand": 27600, "units_queued": 850, "wish_demand": 28100, "readiness_pct": 98.2},
]

SAMPLE_MANIFEST = [
    {"household_id": "HH-NA-00412", "recipient_name": "Clara Henderson", "street_address": "14 Royal Mile, Edinburgh", "sector_id": "NA-SCT-01", "sector_group": "NORTH_ATLANTIC", "route_id": "RT-ALT-B", "stop_seq": 1, "chimney_clearance_cm": 62, "chimney_status": "CLEAR", "payload_kg": 1.8, "gifts_count": 3, "eta_utc": "2026-12-24T23:54:00Z", "nice_score": 98.4, "naughty_flag": False, "behaviour_notes": "Wrote one last letter for her little brother"},
    {"household_id": "HH-NA-00413", "recipient_name": "Ewan MacLeod", "street_address": "28 Calton Hill, Edinburgh", "sector_id": "NA-SCT-01", "sector_group": "NORTH_ATLANTIC", "route_id": "RT-ALT-B", "stop_seq": 2, "chimney_clearance_cm": 58, "chimney_status": "CLEAR", "payload_kg": 2.1, "gifts_count": 2, "eta_utc": "2026-12-24T23:55:00Z", "nice_score": 95.7, "naughty_flag": False, "behaviour_notes": "Helped shovel snow for neighbours"},
    {"household_id": "HH-NA-00414", "recipient_name": "Freya Lindholm", "street_address": "9 Laugavegur, Reykjavik", "sector_id": "NA-ISL-02", "sector_group": "NORTH_ATLANTIC", "route_id": "RT-ALT-B", "stop_seq": 3, "chimney_clearance_cm": 54, "chimney_status": "NARROW", "payload_kg": 1.5, "gifts_count": 2, "eta_utc": "2026-12-24T23:41:00Z", "nice_score": 96.2, "naughty_flag": False, "behaviour_notes": "Shared hot cocoa with classmates"},
    {"household_id": "HH-EU-01102", "recipient_name": "Lukas Weber", "street_address": "42 Zeil, Frankfurt", "sector_id": "EU-DE-04", "sector_group": "EUROPE_WEST", "route_id": "RT-EU-04", "stop_seq": 12, "chimney_clearance_cm": 65, "chimney_status": "CLEAR", "payload_kg": 2.4, "gifts_count": 3, "eta_utc": "2026-12-24T23:18:00Z", "nice_score": 93.1, "naughty_flag": False, "behaviour_notes": "Practiced piano all December"},
    {"household_id": "HH-AM-02284", "recipient_name": "Maya Patel", "street_address": "118 Maple Ave, Boston", "sector_id": "NA-US-08", "sector_group": "NORTH_AMERICA", "route_id": "RT-US-08", "stop_seq": 5, "chimney_clearance_cm": 70, "chimney_status": "CLEAR", "payload_kg": 1.9, "gifts_count": 4, "eta_utc": "2026-12-25T04:12:00Z", "nice_score": 97.0, "naughty_flag": False, "behaviour_notes": "Donated winter coats at school"},
    {"household_id": "HH-AP-03910", "recipient_name": "Kenji Sato", "street_address": "7-2 Ginza, Tokyo", "sector_id": "AP-JP-02", "sector_group": "ASIA_EAST", "route_id": "RT-JP-02", "stop_seq": 8, "chimney_clearance_cm": 50, "chimney_status": "CLEAR", "payload_kg": 1.6, "gifts_count": 2, "eta_utc": "2026-12-24T14:22:00Z", "nice_score": 94.8, "naughty_flag": False, "behaviour_notes": "Kind to younger sister"},
]


def _record(persona: str, tag: str, sql_text: str, ms: float, rows: int, ok: bool = True) -> None:
    _PROVENANCE_LOG.insert(0, {
        "ts_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "persona": persona,
        "tag": tag,
        "sql": sql_text,
        "latency_ms": ms,
        "rows": rows,
        "ok": ok,
        "mode": "rehearsal",
    })
    del _PROVENANCE_LOG[40:]


def build_rehearsal_overview(persona: str, personas: Dict[str, Any]) -> Dict[str, Any]:
    if persona not in personas:
        persona = "santa"
    is_nav = persona == "nav_elf"
    regs = [r for r in REGIONS if (r["region_code"] == "NORTH_ATLANTIC" if is_nav else True)]
    blizz = _BLIZZARD_ACTIVE
    beacons = [
        {"name": "North Pole Hub", "value": [15.0, 82.0, 5], "severity": 1, "kind": "hub"},
        {"name": "Reykjavik Relay", "value": [-21.9, 64.1, 4], "severity": 4 if blizz else 2, "kind": "sector"},
        {"name": "Edinburgh Sector", "value": [-3.2, 55.9, 5], "severity": 5 if blizz else 2, "kind": "sector"},
        {"name": "Frankfurt Hub", "value": [8.7, 50.1, 3], "severity": 2, "kind": "sector"},
        {"name": "Boston Corridor", "value": [-71.0, 42.3, 3], "severity": 1, "kind": "sector"},
        {"name": "Tokyo Approach", "value": [139.7, 35.7, 3], "severity": 1, "kind": "sector"},
    ]
    if is_nav:
        beacons = beacons[:3]

    arcs = [
        {"from": [15.0, 82.0], "to": [-21.9, 64.1], "kind": "reroute" if blizz else "nominal", "label": "ALT-B Bypass: North Pole -> Iceland" if blizz else "North Atlantic Primary"},
        {"from": [-21.9, 64.1], "to": [-3.2, 55.9], "kind": "reroute" if blizz else "nominal", "label": "ALT-B Bypass: Iceland -> Scotland" if blizz else "Scotland Approach"},
    ]
    if not is_nav:
        arcs.append({"from": [-3.2, 55.9], "to": [8.7, 50.1], "kind": "reroute" if blizz else "nominal", "label": "Scotland -> Frankfurt"})
        arcs.append({"from": [15.0, 82.0], "to": [-71.0, 42.3], "kind": "nominal", "label": "North America Corridor"})

    wx_latest = [
        {"sector_id": "NA-SCT-01", "alert_type": "BLIZZARD_GALE" if blizz else "CROSSWIND", "severity": 5 if blizz else 2, "wind_kts": 58.4 if blizz else 24.0, "reroute_required": blizz, "event_ts": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
        {"sector_id": "NA-ISL-02", "alert_type": "ICING_WATCH" if blizz else "LIGHT_SNOW", "severity": 4 if blizz else 1, "wind_kts": 44.2 if blizz else 18.5, "reroute_required": blizz, "event_ts": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")},
    ]

    _record(persona, "overview_summary", "SELECT * FROM lightning.metastore.northpole_gov.north_pole_command_summary", 42.0, len(regs))

    return {
        "ok": True,
        "mode": "rehearsal",
        "mode_label": "REHEARSAL PREVIEW",
        "persona": personas[persona],
        "ts_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "kpis": {
            "global_recipients": 2154000000,
            "visible_recipients": sum(r["recipients_total"] for r in regs),
            "visible_sectors": sum(r["sectors"] for r in regs),
            "drilldown_households": 25000 if is_nav else 250000,
            "manifest_groups_count": 1 if is_nav else 12,
            "active_alerts": 7 if blizz else 2,
            "blizzard_alerts": 3 if blizz else 0,
            "reroute_alerts": 2 if blizz else 0,
            "telemetry_events": 14820,
            "avg_airspeed_kts": 214.6 if blizz else 238.2,
            "avg_fatigue_pct": 21.4 if blizz else 14.2,
            "avg_wind_kts": 58.4 if blizz else 21.8,
            "build_coverage_pct": 99.4,
            "nice_households_pct": 92.3,
            "elves_on_shift": sum(r["elves_on_shift"] for r in regs),
            "blizzard_active": blizz,
        },
        "globe": {
            "beacons": beacons,
            "arcs": arcs,
            "restricted_to": "NORTH_ATLANTIC" if is_nav else "GLOBAL",
            "blizzard_active": blizz,
        },
        "regions": regs,
        "manifest_groups": [{"sector_group": r["region_code"], "households": 25000 if r["region_code"] == "NORTH_ATLANTIC" else 20454} for r in regs],
        "readiness_top": [
            {"sector_id": "NA-SCT-01", "sector_name": "Edinburgh & Scottish Highlands", "sector_group": "NORTH_ATLANTIC", "region_code": "NORTH_ATLANTIC", "sleigh_id": "SANTA-01", "recipient_count": 14200000, "active_alerts": 3 if blizz else 1, "max_alert_severity": 5 if blizz else 2, "reroute_required": blizz, "latest_airspeed_kts": 212.5},
            {"sector_id": "NA-ISL-02", "sector_name": "Reykjavik & Greenland Rim", "sector_group": "NORTH_ATLANTIC", "region_code": "NORTH_ATLANTIC", "sleigh_id": "SANTA-01", "recipient_count": 8400000, "active_alerts": 2 if blizz else 0, "max_alert_severity": 4 if blizz else 1, "reroute_required": blizz, "latest_airspeed_kts": 218.0},
            {"sector_id": "EU-DE-04", "sector_name": "Frankfurt Central Corridor", "sector_group": "EUROPE_WEST", "region_code": "EUROPE_WEST", "sleigh_id": "SANTA-02", "recipient_count": 38900000, "active_alerts": 1, "max_alert_severity": 2, "reroute_required": False, "latest_airspeed_kts": 241.0},
        ],
        "kafka": {
            "weather_stats": {"total_alerts": 7 if blizz else 2, "blizzard_alerts": 3 if blizz else 0, "reroute_alerts": 2 if blizz else 0, "avg_wind_kts": 58.4 if blizz else 21.8},
            "weather_latest": wx_latest,
            "telemetry_stats": {"total_events": 14820, "avg_airspeed_kts": 214.6 if blizz else 238.2, "avg_fatigue_pct": 21.4 if blizz else 14.2},
            "telemetry_by_sleigh": [
                {"sleigh_id": "SANTA-01", "airspeed_kts": 212.5 if blizz else 240.1, "altitude_ft": 31000, "fatigue_pct": 22.0 if blizz else 13.5},
                {"sleigh_id": "SANTA-02", "airspeed_kts": 236.4, "altitude_ft": 29500, "fatigue_pct": 14.8},
            ],
        },
        "workshop": {"ok": True, "latency_ms": 38.4, "rows": WORKSHOP_ROWS, "error": None},
        "latencies_ms": {"summary": 42.0, "manifest": 35.1, "readiness": 46.8, "kafka": 29.4, "workshop": 38.4},
    }


def build_rehearsal_governance(persona: str, personas: Dict[str, Any]) -> Dict[str, Any]:
    if persona not in personas:
        persona = "santa"
    all_cols = [
        "household_id", "recipient_name", "street_address", "sector_id", "sector_group",
        "route_id", "stop_seq", "chimney_clearance_cm", "chimney_status", "payload_kg",
        "gifts_count", "eta_utc", "nice_score", "naughty_flag", "behaviour_notes",
    ]
    rows_src = SAMPLE_MANIFEST if persona != "nav_elf" else [r for r in SAMPLE_MANIFEST if r["sector_group"] == "NORTH_ATLANTIC"]
    rows_out: List[Dict[str, Any]] = []
    hidden_cols: List[str] = []

    if persona == "nav_elf":
        hidden_cols = ["naughty_flag", "behaviour_notes", "gifts_count"]
    present_cols = [c for c in all_cols if c not in hidden_cols]

    for r in rows_src:
        item = {c: r[c] for c in present_cols}
        if persona == "mrs_claus":
            item["nice_score"] = None
            item["behaviour_notes"] = "████████ [MASKED]"
        elif persona == "nav_elf":
            item["recipient_name"] = r["recipient_name"][0] + "*** ******"
            item["street_address"] = "*** [MASKED ADDRESS]"
            item["nice_score"] = None
        rows_out.append(item)

    policy_summary = {
        "santa": {"row_filter": "None (all 12 sector groups)", "mask": "None (clear)", "deny": "None (clear)", "hide": "None (15/15 columns)", "raw_parquet": "ALLOWED"},
        "mrs_claus": {"row_filter": "None (all 12 sector groups)", "mask": "behaviour_notes (regex masked)", "deny": "nice_score -> NULL", "hide": "None (15/15 columns)", "raw_parquet": "REFUSED (Deny by Default)"},
        "nav_elf": {"row_filter": "sector_group = 'NORTH_ATLANTIC'", "mask": "recipient_name, street_address (regex masked)", "deny": "nice_score -> NULL", "hide": "naughty_flag, behaviour_notes, gifts_count (12/15 cols)", "raw_parquet": "REFUSED (Deny by Default)"},
    }[persona]

    groups = [{"sector_group": "NORTH_ATLANTIC", "households": 25000}] if persona == "nav_elf" else [
        {"sector_group": r["region_code"], "households": 25000 if r["region_code"] == "NORTH_ATLANTIC" else 20454}
        for r in REGIONS
    ]

    _record(persona, "gov_manifest_sample", "SELECT * FROM lightning.metastore.northpole_gov.recipient_delivery_manifest LIMIT 18", 31.2, len(rows_out))

    return {
        "ok": True,
        "mode": "rehearsal",
        "mode_label": "REHEARSAL PREVIEW",
        "persona": personas[persona],
        "policy": policy_summary,
        "total_rows": sum(g["households"] for g in groups),
        "group_count": len(groups),
        "groups": groups,
        "col_count": len(present_cols),
        "total_schema_cols": len(all_cols),
        "headers": present_cols,
        "hidden_cols": hidden_cols,
        "rows": [[item[c] for c in present_cols] for item in rows_out],
        "records": rows_out,
        "latency_ms": 31.2,
    }


def build_rehearsal_test_raw(persona: str, personas: Dict[str, Any]) -> Dict[str, Any]:
    allowed = persona == "santa"
    _record(persona, "test_raw_parquet", "SELECT COUNT(*) FROM np_s3_parquet.naughty_nice_raw", 18.5, 1 if allowed else 0, ok=allowed)
    return {
        "ok": True,
        "mode": "rehearsal",
        "persona": personas.get(persona, personas["santa"]),
        "allowed": allowed,
        "status": "ALLOWED" if allowed else "REFUSED (Deny by Default)",
        "message": (
            "Santa Claus holds full clearance on raw S3/RustFS Parquet tables."
            if allowed
            else f"Access denied by default: {persona} has zero direct privilege on raw S3/RustFS Parquet tables and must query through the governed Unified Semantic Layer."
        ),
        "latency_ms": 18.5,
    }


def fire_rehearsal_blizzard() -> Dict[str, Any]:
    global _BLIZZARD_ACTIVE
    _BLIZZARD_ACTIVE = not _BLIZZARD_ACTIVE
    state = "ACTIVE (Severity 5 · ALT-B Bypass Engaged)" if _BLIZZARD_ACTIVE else "CLEARED (Nominal North Atlantic Corridor)"
    return {
        "ok": True,
        "mode": "rehearsal",
        "blizzard_active": _BLIZZARD_ACTIVE,
        "message": f"Rehearsal preview storm state toggled: {state}. Start live Zetaris + Kafka stack to publish real events to north_atlantic_wx_stream.",
        "ts_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def build_rehearsal_audit() -> Dict[str, Any]:
    now = dt.datetime.now(dt.timezone.utc)
    recs = [
        {"ts_utc": (now - dt.timedelta(seconds=15)).strftime("%Y-%m-%dT%H:%M:%SZ"), "persona": "NAV.ELF", "status": "DENIED", "query": "SELECT * FROM np_s3_parquet.naughty_nice_raw LIMIT 5", "detail": "Deny-by-default enforced on raw Parquet"},
        {"ts_utc": (now - dt.timedelta(seconds=42)).strftime("%Y-%m-%dT%H:%M:%SZ"), "persona": "NAV.ELF", "status": "OK", "query": "SELECT * FROM northpole_gov.recipient_delivery_manifest LIMIT 18", "detail": "Row filter NORTH_ATLANTIC · 3 cols hidden · 2 masked"},
        {"ts_utc": (now - dt.timedelta(minutes=2)).strftime("%Y-%m-%dT%H:%M:%SZ"), "persona": "MRS.CLAUS", "status": "OK", "query": "SELECT * FROM northpole_gov.sleigh_sector_readiness", "detail": "Query Director routed cross-source Kafka + S3 join"},
        {"ts_utc": (now - dt.timedelta(minutes=4)).strftime("%Y-%m-%dT%H:%M:%SZ"), "persona": "SANTA", "status": "OK", "query": "SELECT * FROM northpole_gov.north_pole_command_summary", "detail": "Full clearance · 12 regions queried in place"},
    ]
    return {
        "ok": True,
        "mode": "rehearsal",
        "total_count": len(recs),
        "counts": {"SANTA": {"ok": 12, "fail": 0}, "MRS.CLAUS": {"ok": 9, "fail": 1}, "NAV.ELF": {"ok": 7, "fail": 3}},
        "records": recs,
    }


def build_rehearsal_provenance() -> Dict[str, Any]:
    if not _PROVENANCE_LOG:
        _record("santa", "overview_summary", "SELECT * FROM lightning.metastore.northpole_gov.north_pole_command_summary", 42.0, 12)
    return {"ok": True, "mode": "rehearsal", "queries": list(_PROVENANCE_LOG)}


def build_rehearsal_elf_reply(elf_id: str, question_id: str | None, free_text: str, elf_catalog: Dict[str, Any]) -> Dict[str, Any]:
    elf = elf_catalog.get(elf_id) or next(iter(elf_catalog.values()))
    q = (free_text or question_id or "status").strip()
    answer = (
        f"[Rehearsal Preview] {elf.get('name', elf_id)} queried the Unified Semantic Layer in place "
        f"(routed by Query Director across PostgreSQL, MySQL, S3/RustFS Parquet, and Kafka). "
        f"All 12 global regions are at 99.4% build coverage; North Atlantic storm status is "
        f"{'SEVERITY 5 — ALT-B BYPASS ENGAGED' if _BLIZZARD_ACTIVE else 'NOMINAL'}. "
        f"Start the local Zetaris Docker stack to execute live SQL against your own containers."
    )
    return {
        "ok": True,
        "mode": "rehearsal",
        "elf": elf,
        "question_id": question_id,
        "question": q,
        "answer": answer,
        "latency_ms": 34.0,
        "rows": WORKSHOP_ROWS[:3],
        "persona_used": "REHEARSAL_PREVIEW",
        "highlights": {"rehearsal": True},
    }
