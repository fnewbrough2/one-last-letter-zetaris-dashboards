#!/usr/bin/env python3
"""Full Part 2 End-to-End Verification Suite for North Pole Command Centre on Zetaris 2.4.3.1.
Verifies:
  1. Row counts & query latencies across all 5 sources through Zetaris
  2. Cross-engine join proof (PostgreSQL Workshop ERP + MySQL Regional Post Offices)
  3. All 3 Unified Semantic Layer views (warm latencies)
  4. Act 2 Zero Trust checks C1-C8 across Santa, Mrs. Claus, and Sleigh Nav Elf (proves Spike G2!)
  5. Live Zetaris audit-log attribution (/api/proxy/audit/logs)
  6. Live Kafka blizzard batch test (fire_blizzard.py -> immediate visibility via Zetaris SQL + Unified Semantic Layer)
  7. Live PostgreSQL data-mutation proof (UPDATE toy_inventory -> query via Zetaris -> revert cleanly)
"""
import json, os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import z

NS = "lightning.metastore.northpole_gov.command"
USL_SUMMARY = f"{NS}.north_pole_command_summary"
USL_READINESS = f"{NS}.sleigh_sector_readiness"
USL_MANIFEST = f"{NS}.recipient_delivery_manifest"

report = {"sources": {}, "cross_engine_join": {}, "usl_views": {}, "governance": {}, "audit": {}, "kafka_blizzard": {}, "live_mutation": {}}

def login_as(who):
    if who == "admin":
        z.login()
    elif who == "santa":
        z.login(z.ENV["NP_Z_SANTA_EMAIL"], z.ENV["NP_Z_SANTA_PASSWORD"])
    elif who == "mrs_claus":
        z.login(z.ENV["NP_Z_MRS_CLAUS_EMAIL"], z.ENV["NP_Z_MRS_CLAUS_PASSWORD"])
    elif who == "nav_elf":
        z.login(z.ENV["NP_Z_NAV_ELF_EMAIL"], z.ENV["NP_Z_NAV_ELF_PASSWORD"])

print("=== 1. ROW COUNTS ACROSS ALL 5 SOURCES (VIA ZETARIS) ===")
login_as("admin")
source_queries = [
    ("PG: toy_inventory",             "SELECT COUNT(*) FROM NP_WORKSHOP_ERP.toy_inventory"),
    ("PG: elf_shifts",                "SELECT COUNT(*) FROM NP_WORKSHOP_ERP.elf_shifts"),
    ("PG: build_queues",              "SELECT COUNT(*) FROM NP_WORKSHOP_ERP.build_queues"),
    ("MySQL: regional_mail_hubs",     "SELECT COUNT(*) FROM NP_POST_OFFICES.regional_mail_hubs"),
    ("MySQL: wish_list_intake",       "SELECT COUNT(*) FROM NP_POST_OFFICES.wish_list_intake"),
    ("S3: recipient_behaviour",       "SELECT COUNT(*) FROM NP_NAUGHTY_NICE_S3.recipient_behaviour"),
    ("S3: global_delivery_sectors",   "SELECT COUNT(*) FROM NP_ROUTE_CACHE_S3.global_delivery_sectors"),
    ("S3: global_recipients_sum",     "SELECT SUM(recipient_count) FROM NP_ROUTE_CACHE_S3.global_delivery_sectors"),
    ("S3: route_waypoints",           "SELECT COUNT(*) FROM NP_ROUTE_CACHE_S3.route_waypoints"),
    ("Kafka: sleigh_telemetry",       "SELECT COUNT(*) FROM NP_SLEIGH_STREAM.sleigh_telemetry_stream"),
    ("Kafka: weather_alerts",         "SELECT COUNT(*) FROM NP_WEATHER_STREAM.weather_alerts_stream"),
]
for label, q in source_queries:
    c, b, s = z.sql(q)
    val = z.first_cell(b)
    report["sources"][label] = {"http": c, "value": val, "secs": s}
    print(f"  {label:30s} -> {val} ({s}s, HTTP {c})")

print("\n=== 2. CROSS-ENGINE JOIN PROOF (PostgreSQL + MySQL) ===")
q_join = """
SELECT t.toy_category,
       COUNT(DISTINCT t.sku_id) AS skus,
       SUM(w.wish_qty) AS wishes_qty,
       SUM(t.on_hand) AS units_on_hand
FROM (
  SELECT sku_id, MAX(toy_category) AS toy_category, SUM(units_on_hand) AS on_hand
  FROM NP_WORKSHOP_ERP.toy_inventory GROUP BY sku_id
) t
JOIN (
  SELECT sku_id, SUM(quantity) AS wish_qty
  FROM NP_POST_OFFICES.wish_list_intake GROUP BY sku_id
) w ON w.sku_id = t.sku_id
GROUP BY t.toy_category
ORDER BY wishes_qty DESC
LIMIT 5
"""
c, b, s = z.sql(q_join)
rows = b.get("data", []) if isinstance(b, dict) else []
report["cross_engine_join"] = {"http": c, "secs": s, "top5": rows}
print(f"  PG x MySQL join: HTTP {c} ({s}s), top 5 categories:")
for r in rows:
    print("   ", r)

print("\n=== 3. UNIFIED SEMANTIC LAYER VIEWS (WARM TIMINGS) ===")
for name, q in [
    ("north_pole_command_summary", f"SELECT region_code, sectors, recipients_total, wishes_received, build_coverage_pct, nice_households_pct FROM {USL_SUMMARY} ORDER BY recipients_total DESC LIMIT 5"),
    ("sleigh_sector_readiness",    f"SELECT COUNT(*) AS n, SUM(active_alerts) AS alerts FROM {USL_READINESS}"),
    ("recipient_delivery_manifest",f"SELECT COUNT(*) AS n FROM {USL_MANIFEST}"),
]:
    # run twice to record warm latency
    z.sql(q)
    c, b, s = z.sql(q)
    report["usl_views"][name] = {"http": c, "secs": s, "sample": (b.get("data") or [])[:3] if isinstance(b, dict) else str(b)[:120]}
    print(f"  {name:30s} -> HTTP {c} ({s}s) sample={report['usl_views'][name]['sample']}")

print("\n=== 4. ACT 2 GOVERNANCE CHECKS C1-C7 (3 PERSONAS) ===")
for who in ("santa", "mrs_claus", "nav_elf"):
    login_as(who)
    g = {}
    # C1: Row filter
    c, b, s = z.sql(f"SELECT sector_group, COUNT(*) AS n FROM {USL_MANIFEST} GROUP BY sector_group ORDER BY sector_group")
    d = b.get("data", []) if isinstance(b, dict) else []
    g["C1_row_filter"] = {"http": c, "groups": len(d), "total": sum(int(r[1]) for r in d) if d else 0, "group_names": [r[0] for r in d[:3]]}
    # C2: MASK
    q_c2 = f"SELECT household_id, sector_group, recipient_name, street_address FROM {USL_MANIFEST} ORDER BY household_id LIMIT 2" if who == "nav_elf" else f"SELECT household_id, sector_group, recipient_name, street_address, behaviour_notes FROM {USL_MANIFEST} ORDER BY household_id LIMIT 2"
    c, b, s = z.sql(q_c2)
    g["C2_mask"] = {"http": c, "rows": (b.get("data") or [])[:2] if isinstance(b, dict) else z.scrub(b)[:180]}
    # C3: DENY (nice_score -> NULL)
    c, b, s = z.sql(f"SELECT household_id, sector_group, nice_score FROM {USL_MANIFEST} ORDER BY household_id LIMIT 3")
    g["C3_deny_nice_score"] = {"http": c, "rows": (b.get("data") or [])[:3] if isinstance(b, dict) else z.scrub(b)[:180]}
    # C4: HIDE (SELECT * column count & list)
    c, b, s = z.sql(f"SELECT * FROM {USL_MANIFEST} LIMIT 2")
    hdrs = b.get("headers", []) if isinstance(b, dict) else []
    g["C4_hide_cols"] = {"http": c, "col_count": len(hdrs), "headers": hdrs}
    # C5: Deny by default on raw NP_NAUGHTY_NICE_S3.recipient_behaviour
    c, b, s = z.sql("SELECT COUNT(*) FROM NP_NAUGHTY_NICE_S3.recipient_behaviour")
    g["C5_raw_parquet"] = {"http": c, "allowed": c == 200 and isinstance(b, dict) and bool(b.get("data")), "val_or_msg": z.first_cell(b) if c == 200 else z.scrub(b)[:140]}
    # C6: Filter through a join (manifest JOIN sleigh_sector_readiness)
    c, b, s = z.sql(f"SELECT m.sector_group, COUNT(*) AS n FROM {USL_MANIFEST} m JOIN {USL_READINESS} r ON r.sector_id = m.sector_id GROUP BY m.sector_group")
    d6 = b.get("data", []) if isinstance(b, dict) else []
    g["C6_join_filter"] = {"http": c, "groups": len(d6), "group_names": [r[0] for r in d6[:3]]}
    # Extra: nav_elf refused on north_pole_command_summary and Workshop ERP
    c7, b7, _ = z.sql(f"SELECT COUNT(*) FROM {USL_SUMMARY}")
    g["summary_access"] = {"http": c7, "allowed": c7 == 200 and isinstance(b7, dict) and bool(b7.get("data"))}
    report["governance"][who] = g
    print(f"  [{who}] C1={g['C1_row_filter']['groups']}grps/{g['C1_row_filter']['total']} | C2={g['C2_mask']['http']} | C3={g['C3_deny_nice_score']['rows'][:1]} | C4={g['C4_hide_cols']['col_count']}cols | C5_raw_allowed={g['C5_raw_parquet']['allowed']} | C6={g['C6_join_filter']['groups']}grps")

print("\n=== 5. C8 AUDIT LOG PROOF (/api/proxy/audit/logs) ===")
login_as("admin")
import datetime as _dt
_now = _dt.datetime.now(_dt.timezone.utc)
_start = (_now - _dt.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
_end = (_now + _dt.timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
ep1 = f"/api/proxy/audit/logs?startTime={_start}&endTime={_end}&pageLimit=50&pageNumber=1"
ca, ba = z.get(ep1)
if ca == 200 and isinstance(ba, dict):
    tp = int(ba.get("totalPages") or 1)
    tc = int(ba.get("totalCount") or 0)
    recs = ba.get("records") or []
    if tp > 1:
        _, ba_last = z.get(f"/api/proxy/audit/logs?startTime={_start}&endTime={_end}&pageLimit=50&pageNumber={tp}")
        if isinstance(ba_last, dict):
            recs = ba_last.get("records") or recs
    users_seen = sorted({str(x.get("userEmail") or "") for x in recs if isinstance(x, dict)})
    failed_recs = [x for x in recs if isinstance(x, dict) and x.get("finishSuccessfully") is False]
    report["audit"] = {"http": ca, "totalCount": tc, "totalPages": tp, "lastPageUsers": users_seen, "lastPageFailures": len(failed_recs)}
    print(f"  Audit logs: HTTP {ca}, totalCount={tc}, totalPages={tp}, lastPageUsers={users_seen}, failures_on_last_page={len(failed_recs)}")

print("\n=== 6. LIVE KAFKA BLIZZARD BATCH TEST ===")
login_as("admin")
_, b_before_w, _ = z.sql("SELECT COUNT(*) FROM NP_WEATHER_STREAM.weather_alerts_stream")
_, b_before_s, _ = z.sql("SELECT COUNT(*) FROM NP_SLEIGH_STREAM.sleigh_telemetry_stream")
w_before = int(z.first_cell(b_before_w) or 0)
s_before = int(z.first_cell(b_before_s) or 0)

p = subprocess.run(["python3", os.path.join(z.ROOT, "scripts", "fire_blizzard.py")], capture_output=True, text=True)
print(" ", p.stdout.strip())
if p.returncode != 0:
    print("  STDERR:", p.stderr.strip())
time.sleep(10)

_, b_after_w, sw = z.sql("SELECT COUNT(*) FROM NP_WEATHER_STREAM.weather_alerts_stream")
_, b_after_s, ss = z.sql("SELECT COUNT(*) FROM NP_SLEIGH_STREAM.sleigh_telemetry_stream")
w_after = int(z.first_cell(b_after_w) or 0)
s_after = int(z.first_cell(b_after_s) or 0)

# Query Unified Semantic Layer sleigh_sector_readiness for NA-0412, NA-0413, NA-0414
c_blz, b_blz, s_blz = z.sql(f"SELECT sector_id, active_alerts, max_alert_severity, reroute_required, latest_airspeed_kts FROM {USL_READINESS} WHERE sector_id IN ('NA-0412','NA-0413','NA-0414') ORDER BY sector_id")
report["kafka_blizzard"] = {
    "weather_before": w_before, "weather_after": w_after, "weather_delta": w_after - w_before,
    "sleigh_before": s_before, "sleigh_after": s_after, "sleigh_delta": s_after - s_before,
    "usl_blizzard_sectors": (b_blz.get("data") or []) if isinstance(b_blz, dict) else [],
    "usl_query_secs": s_blz,
}
print(f"  Weather alerts: {w_before} -> {w_after} (+{w_after - w_before})")
print(f"  Sleigh telemetry: {s_before} -> {s_after} (+{s_after - s_before})")
print(f"  Unified Semantic Layer readiness for NA-0412..0414 ({s_blz}s):", report["kafka_blizzard"]["usl_blizzard_sectors"])

print("\n=== 7. LIVE POSTGRESQL MUTATION + REVERT PROOF ===")
_, b_m0, _ = z.sql("SELECT units_on_hand FROM NP_WORKSHOP_ERP.toy_inventory WHERE sku_id = 'SKU-000001' AND workshop_id = 'WS-NP01'")
orig_val = int(z.first_cell(b_m0))
new_val = orig_val + 777

def pg_exec(stmt):
    cmd = ["docker", "exec", "-e", "PGPASSWORD=" + z.ENV["NP_PG_SUPERPASS"], z.ENV["NP_PG_CONTAINER"],
           "psql", "-q", "-U", z.ENV["NP_PG_SUPERUSER"], "-d", z.ENV["NP_PG_DATABASE"], "-c", stmt]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit("PG mutation failed: " + r.stderr)

pg_exec(f"UPDATE toy_inventory SET units_on_hand = {new_val}, last_updated = NOW() WHERE sku_id = 'SKU-000001' AND workshop_id = 'WS-NP01';")
_, b_m1, sm1 = z.sql("SELECT units_on_hand FROM NP_WORKSHOP_ERP.toy_inventory WHERE sku_id = 'SKU-000001' AND workshop_id = 'WS-NP01'")
seen_val = int(z.first_cell(b_m1))

pg_exec(f"UPDATE toy_inventory SET units_on_hand = {orig_val} WHERE sku_id = 'SKU-000001' AND workshop_id = 'WS-NP01';")
_, b_m2, sm2 = z.sql("SELECT units_on_hand FROM NP_WORKSHOP_ERP.toy_inventory WHERE sku_id = 'SKU-000001' AND workshop_id = 'WS-NP01'")
reverted_val = int(z.first_cell(b_m2))

report["live_mutation"] = {
    "sku": "SKU-000001", "workshop": "WS-NP01",
    "original": orig_val, "mutated_expected": new_val, "seen_via_zetaris": seen_val,
    "reverted_via_zetaris": reverted_val, "passed": (seen_val == new_val and reverted_val == orig_val),
}
print(f"  SKU-000001/WS-NP01: orig={orig_val} -> mutated={seen_val} ({sm1}s) -> reverted={reverted_val} ({sm2}s) | PASS={report['live_mutation']['passed']}")

ev_dir = os.path.join(z.ROOT, "evidence")
os.makedirs(ev_dir, exist_ok=True)
out_json = os.path.join(ev_dir, "part2_verification.json")
with open(out_json, "w") as f:
    json.dump(report, f, indent=2)
print("\nSaved full verification JSON to", out_json)
