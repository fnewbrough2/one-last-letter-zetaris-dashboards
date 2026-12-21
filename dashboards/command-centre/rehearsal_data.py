"""Rehearsal preview dataset for North Pole Command Centre (:8510).

Used when DASHBOARD_MODE=rehearsal or when DASHBOARD_MODE=auto and local Zetaris
credentials/engine are not yet active. Every response carries mode="rehearsal" so the UI
transparently displays a REHEARSAL PREVIEW badge and upgrades to LIVE ZETARIS
automatically once Zetaris is running and configured.
"""

from __future__ import annotations

import datetime as dt
from typing import Any, Dict, List

_BLIZZARD_ACTIVE = False
_PROVENANCE_LOG: List[Dict[str, Any]] = []

# Realistic 12 global regions with population-weighted delivery volumes, varied readiness,
# and distinct Christmas Eve time-zone progress (APAC ahead of schedule, North Atlantic under storm watch).
REGIONS: List[Dict[str, Any]] = [
    {"region_code": "ASIA-E",  "name": "East Asia",                "group": "EAST_ASIA",                "lat":  34.0, "lon": 116.0, "sectors": 20, "recipients_total": 448000000, "wishes_received": 443900000, "wishes_matched_pct": 99.1, "mail_backlog": 8400,  "units_on_hand": 441200000, "units_queued": 6800000,  "units_blocked": 0,      "build_coverage_pct": 98.5, "elves_on_shift": 2340, "nice_households_pct": 92.4, "status": "AHEAD"},
    {"region_code": "ASIA-S",  "name": "South Asia",               "group": "SOUTH_ASIA",               "lat":  22.0, "lon":  79.0, "sectors": 18, "recipients_total": 392000000, "wishes_received": 385400000, "wishes_matched_pct": 98.3, "mail_backlog": 24100, "units_on_hand": 369800000, "units_queued": 22200000, "units_blocked": 140000, "build_coverage_pct": 94.3, "elves_on_shift": 2080, "nice_households_pct": 91.6, "status": "ON_TRACK"},
    {"region_code": "NA-E",    "name": "North Atlantic & N. Eur",  "group": "NORTH_ATLANTIC",           "lat":  57.5, "lon":  -2.0, "sectors": 12, "recipients_total": 118000000, "wishes_received": 116900000, "wishes_matched_pct": 99.1, "mail_backlog": 9600,  "units_on_hand": 109400000, "units_queued": 8600000,  "units_blocked": 420000, "build_coverage_pct": 92.7, "elves_on_shift": 1120, "nice_households_pct": 94.8, "status": "STORM_WATCH"},
    {"region_code": "NA-W",    "name": "North America West",       "group": "NORTH_AMERICA_WEST",       "lat":  43.0, "lon": -108.0,"sectors": 14, "recipients_total": 186000000, "wishes_received": 181200000, "wishes_matched_pct": 97.4, "mail_backlog": 18900, "units_on_hand": 168400000, "units_queued": 17600000, "units_blocked": 210000, "build_coverage_pct": 90.5, "elves_on_shift": 1490, "nice_households_pct": 91.2, "status": "RAMPING"},
    {"region_code": "NA-C",    "name": "North America Central",    "group": "NORTH_AMERICA_CENTRAL",    "lat":  41.5, "lon":  -84.0,"sectors": 16, "recipients_total": 214000000, "wishes_received": 209600000, "wishes_matched_pct": 97.9, "mail_backlog": 16200, "units_on_hand": 197800000, "units_queued": 16200000, "units_blocked": 95000,  "build_coverage_pct": 92.4, "elves_on_shift": 1680, "nice_households_pct": 92.1, "status": "RAMPING"},
    {"region_code": "EU-C",    "name": "Central Europe",           "group": "CENTRAL_EUROPE",           "lat":  48.0, "lon":  11.0, "sectors": 15, "recipients_total": 174000000, "wishes_received": 172800000, "wishes_matched_pct": 99.3, "mail_backlog": 6400,  "units_on_hand": 169200000, "units_queued": 4800000,  "units_blocked": 0,      "build_coverage_pct": 97.2, "elves_on_shift": 1380, "nice_households_pct": 93.7, "status": "READY"},
    {"region_code": "EU-E",    "name": "Eastern Europe",           "group": "EASTERN_EUROPE",           "lat":  52.0, "lon":  28.0, "sectors": 11, "recipients_total": 122000000, "wishes_received": 120400000, "wishes_matched_pct": 98.7, "mail_backlog": 7100,  "units_on_hand": 116800000, "units_queued": 5200000,  "units_blocked": 35000,  "build_coverage_pct": 95.7, "elves_on_shift": 960,  "nice_households_pct": 93.1, "status": "READY"},
    {"region_code": "LATAM-N", "name": "Caribbean & Andes",        "group": "CARIBBEAN_ANDES",          "lat":  10.0, "lon":  -74.0,"sectors": 12, "recipients_total": 138000000, "wishes_received": 133200000, "wishes_matched_pct": 96.5, "mail_backlog": 15400, "units_on_hand": 121500000, "units_queued": 16500000, "units_blocked": 180000, "build_coverage_pct": 88.0, "elves_on_shift": 1020, "nice_households_pct": 92.8, "status": "RAMPING"},
    {"region_code": "LATAM-S", "name": "Southern Cone",            "group": "SOUTHERN_CONE",            "lat": -26.0, "lon":  -58.0,"sectors": 10, "recipients_total": 96000000,  "wishes_received": 94100000,  "wishes_matched_pct": 98.0, "mail_backlog": 6900,  "units_on_hand": 89600000,  "units_queued": 6400000,  "units_blocked": 40000,  "build_coverage_pct": 93.3, "elves_on_shift": 740,  "nice_households_pct": 93.5, "status": "ON_TRACK"},
    {"region_code": "MENA",    "name": "Middle East & N. Africa",  "group": "MIDDLE_EAST_NORTH_AFRICA", "lat":  27.0, "lon":  30.0, "sectors": 9,  "recipients_total": 104000000, "wishes_received": 101800000, "wishes_matched_pct": 97.9, "mail_backlog": 7800,  "units_on_hand": 97200000,  "units_queued": 6800000,  "units_blocked": 55000,  "build_coverage_pct": 93.5, "elves_on_shift": 780,  "nice_households_pct": 91.9, "status": "ON_TRACK"},
    {"region_code": "AFR-S",   "name": "Sub-Saharan Africa",       "group": "SUB_SAHARAN_AFRICA",       "lat":  -4.0, "lon":  22.0, "sectors": 11, "recipients_total": 116000000, "wishes_received": 112600000, "wishes_matched_pct": 97.1, "mail_backlog": 11200, "units_on_hand": 104900000, "units_queued": 11100000, "units_blocked": 90000,  "build_coverage_pct": 90.4, "elves_on_shift": 860,  "nice_households_pct": 92.6, "status": "ON_TRACK"},
    {"region_code": "APAC",    "name": "Oceania & Pacific",        "group": "OCEANIA_PACIFIC",          "lat": -22.0, "lon": 142.0, "sectors": 6,  "recipients_total": 34000000,  "wishes_received": 33920000,  "wishes_matched_pct": 99.8, "mail_backlog": 920,   "units_on_hand": 34800000,  "units_queued": 420000,   "units_blocked": 0,      "build_coverage_pct": 99.8, "elves_on_shift": 380,  "nice_households_pct": 95.6, "status": "AHEAD"},
]

# Realistic, genuinely varied toy categories (distinct demand, inventory, build queues, and coverage ratios)
WORKSHOP_ROWS: List[Dict[str, Any]] = [
    {"category": "Plush & Teddy Bears",          "toy_category": "Plush & Teddy Bears",          "wish_qty": 214600, "wish_demand": 214600, "units_on_hand": 238900, "units_queued": 6200,  "coverage_pct": 111.3, "readiness_pct": 111.3, "status": "SURPLUS"},
    {"category": "Storybooks & Art Sets",        "toy_category": "Storybooks & Art Sets",        "wish_qty": 176900, "wish_demand": 176900, "units_on_hand": 198300, "units_queued": 3900,  "coverage_pct": 112.1, "readiness_pct": 112.1, "status": "READY"},
    {"category": "Building Blocks & Models",     "toy_category": "Building Blocks & Models",     "wish_qty": 168700, "wish_demand": 168700, "units_on_hand": 142100, "units_queued": 21500, "coverage_pct": 84.2,  "readiness_pct": 84.2,  "status": "EXPEDITE"},
    {"category": "Robotics & STEM Kits",         "toy_category": "Robotics & STEM Kits",         "wish_qty": 148400, "wish_demand": 148400, "units_on_hand": 112800, "units_queued": 28400, "coverage_pct": 76.0,  "readiness_pct": 76.0,  "status": "EXPEDITE"},
    {"category": "Board Games & Puzzles",        "toy_category": "Board Games & Puzzles",        "wish_qty": 132500, "wish_demand": 132500, "units_on_hand": 129400, "units_queued": 5400,  "coverage_pct": 97.7,  "readiness_pct": 97.7,  "status": "ON TRACK"},
    {"category": "Bicycles & Snow Sleds",        "toy_category": "Bicycles & Snow Sleds",        "wish_qty": 96200,  "wish_demand": 96200,  "units_on_hand": 81500,  "units_queued": 11800, "coverage_pct": 84.7,  "readiness_pct": 84.7,  "status": "WATCH"},
    {"category": "Wooden Trains & Heritage Toys","toy_category": "Wooden Trains & Heritage Toys","wish_qty": 64800,  "wish_demand": 64800,  "units_on_hand": 74200,  "units_queued": 2100,  "coverage_pct": 114.5, "readiness_pct": 114.5, "status": "READY"},
    {"category": "Musical Instruments",          "toy_category": "Musical Instruments",          "wish_qty": 41300,  "wish_demand": 41300,  "units_on_hand": 35900,  "units_queued": 4800,  "coverage_pct": 86.9,  "readiness_pct": 86.9,  "status": "WATCH"},
]

SAMPLE_MANIFEST: List[Dict[str, Any]] = [
    {"household_id": "HH-NA-00412", "recipient_name": "Clara Henderson", "street_address": "14 Royal Mile, Edinburgh", "sector_id": "NA-SCT-01", "sector_group": "NORTH_ATLANTIC", "route_id": "RT-ALT-B", "stop_seq": 1, "chimney_clearance_cm": 62, "chimney_status": "CLEAR", "payload_kg": 1.8, "gifts_count": 3, "eta_utc": "2026-12-24T23:54:00Z", "nice_score": 98.4, "naughty_flag": False, "behaviour_notes": "Wrote one last letter for her little brother"},
    {"household_id": "HH-NA-00413", "recipient_name": "Ewan MacLeod", "street_address": "28 Calton Hill, Edinburgh", "sector_id": "NA-SCT-01", "sector_group": "NORTH_ATLANTIC", "route_id": "RT-ALT-B", "stop_seq": 2, "chimney_clearance_cm": 58, "chimney_status": "CLEAR", "payload_kg": 2.1, "gifts_count": 2, "eta_utc": "2026-12-24T23:55:00Z", "nice_score": 95.7, "naughty_flag": False, "behaviour_notes": "Helped shovel snow for neighbours"},
    {"household_id": "HH-NA-00414", "recipient_name": "Freya Lindholm", "street_address": "9 Laugavegur, Reykjavik", "sector_id": "NA-ISL-02", "sector_group": "NORTH_ATLANTIC", "route_id": "RT-ALT-B", "stop_seq": 3, "chimney_clearance_cm": 54, "chimney_status": "NARROW", "payload_kg": 1.5, "gifts_count": 2, "eta_utc": "2026-12-24T23:41:00Z", "nice_score": 96.2, "naughty_flag": False, "behaviour_notes": "Shared hot cocoa with classmates"},
    {"household_id": "HH-EU-01102", "recipient_name": "Lukas Weber", "street_address": "42 Zeil, Frankfurt", "sector_id": "EU-DE-04", "sector_group": "CENTRAL_EUROPE", "route_id": "RT-EU-04", "stop_seq": 12, "chimney_clearance_cm": 65, "chimney_status": "CLEAR", "payload_kg": 2.4, "gifts_count": 3, "eta_utc": "2026-12-24T23:18:00Z", "nice_score": 93.1, "naughty_flag": False, "behaviour_notes": "Practiced piano all December"},
    {"household_id": "HH-AM-02284", "recipient_name": "Maya Patel", "street_address": "118 Maple Ave, Boston", "sector_id": "NA-US-08", "sector_group": "NORTH_AMERICA_CENTRAL", "route_id": "RT-US-08", "stop_seq": 5, "chimney_clearance_cm": 70, "chimney_status": "CLEAR", "payload_kg": 1.9, "gifts_count": 4, "eta_utc": "2026-12-25T04:12:00Z", "nice_score": 97.0, "naughty_flag": False, "behaviour_notes": "Donated winter coats at school"},
    {"household_id": "HH-AP-03910", "recipient_name": "Kenji Sato", "street_address": "7-2 Ginza, Tokyo", "sector_id": "AP-JP-02", "sector_group": "EAST_ASIA", "route_id": "RT-JP-02", "stop_seq": 8, "chimney_clearance_cm": 50, "chimney_status": "CLEAR", "payload_kg": 1.6, "gifts_count": 2, "eta_utc": "2026-12-24T14:22:00Z", "nice_score": 94.8, "naughty_flag": False, "behaviour_notes": "Kind to younger sister"},
]


def _record(persona: str, tag: str, sql_text: str, ms: float, rows: int, ok: bool = True) -> None:
    _PROVENANCE_LOG.insert(0, {
        "ts_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "persona": persona,
        "tag": tag,
        "sql": sql_text,
        "latency_ms": round(ms, 1),
        "rows": rows,
        "ok": ok,
        "mode": "rehearsal",
    })
    if len(_PROVENANCE_LOG) > 40:
        del _PROVENANCE_LOG[40:]


def build_rehearsal_overview(persona: str, personas: Dict[str, Any]) -> Dict[str, Any]:
    if persona not in personas:
        persona = "santa"
    is_nav = persona == "nav_elf"
    regs = [r for r in REGIONS if (r["group"] == "NORTH_ATLANTIC" if is_nav else True)]
    blizz = _BLIZZARD_ACTIVE

    beacons: List[Dict[str, Any]] = []
    for r in regs:
        is_storm = r["group"] == "NORTH_ATLANTIC" and blizz
        beacons.append({
            "id": r["region_code"],
            "name": r["name"],
            "lat": r["lat"],
            "lon": r["lon"],
            "recipients": r["recipients_total"],
            "build_pct": r["build_coverage_pct"],
            "nice_pct": r["nice_households_pct"],
            "status": "BLIZZARD" if is_storm else r["status"],
            "kind": "sector" if is_nav else "region",
            "alerts": 5 if is_storm else (2 if r["group"] == "NORTH_ATLANTIC" else 0),
            "severity": 5 if is_storm else (2 if r["group"] == "NORTH_ATLANTIC" else 1),
            "airspeed_kts": 212 if is_storm else 238,
        })

    if is_nav:
        beacons = [
            {"id": "NA-SCT-01", "name": "Edinburgh & Scottish Highlands", "lat": 55.95, "lon": -3.19, "recipients": 14200000, "status": "BLIZZARD" if blizz else "WATCH", "kind": "sector", "alerts": 4 if blizz else 1, "severity": 5 if blizz else 2, "airspeed_kts": 208 if blizz else 236},
            {"id": "NA-ISL-02", "name": "Reykjavik & Greenland Rim", "lat": 64.15, "lon": -21.94, "recipients": 8400000, "status": "BLIZZARD" if blizz else "WATCH", "kind": "sector", "alerts": 3 if blizz else 1, "severity": 4 if blizz else 2, "airspeed_kts": 215 if blizz else 239},
            {"id": "NA-NOR-03", "name": "Bergen & North Sea Approach", "lat": 60.39, "lon": 5.32, "recipients": 9800000, "status": "CLEAR", "kind": "sector", "alerts": 1 if blizz else 0, "severity": 2 if blizz else 1, "airspeed_kts": 232},
        ]

    arcs = [
        {"from": [15.0, 82.0], "to": [-21.94, 64.15], "kind": "reroute" if blizz else "primary", "label": "ALT-B Bypass: North Pole -> Iceland" if blizz else "North Atlantic Primary"},
        {"from": [-21.94, 64.15], "to": [-3.19, 55.95], "kind": "reroute" if blizz else "primary", "label": "ALT-B Bypass: Iceland -> Edinburgh" if blizz else "Scotland Approach"},
    ]
    if not is_nav:
        arcs.extend([
            {"from": [15.0, 82.0], "to": [142.0, -22.0], "kind": "primary", "label": "North Pole -> Oceania"},
            {"from": [142.0, -22.0], "to": [116.0, 34.0], "kind": "primary", "label": "Oceania -> East Asia"},
            {"from": [116.0, 34.0], "to": [79.0, 22.0], "kind": "primary", "label": "East Asia -> South Asia"},
            {"from": [79.0, 22.0], "to": [11.0, 48.0], "kind": "primary", "label": "South Asia -> Central Europe"},
            {"from": [-3.19, 55.95], "to": [-84.0, 41.5], "kind": "primary", "label": "North Atlantic -> North America"},
            {"from": [-84.0, 41.5], "to": [-74.0, 10.0], "kind": "primary", "label": "North America -> Andes & Caribbean"},
        ])

    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    wx_latest = [
        {"sector_id": "NA-SCT-01", "sector_group": "NORTH_ATLANTIC", "alert_type": "BLIZZARD" if blizz else "CROSSWIND", "severity": 5 if blizz else 2, "wind_kts": 61.4 if blizz else 26.0, "reroute_required": blizz, "event_ts": now_iso},
        {"sector_id": "NA-ISL-02", "sector_group": "NORTH_ATLANTIC", "alert_type": "BLIZZARD" if blizz else "ICING_WATCH", "severity": 4 if blizz else 2, "wind_kts": 48.2 if blizz else 21.5, "reroute_required": blizz, "event_ts": now_iso},
        {"sector_id": "EU-DE-04", "sector_group": "CENTRAL_EUROPE", "alert_type": "SNOW_SQUALL", "severity": 2, "wind_kts": 19.4, "reroute_required": False, "event_ts": now_iso},
        {"sector_id": "NA-US-08", "sector_group": "NORTH_AMERICA_CENTRAL", "alert_type": "LAKE_EFFECT", "severity": 2, "wind_kts": 22.8, "reroute_required": False, "event_ts": now_iso},
    ]
    if is_nav:
        wx_latest = [w for w in wx_latest if w["sector_group"] == "NORTH_ATLANTIC"]

    _record(persona, "overview_summary", "SELECT * FROM lightning.metastore.northpole_gov.north_pole_command_summary", 42.0, len(regs))

    avg_cov = round(sum(r["build_coverage_pct"] for r in regs) / max(1, len(regs)), 1)
    avg_nice = round(sum(r["nice_households_pct"] for r in regs) / max(1, len(regs)), 1)

    return {
        "ok": True,
        "mode": "rehearsal",
        "mode_label": "REHEARSAL PREVIEW",
        "persona": personas[persona],
        "ts_utc": now_iso,
        "kpis": {
            "global_recipients": sum(r["recipients_total"] for r in REGIONS),
            "visible_recipients": sum(r["recipients_total"] for r in regs),
            "visible_sectors": sum(r["sectors"] for r in regs),
            "drilldown_households": 25000 if is_nav else 250000,
            "manifest_groups_count": 1 if is_nav else 12,
            "active_alerts": 7 if blizz else 3,
            "blizzard_alerts": 3 if blizz else 0,
            "reroute_alerts": 2 if blizz else 0,
            "telemetry_events": 14820,
            "avg_airspeed_kts": 214.6 if blizz else 238.2,
            "avg_fatigue_pct": 21.4 if blizz else 14.2,
            "avg_wind_kts": 58.4 if blizz else 22.4,
            "build_coverage_pct": avg_cov,
            "nice_households_pct": avg_nice,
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
        "manifest_groups": [{"sector_group": r["group"], "households": 25000 if r["group"] == "NORTH_ATLANTIC" else 20454} for r in regs],
        "readiness_top": [
            {"sector_id": "NA-SCT-01", "sector_name": "Edinburgh & Scottish Highlands", "sector_group": "NORTH_ATLANTIC", "region_code": "NA-E", "sleigh_id": "SANTA-01", "recipient_count": 14200000, "active_alerts": 4 if blizz else 1, "max_alert_severity": 5 if blizz else 2, "reroute_required": blizz, "latest_airspeed_kts": 208.5 if blizz else 236.2},
            {"sector_id": "NA-ISL-02", "sector_name": "Reykjavik & Greenland Rim", "sector_group": "NORTH_ATLANTIC", "region_code": "NA-E", "sleigh_id": "SANTA-01", "recipient_count": 8400000, "active_alerts": 3 if blizz else 1, "max_alert_severity": 4 if blizz else 2, "reroute_required": blizz, "latest_airspeed_kts": 215.0 if blizz else 239.0},
            {"sector_id": "EU-DE-04", "sector_name": "Frankfurt Central Corridor", "sector_group": "CENTRAL_EUROPE", "region_code": "EU-C", "sleigh_id": "SANTA-02", "recipient_count": 38900000, "active_alerts": 1, "max_alert_severity": 2, "reroute_required": False, "latest_airspeed_kts": 244.0},
        ],
        "kafka": {
            "weather_stats": {"total_alerts": 7 if blizz else 4, "blizzard_alerts": 3 if blizz else 0, "reroute_alerts": 2 if blizz else 0, "avg_wind_kts": 58.4 if blizz else 22.4},
            "weather_latest": wx_latest,
            "telemetry_stats": {"total_events": 14820, "avg_airspeed_kts": 214.6 if blizz else 238.2, "avg_fatigue_pct": 21.4 if blizz else 14.2},
            "telemetry_by_sleigh": [
                {"sleigh_id": "SANTA-01", "avg_airspeed": 212.5 if blizz else 242.1, "altitude_ft": 31000, "avg_fatigue": 24.8 if blizz else 13.5},
                {"sleigh_id": "SANTA-02", "avg_airspeed": 236.4, "altitude_ft": 29500, "avg_fatigue": 16.2},
                {"sleigh_id": "CARGO-03", "avg_airspeed": 198.2, "altitude_ft": 26800, "avg_fatigue": 19.4},
                {"sleigh_id": "EXPRESS-04", "avg_airspeed": 254.0, "altitude_ft": 33400, "avg_fatigue": 11.8},
            ],
        },
        "workshop": {
            "ok": not is_nav,
            "latency_ms": 38.4,
            "rows": [] if is_nav else WORKSHOP_ROWS,
            "error": "Zero Trust REFUSED for NP_SLEIGH_NAV_ELF" if is_nav else None,
        },
        "latencies_ms": {"summary": 42.0, "manifest": 35.1, "readiness": 46.8, "kafka": 29.4, "kafka_wx": 29.4, "workshop": 38.4},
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
        {"sector_group": r["group"], "households": 25000 if r["group"] == "NORTH_ATLANTIC" else 20454}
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
        f"Robotics & STEM Kits (76.0% coverage) and Building Blocks & Models (84.2%) are on express build; "
        f"Plush & Teddy Bears holds a 111.3% surplus. North Atlantic storm status is "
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
        "rows": WORKSHOP_ROWS[:4],
        "persona_used": "REHEARSAL_PREVIEW",
        "highlights": {"rehearsal": True},
    }
