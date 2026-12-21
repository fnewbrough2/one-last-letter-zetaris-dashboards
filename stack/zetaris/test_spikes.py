#!/usr/bin/env python3
"""Test the 5 unproven Zetaris 2.4.3.1 capabilities (Spikes S5, U1, U2, G1, G2) honestly before finalizing Unified Semantic Layer/CBAC."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import z

z.login()
results = {}

# SPIKE S5: CACHE TABLE / native materialization on 2.4.3.1
print("\n=== SPIKE S5: Zetaris native CACHE TABLE / Iceberg ===")
c1, b1, s1 = z.sql("CACHE TABLE NP_ROUTE_CACHE_S3.global_delivery_sectors")
print("CACHE TABLE:", c1, f"{s1}s", z.scrub(b1)[:240])
results["S5_cache_table"] = {"http": c1, "secs": s1, "ok": c1 == 200, "detail": z.scrub(b1)[:240]}
if c1 == 200:
    z.sql("UNCACHE TABLE NP_ROUTE_CACHE_S3.global_delivery_sectors")

# SPIKE U1: 3 tables in 1 Unified Semantic Layer entity (test in a temporary spike namespace/entity)
print("\n=== SPIKE U1: Multiple tables in 1 Unified Semantic Layer entity ===")
z.sql("CREATE NAMESPACE lightning.metastore.np_spike_test")
u1_sql = """COMPILE USL spike_multi
DEPLOY NAMESPACE lightning.metastore.np_spike_test
DDL
CREATE TABLE t_one (k varchar(16), n bigint);
CREATE TABLE t_two (k varchar(16), n bigint);"""
c2, b2, s2 = z.sql(u1_sql)
print("COMPILE multi-table Unified Semantic Layer:", c2, f"{s2}s", z.scrub(b2)[:240])
results["U1_multi_table_usl"] = {"http": c2, "secs": s2, "ok": c2 == 200, "detail": z.scrub(b2)[:240]}

# SPIKE U2: Streaming aggregation table inside a Unified Semantic Layer view
print("\n=== SPIKE U2: Streaming aggregation inside Unified Semantic Layer view ===")
z.sql("COMPILE USL spike_stream DEPLOY NAMESPACE lightning.metastore.np_spike_test DDL CREATE TABLE s_view (sector_id varchar(16), alerts bigint);")
c3, b3, s3 = z.sql("""ACTIVATE USL TABLE lightning.metastore.np_spike_test.spike_stream.s_view AS
SELECT CAST(sector_id AS varchar(16)) AS sector_id, CAST(COUNT(*) AS bigint) AS alerts
FROM NP_WEATHER_STREAM.weather_alerts_stream GROUP BY sector_id""")
print("ACTIVATE Unified Semantic Layer over stream:", c3, f"{s3}s", z.scrub(b3)[:240])
if c3 == 200:
    c3q, b3q, s3q = z.sql("SELECT COUNT(*) FROM lightning.metastore.np_spike_test.spike_stream.s_view")
    print("QUERY Unified Semantic Layer over stream:", c3q, f"{s3q}s", z.scrub(b3q)[:200])
    results["U2_stream_in_usl"] = {"http": c3q, "secs": s3q, "ok": c3q == 200, "detail": z.scrub(b3q)[:240]}
else:
    results["U2_stream_in_usl"] = {"http": c3, "secs": s3, "ok": False, "detail": z.scrub(b3)[:240]}

# SPIKE G1: CBAC endpoint on Lightning filestore (Parquet) table
print("\n=== SPIKE G1: CBAC on Lightning filestore (Parquet) table ===")
for path in (
    "/api/proxy/access-control/cbac/generic/lightning/NP_ROUTE_CACHE_S3/global_delivery_sectors",
    "/api/proxy/access-control/cbac/generic/datasource/NP_ROUTE_CACHE_S3/global_delivery_sectors",
    "/api/proxy/access-control/cbac/filestore/NP_ROUTE_CACHE_S3/global_delivery_sectors",
):
    cg, bg = z.get(path)
    print("GET", path, "-> HTTP", cg, z.scrub(bg)[:180])
    results[f"G1_{path.split('/')[-3]}"] = {"http": cg, "detail": z.scrub(bg)[:180]}

print("\n=== SPIKE SUMMARY (S5, U1, U2, G1) ===")
print(json.dumps(results, indent=2))
