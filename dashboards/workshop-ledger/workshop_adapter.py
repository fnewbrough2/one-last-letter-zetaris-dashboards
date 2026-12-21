#!/usr/bin/env python3
"""Scene 04 — The Peppermint Workshop Gauge (Theo Calloway) read-only adapter.

Cross-engine PostgreSQL 16 (NP_WORKSHOP_ERP) x MySQL 8.4 (NP_POST_OFFICES) data virtualization
via Query Director and the Unified Semantic Layer.

Key invariants (CONTRACT.md & work/10.md):
- Pre-aggregates PostgreSQL toy_inventory by sku_id and MySQL wish_list_intake by sku_id
  BEFORE joining, eliminating the many-to-many join fan-out bug.
- Missing stock is explicitly UNKNOWN (None), NEVER coerced to 0.
- Shortage strictly requires demand > stock; a demand surge alone is NOT a shortage.
- Honest live flag: live=True ONLY when backed by HTTP 200 Zetaris SQL responses;
  never silently falls back from live to rehearsal.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import re
from typing import Any, Dict, List, Mapping, Optional, Sequence

from zetaris_client import ZetarisReadOnlyClient

_SAFE_CAT_RE = re.compile(r"^[A-Za-z0-9 /&_-]{1,48}$")


def build_preaggregated_workshop_sql(category: Optional[str] = None) -> str:
    """Build fan-out-free cross-source SQL pre-aggregating both sides by sku_id before joining."""
    where_clause = ""
    if category and category.strip().lower() not in ("all", ""):
        clean = category.strip()
        if not _SAFE_CAT_RE.fullmatch(clean):
            raise ValueError(f"Unsafe category filter: {category!r}")
        escaped = clean.replace("'", "''")
        where_clause = f"WHERE COALESCE(inv.toy_category, 'Unknown Stock') = '{escaped}' "

    return (
        "SELECT "
        "COALESCE(inv.toy_category, 'Unknown Stock') AS category, "
        "COUNT(DISTINCT COALESCE(inv.sku_id, wish.sku_id)) AS sku_count, "
        "SUM(inv.units_on_hand) AS units_on_hand, "
        "SUM(inv.units_reserved) AS units_reserved, "
        "SUM(inv.units_target) AS units_target, "
        "COALESCE(SUM(wish.wish_qty), 0) AS wish_qty, "
        "COALESCE(SUM(wish.wish_rows), 0) AS wish_rows "
        "FROM ("
        "  SELECT sku_id, MAX(toy_category) AS toy_category, "
        "         SUM(units_on_hand) AS units_on_hand, "
        "         SUM(units_reserved) AS units_reserved, "
        "         SUM(units_target) AS units_target "
        "  FROM NP_WORKSHOP_ERP.toy_inventory "
        "  GROUP BY sku_id"
        ") inv "
        "FULL OUTER JOIN ("
        "  SELECT sku_id, SUM(quantity) AS wish_qty, COUNT(*) AS wish_rows "
        "  FROM NP_POST_OFFICES.wish_list_intake "
        "  GROUP BY sku_id"
        ") wish ON wish.sku_id = inv.sku_id "
        f"{where_clause}"
        "GROUP BY COALESCE(inv.toy_category, 'Unknown Stock') "
        "ORDER BY "
        "  CASE "
        "    WHEN LOWER(COALESCE(inv.toy_category, 'Unknown Stock')) IN ('plush', 'plush / bears') THEN 0 "
        "    WHEN LOWER(COALESCE(inv.toy_category, 'Unknown Stock')) = 'bikes' THEN 1 "
        "    WHEN LOWER(COALESCE(inv.toy_category, 'Unknown Stock')) = 'unknown stock' THEN 2 "
        "    ELSE 3 "
        "  END, "
        "  wish_qty DESC, "
        "  category ASC "
        "LIMIT 12"
    )


def build_build_queues_sql() -> str:
    return (
        "SELECT queue_status, COUNT(*) AS queue_count, "
        "SUM(units_queued) AS units_queued, SUM(units_completed) AS units_completed "
        "FROM NP_WORKSHOP_ERP.build_queues "
        "GROUP BY queue_status ORDER BY units_queued DESC LIMIT 10"
    )


def build_elf_shifts_sql() -> str:
    return (
        "SELECT shift_status, COUNT(*) AS shift_count, "
        "SUM(units_built) AS units_built, SUM(defect_units) AS defect_units "
        "FROM NP_WORKSHOP_ERP.elf_shifts "
        "GROUP BY shift_status ORDER BY shift_count DESC LIMIT 10"
    )


def build_mail_hubs_sql() -> str:
    return (
        "SELECT COUNT(*) AS hub_count, "
        "SUM(letters_received_today) AS letters_today, "
        "SUM(backlog_letters) AS backlog_letters, "
        "SUM(sorting_capacity_per_hr) AS sorting_cap_hr "
        "FROM NP_POST_OFFICES.regional_mail_hubs"
    )


def _to_int_or_none(val: Any) -> Optional[int]:
    if val is None or val == "":
        return None
    try:
        return int(round(float(val)))
    except (TypeError, ValueError):
        return None


def classify_workshop_item(
    stock: Optional[int],
    demand: Optional[int],
    *,
    demand_surge_pct: float = 0.0,
    category: str = "",
) -> Dict[str, Any]:
    """Deterministic Scene 04 Theo Calloway state classification (work/10.md).

    Rules:
    - Missing stock (None) -> UNKNOWN (never coerced to 0).
    - Missing demand (None) -> UNKNOWN.
    - demand > stock -> SHORTAGE.
    - stock >= demand -> SURPLUS (even when demand_surge_pct > 0).
    """
    label = category or "this line"
    if stock is None:
        return {
            "state": "UNKNOWN",
            "gap": None,
            "coverage_pct": None,
            "theo_line": (
                f"Hold the peppermint press — PostgreSQL returned no stock count for {label}. "
                "Missing inventory is UNKNOWN, never zero. I'm not panicking on a null!"
            ),
            "badge_tone": "amber",
        }
    if demand is None:
        return {
            "state": "UNKNOWN",
            "gap": None,
            "coverage_pct": None,
            "theo_line": (
                f"MySQL wish-list intake for {label} hasn't checked in yet. "
                "Status stays UNKNOWN until both engines report."
            ),
            "badge_tone": "amber",
        }

    if demand > stock:
        shortfall = demand - stock
        cov = round(100.0 * stock / demand, 1) if demand > 0 else 0.0
        return {
            "state": "SHORTAGE",
            "gap": -shortfall,
            "shortfall_units": shortfall,
            "surplus_units": 0,
            "coverage_pct": cov,
            "theo_line": (
                f"Real shortage on {label}: demand tops stock by {shortfall:,} units "
                f"({cov:.1f}% covered). Diverting spare elf shifts to the express build queue now!"
            ),
            "badge_tone": "scarlet",
        }

    surplus = stock - demand
    cov = round(100.0 * stock / demand, 1) if demand > 0 else 100.0
    if demand_surge_pct >= 10.0:
        theo_line = (
            f"Sure, {label} wishes surged +{demand_surge_pct:.0f}% in MySQL — "
            f"but PostgreSQL still holds a {surplus:,}-unit surplus ({cov:.1f}% covered). "
            "A demand spike isn't a shortage, folks!"
        )
    else:
        theo_line = (
            f"{label} is sitting pretty with a {surplus:,}-unit surplus ({cov:.1f}% covered). "
            "Zero ETL, both engines reconciled, and my cocoa's still warm."
        )
    return {
        "state": "SURPLUS",
        "gap": surplus,
        "shortfall_units": 0,
        "surplus_units": surplus,
        "coverage_pct": cov,
        "theo_line": theo_line,
        "badge_tone": "mint",
    }


def _category_sort_rank(category: str) -> int:
    c = (category or "").strip().lower()
    if c in ("plush", "plush / bears") or c.startswith("plush"):
        return 0
    if c == "bikes":
        return 1
    if c == "unknown stock":
        return 9
    return 3


def sort_workshop_items(items: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Deterministic ordering: Plush (#1), Bikes (#2), Unknown Stock (#3), then by demand DESC."""
    return sorted(
        list(items),
        key=lambda it: (
            _category_sort_rank(str(it.get("category") or "")),
            -(int(it["demand"]) if it.get("demand") is not None else -1),
            str(it.get("category") or "").lower(),
        ),
    )


def _rehearsal_items() -> List[Dict[str, Any]]:
    raw = [
        {
            "id": "plush-bears",
            "category": "Plush & Teddy Bears",
            "sku_count": 24,
            "stock": 238900,
            "demand": 214600,
            "units_reserved": 18400,
            "units_target": 230000,
            "demand_surge_pct": 18.0,
            "active_queues": 4,
            "blocked_queues": 0,
        },
        {
            "id": "storybooks-art",
            "category": "Storybooks & Art Sets",
            "sku_count": 19,
            "stock": 198300,
            "demand": 176900,
            "units_reserved": 12200,
            "units_target": 190000,
            "demand_surge_pct": 9.0,
            "active_queues": 3,
            "blocked_queues": 0,
        },
        {
            "id": "building-blocks",
            "category": "Building Blocks & Models",
            "sku_count": 17,
            "stock": 142100,
            "demand": 168700,
            "units_reserved": 11400,
            "units_target": 172000,
            "demand_surge_pct": 27.0,
            "active_queues": 7,
            "blocked_queues": 1,
        },
        {
            "id": "robotics-stem",
            "category": "Robotics & STEM Kits",
            "sku_count": 16,
            "stock": 112800,
            "demand": 148400,
            "units_reserved": 9800,
            "units_target": 152000,
            "demand_surge_pct": 34.0,
            "active_queues": 8,
            "blocked_queues": 2,
        },
        {
            "id": "board-games",
            "category": "Board Games & Puzzles",
            "sku_count": 15,
            "stock": 129400,
            "demand": 132500,
            "units_reserved": 8600,
            "units_target": 135000,
            "demand_surge_pct": 11.0,
            "active_queues": 4,
            "blocked_queues": 0,
        },
        {
            "id": "bicycles-sleds",
            "category": "Bicycles & Snow Sleds",
            "sku_count": 11,
            "stock": 81500,
            "demand": 96200,
            "units_reserved": 6400,
            "units_target": 98000,
            "demand_surge_pct": 22.0,
            "active_queues": 5,
            "blocked_queues": 1,
        },
        {
            "id": "wooden-trains",
            "category": "Wooden Trains & Heritage Toys",
            "sku_count": 9,
            "stock": 74200,
            "demand": 64800,
            "units_reserved": 4100,
            "units_target": 70000,
            "demand_surge_pct": 6.0,
            "active_queues": 2,
            "blocked_queues": 0,
        },
        {
            "id": "musical-instruments",
            "category": "Musical Instruments",
            "sku_count": 7,
            "stock": 35900,
            "demand": 41300,
            "units_reserved": 2900,
            "units_target": 44000,
            "demand_surge_pct": 15.0,
            "active_queues": 3,
            "blocked_queues": 0,
        },
        {
            "id": "unknown-stock",
            "category": "Unknown Stock",
            "sku_count": 3,
            "stock": None,
            "demand": 28400,
            "units_reserved": None,
            "units_target": None,
            "demand_surge_pct": 0.0,
            "active_queues": 1,
            "blocked_queues": 0,
        },
    ]
    out: List[Dict[str, Any]] = []
    for item in raw:
        cls = classify_workshop_item(
            item["stock"],
            item["demand"],
            demand_surge_pct=item["demand_surge_pct"],
            category=item["category"],
        )
        out.append({**item, **cls})
    return sort_workshop_items(out)


def _aggregate_overall(items: Sequence[Mapping[str, Any]], selected_category: str) -> Dict[str, Any]:
    """Compute Theo's overall/selected state cleanly without coercing None to 0."""
    if selected_category and selected_category.lower() != "all":
        match = next(
            (i for i in items if str(i.get("category", "")).lower() == selected_category.lower()
             or str(i.get("id", "")).lower() == selected_category.lower()),
            None,
        )
        if match:
            return {
                "selected_category": match["category"],
                "state": match["state"],
                "badge_tone": match["badge_tone"],
                "theo_line": match["theo_line"],
                "stock_total": match["stock"],
                "demand_total": match["demand"],
                "gap": match["gap"],
                "coverage_pct": match["coverage_pct"],
            }

    # For "All", summarize known categories and surface shortages or unknown lines clearly
    known = [i for i in items if i.get("stock") is not None and i.get("demand") is not None]
    unknowns = [i for i in items if i.get("state") == "UNKNOWN"]
    shortages = [i for i in known if i.get("state") == "SHORTAGE"]
    stock_sum = sum(int(i["stock"]) for i in known)
    demand_sum = sum(int(i["demand"]) for i in known)
    if shortages:
        top = max(shortages, key=lambda x: abs(x.get("gap") or 0))
        return {
            "selected_category": "All Categories",
            "state": "SHORTAGE",
            "badge_tone": "scarlet",
            "theo_line": (
                f"{len(shortages)} line(s) in active shortage (led by {top['category']}, "
                f"short {abs(int(top['gap'])):,} units). Express build queues engaged!"
            ),
            "stock_total": stock_sum,
            "demand_total": demand_sum,
            "gap": stock_sum - demand_sum,
            "coverage_pct": round(100.0 * stock_sum / demand_sum, 1) if demand_sum > 0 else 100.0,
            "unknown_categories": len(unknowns),
        }
    if unknowns and not known:
        return {
            "selected_category": "All Categories",
            "state": "UNKNOWN",
            "badge_tone": "amber",
            "theo_line": "Inventory feed unavailable across all categories — holding at UNKNOWN.",
            "stock_total": None,
            "demand_total": None,
            "gap": None,
            "coverage_pct": None,
            "unknown_categories": len(unknowns),
        }
    cls = classify_workshop_item(stock_sum, demand_sum, category="All Categories")
    return {
        "selected_category": "All Categories",
        "state": cls["state"],
        "badge_tone": cls["badge_tone"],
        "theo_line": cls["theo_line"],
        "stock_total": stock_sum,
        "demand_total": demand_sum,
        "gap": cls["gap"],
        "coverage_pct": cls["coverage_pct"],
        "unknown_categories": len(unknowns),
    }


def get_workshop_payload(
    *,
    source: str = "rehearsal",
    category: str = "All",
    client: Optional[ZetarisReadOnlyClient] = None,
) -> Dict[str, Any]:
    """Return Scene 04 Peppermint Workshop Gauge payload (live or rehearsal)."""
    mode = "live" if str(source).strip().lower() == "live" else "rehearsal"
    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    sql_main = build_preaggregated_workshop_sql()

    if mode == "rehearsal":
        all_items = _rehearsal_items()
        visible = (
            all_items
            if not category or category.strip().lower() == "all"
            else [
                i
                for i in all_items
                if i["category"].lower() == category.strip().lower()
                or i["id"].lower() == category.strip().lower()
            ]
        )
        if not visible:
            visible = all_items
        summary = _aggregate_overall(all_items, category)
        return {
            "ok": True,
            "live": False,
            "mode": "rehearsal",
            "provenance_badge": "REHEARSAL · ILLUSTRATIVE",
            "as_of": now_iso,
            "engines": {
                "left": "PostgreSQL 16 · NP_WORKSHOP_ERP.toy_inventory",
                "right": "MySQL 8.4 · NP_POST_OFFICES.wish_list_intake",
                "orchestrator": "Unified Semantic Layer · Query Director (Pre-Aggregated by sku_id)",
                "platform_note": "Zetaris supports 88 connectors; this scene virtualizes 2 live operational engines queried in place.",
            },
            "join_strategy": "Pre-aggregated by sku_id on both sides before FULL OUTER JOIN (zero fan-out)",
            "sql": sql_main,
            "latency_ms": 84.2,
            "categories": [i["category"] for i in all_items],
            "items": visible,
            "all_items": all_items,
            "summary": summary,
            "telemetry": {
                "build_queues": {
                    "active": 23,
                    "blocked": 3,
                    "units_queued": 148600,
                    "units_completed": 112400,
                },
                "elf_shifts": {
                    "on_shift": 412,
                    "units_built": 94800,
                    "defect_rate_pct": 0.4,
                },
                "mail_hubs": {
                    "hubs_online": 24,
                    "letters_today": 1842600,
                    "backlog_letters": 41200,
                },
            },
        }

    # Live Zetaris read-only data virtualization path
    cli = client or ZetarisReadOnlyClient()
    q_queues = build_build_queues_sql()
    q_shifts = build_elf_shifts_sql()
    q_hubs = build_mail_hubs_sql()

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        f_main = ex.submit(cli.run_sql, "santa", sql_main, tag="workshop_preagg_join", limit=20)
        f_q = ex.submit(cli.run_sql, "santa", q_queues, tag="workshop_build_queues", limit=10)
        f_s = ex.submit(cli.run_sql, "santa", q_shifts, tag="workshop_elf_shifts", limit=10)
        f_h = ex.submit(cli.run_sql, "santa", q_hubs, tag="workshop_mail_hubs", limit=5)
        r_main, r_q, r_s, r_h = f_main.result(), f_q.result(), f_s.result(), f_h.result()

    if not r_main["ok"]:
        return {
            "ok": False,
            "live": False,
            "mode": "live",
            "provenance_badge": "LIVE ZETARIS · UNREACHABLE",
            "as_of": now_iso,
            "error": r_main["error"] or f"HTTP {r_main['http']}",
            "engines": {
                "left": "PostgreSQL 16 · NP_WORKSHOP_ERP.toy_inventory",
                "right": "MySQL 8.4 · NP_POST_OFFICES.wish_list_intake",
                "orchestrator": "Unified Semantic Layer · Query Director (Pre-Aggregated by sku_id)",
                "platform_note": "Zetaris supports 88 connectors; this scene virtualizes 2 live operational engines queried in place.",
            },
            "join_strategy": "Pre-aggregated by sku_id on both sides before FULL OUTER JOIN (zero fan-out)",
            "sql": sql_main,
            "latency_ms": r_main["latency_ms"],
            "categories": [],
            "items": [],
            "all_items": [],
            "summary": {
                "selected_category": category,
                "state": "UNKNOWN",
                "badge_tone": "amber",
                "theo_line": "Live Zetaris engine did not respond — holding at UNKNOWN (no silent fallback).",
                "stock_total": None,
                "demand_total": None,
                "gap": None,
                "coverage_pct": None,
            },
            "telemetry": {},
        }

    items: List[Dict[str, Any]] = []
    for row in r_main["rows"]:
        cat = str(row.get("category") or "Unknown Stock")
        stock = _to_int_or_none(row.get("units_on_hand"))
        demand = _to_int_or_none(row.get("wish_qty"))
        cls = classify_workshop_item(stock, demand, category=cat)
        items.append({
            "id": re.sub(r"[^a-z0-9]+", "-", cat.lower()).strip("-"),
            "category": cat,
            "sku_count": _to_int_or_none(row.get("sku_count")) or 0,
            "stock": stock,
            "demand": demand,
            "units_reserved": _to_int_or_none(row.get("units_reserved")),
            "units_target": _to_int_or_none(row.get("units_target")),
            "demand_surge_pct": 0.0,
            **cls,
        })
    items = sort_workshop_items(items)

    q_rows = r_q["rows"] if r_q["ok"] else []
    s_rows = r_s["rows"] if r_s["ok"] else []
    h_row = (r_h["rows"][0] if (r_h["ok"] and r_h["rows"]) else {})

    active_q = sum(int(_to_int_or_none(r.get("queue_count")) or 0) for r in q_rows if str(r.get("queue_status", "")).upper() != "BLOCKED")
    blocked_q = sum(int(_to_int_or_none(r.get("queue_count")) or 0) for r in q_rows if str(r.get("queue_status", "")).upper() == "BLOCKED")
    units_q = sum(int(_to_int_or_none(r.get("units_queued")) or 0) for r in q_rows)
    units_c = sum(int(_to_int_or_none(r.get("units_completed")) or 0) for r in q_rows)

    shifts_on = sum(int(_to_int_or_none(r.get("shift_count")) or 0) for r in s_rows)
    units_built = sum(int(_to_int_or_none(r.get("units_built")) or 0) for r in s_rows)
    defects = sum(int(_to_int_or_none(r.get("defect_units")) or 0) for r in s_rows)
    defect_pct = round(100.0 * defects / units_built, 2) if units_built > 0 else 0.0

    visible = (
        items
        if not category or category.strip().lower() == "all"
        else [i for i in items if i["category"].lower() == category.strip().lower() or i["id"].lower() == category.strip().lower()]
    ) or items

    return {
        "ok": True,
        "live": True,
        "mode": "live",
        "provenance_badge": "LIVE ZETARIS VIRTUALIZATION",
        "as_of": now_iso,
        "engines": {
            "left": "PostgreSQL 16 · NP_WORKSHOP_ERP.toy_inventory",
            "right": "MySQL 8.4 · NP_POST_OFFICES.wish_list_intake",
            "orchestrator": "Unified Semantic Layer · Query Director (Pre-Aggregated by sku_id)",
            "platform_note": "Zetaris supports 88 connectors; this scene virtualizes 2 live operational engines queried in place.",
        },
        "join_strategy": "Pre-aggregated by sku_id on both sides before FULL OUTER JOIN (zero fan-out)",
        "sql": sql_main,
        "latency_ms": r_main["latency_ms"],
        "categories": [i["category"] for i in items],
        "items": visible,
        "all_items": items,
        "summary": _aggregate_overall(items, category),
        "telemetry": {
            "build_queues": {
                "active": active_q,
                "blocked": blocked_q,
                "units_queued": units_q,
                "units_completed": units_c,
            },
            "elf_shifts": {
                "on_shift": shifts_on,
                "units_built": units_built,
                "defect_rate_pct": defect_pct,
            },
            "mail_hubs": {
                "hubs_online": _to_int_or_none(h_row.get("hub_count")) or 0,
                "letters_today": _to_int_or_none(h_row.get("letters_today")) or 0,
                "backlog_letters": _to_int_or_none(h_row.get("backlog_letters")) or 0,
            },
        },
    }
