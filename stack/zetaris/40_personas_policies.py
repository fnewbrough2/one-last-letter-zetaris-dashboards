#!/usr/bin/env python3
"""Create North Pole Zero Trust roles, demo users, object grants, and Unified Semantic Layer CBAC policies (idempotent).

Roles (deny by default):
  NP_SANTA_CLAUS     all 5 sources + all 3 Unified Semantic Layer views, clear access
  NP_MRS_CLAUS_OPS   Workshop ERP, Post Offices, Route Cache, Kafka, all 3 Unified Semantic Layer views;
                     raw recipient_behaviour REFUSED; on manifest: behaviour_notes MASKED, nice_score DENIED (NULL)
  NP_SLEIGH_NAV_ELF  Route Cache, Kafka, readiness + manifest Unified Semantic Layer views ONLY;
                     row filter sector_group = 'NORTH_ATLANTIC';
                     on manifest: recipient_name & street_address MASKED, nice_score DENIED (NULL),
                     naughty_flag, behaviour_notes, gifts_count HIDDEN.
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import z

NS = "lightning.metastore.northpole_gov"
USL_PREFIX = f"{NS}.command"
USL_SUMMARY = f"{USL_PREFIX}.north_pole_command_summary"
USL_READINESS = f"{USL_PREFIX}.sleigh_sector_readiness"
USL_MANIFEST = f"{USL_PREFIX}.recipient_delivery_manifest"

SLEIGH_STREAM = "NP_SLEIGH_STREAM." + z.ENV.get("NP_SLEIGH_STREAM_TABLE", "sleigh_telemetry_stream")
WEATHER_STREAM = "NP_WEATHER_STREAM." + z.ENV.get("NP_WEATHER_STREAM_TABLE", "weather_alerts_stream")

PEOPLE = [
    {"key": "SANTA",     "name": "Santa Claus",    "role": z.ENV.get("NP_Z_SANTA_ROLE", "NP_SANTA_CLAUS"),         "desc": "North Pole CEO, full governed access"},
    {"key": "MRS_CLAUS", "name": "Mrs. Claus Ops", "role": z.ENV.get("NP_Z_MRS_CLAUS_ROLE", "NP_MRS_CLAUS_OPS"),   "desc": "North Pole COO, ops and masked manifest, no raw naughty scores"},
    {"key": "NAV_ELF",   "name": "Sleigh Nav Elf", "role": z.ENV.get("NP_Z_NAV_ELF_ROLE", "NP_SLEIGH_NAV_ELF"),    "desc": "North Atlantic sleigh navigator, row-filtered and PII masked"},
]

GRANTS = {
    "SANTA": [
        ("USL NAMESPACE", NS),
        ("USL", USL_SUMMARY), ("USL", USL_READINESS), ("USL", USL_MANIFEST),
        ("DATASOURCE", "NP_WORKSHOP_ERP.toy_inventory"),
        ("DATASOURCE", "NP_WORKSHOP_ERP.elf_shifts"),
        ("DATASOURCE", "NP_WORKSHOP_ERP.build_queues"),
        ("DATASOURCE", "NP_POST_OFFICES.regional_mail_hubs"),
        ("DATASOURCE", "NP_POST_OFFICES.wish_list_intake"),
        ("LIGHTNING DATABASE", "NP_NAUGHTY_NICE_S3.recipient_behaviour"),
        ("LIGHTNING DATABASE", "NP_ROUTE_CACHE_S3.global_delivery_sectors"),
        ("LIGHTNING DATABASE", "NP_ROUTE_CACHE_S3.route_waypoints"),
        ("STREAMING DATASOURCE", SLEIGH_STREAM),
        ("STREAMING DATASOURCE", WEATHER_STREAM),
    ],
    "MRS_CLAUS": [
        ("USL NAMESPACE", NS),
        ("USL", USL_SUMMARY), ("USL", USL_READINESS), ("USL", USL_MANIFEST),
        ("DATASOURCE", "NP_WORKSHOP_ERP.toy_inventory"),
        ("DATASOURCE", "NP_WORKSHOP_ERP.elf_shifts"),
        ("DATASOURCE", "NP_WORKSHOP_ERP.build_queues"),
        ("DATASOURCE", "NP_POST_OFFICES.regional_mail_hubs"),
        ("DATASOURCE", "NP_POST_OFFICES.wish_list_intake"),
        # Deliberately NO grant on NP_NAUGHTY_NICE_S3.recipient_behaviour (deny by default!)
        ("LIGHTNING DATABASE", "NP_ROUTE_CACHE_S3.global_delivery_sectors"),
        ("LIGHTNING DATABASE", "NP_ROUTE_CACHE_S3.route_waypoints"),
        ("STREAMING DATASOURCE", SLEIGH_STREAM),
        ("STREAMING DATASOURCE", WEATHER_STREAM),
    ],
    "NAV_ELF": [
        ("USL NAMESPACE", NS),
        # Deliberately NO grant on north_pole_command_summary, Workshop ERP, Post Offices, or raw Naughty & Nice!
        ("USL", USL_READINESS), ("USL", USL_MANIFEST),
        ("LIGHTNING DATABASE", "NP_ROUTE_CACHE_S3.global_delivery_sectors"),
        ("LIGHTNING DATABASE", "NP_ROUTE_CACHE_S3.route_waypoints"),
        ("STREAMING DATASOURCE", SLEIGH_STREAM),
        ("STREAMING DATASOURCE", WEATHER_STREAM),
    ],
}

def acceptable(c, b):
    if c in (200, 201, 204):
        return True
    text = z.scrub(b)
    if re.search(r"does not exist|not found|unknown|mismatched|syntax", text, re.I):
        return False
    return bool(re.search(r"already|duplicate", text, re.I))

def must(label, c, b):
    print(f"{label}: HTTP {c} {z.scrub(b)[:180]}")
    if not acceptable(c, b):
        raise SystemExit(f"STOPPED on {label}")

def describe(table):
    c, b, _ = z.sql("DESCRIBE " + table)
    if c != 200 or not isinstance(b, dict) or "data" not in b:
        raise SystemExit(f"DESCRIBE {table} failed (HTTP {c})")
    cols = []
    for r in b.get("data") or []:
        name = "" if not r else str(r[0] or "")
        if not name or name.startswith("#") or name.lower() in ("col_name", "column_name"):
            continue
        cols.append((name, r[1] if len(r) > 1 and r[1] else "string"))
    return cols

def field(name, typ, policy="grant", options=None):
    return {
        "name": name, "isNullable": True,
        "dataType": {"json": f'"{typ}"', "simpleString": typ, "typeName": typ},
        "metadata": {"filter": "", "options": options or [], "policy": policy, "policy_source": "system_default"},
    }

def manifest_fields(cols, persona_key):
    out = []
    for name, typ in cols:
        if persona_key == "SANTA":
            out.append(field(name, typ))
        elif persona_key == "MRS_CLAUS":
            if name == "behaviour_notes":
                out.append(field(name, typ, "masked", [{"key": "regex", "value": "[a-zA-Z0-9]"}]))
            elif name == "nice_score":
                out.append(field(name, typ, "deny"))
            else:
                out.append(field(name, typ))
        elif persona_key == "NAV_ELF":
            if name in ("recipient_name", "street_address"):
                out.append(field(name, typ, "masked", [{"key": "regex", "value": "[a-zA-Z0-9]"}]))
            elif name == "nice_score":
                out.append(field(name, typ, "deny"))
            elif name in ("naughty_flag", "behaviour_notes", "gifts_count"):
                out.append(field(name, typ, "hide"))
            else:
                out.append(field(name, typ))
    return out

def plain_fields(cols, _persona_key):
    return [field(name, typ) for name, typ in cols]

def find_usl_id():
    for stmt in (
        f"SHOW NAMESPACES OR TABLES IN {NS}",
        f"LOAD USL command NAMESPACE {NS}",
    ):
        c, body, _ = z.sql(stmt)
        if c != 200 or not isinstance(body, dict):
            continue
        headers = [str(h).lower() for h in (body.get("headers") or [])]
        for row in body.get("data") or []:
            blob = " ".join("" if x is None else str(x) for x in row).lower()
            if "command" not in blob:
                continue
            for idx, h in enumerate(headers):
                if h in ("id", "uslid", "usl_id", "entityid", "entity_id") and idx < len(row):
                    v = str(row[idx])
                    if v.isdigit():
                        return int(v)
            for cell in row:
                if isinstance(cell, str) and cell.strip()[:1] in "{[":
                    m = re.search(r'"(?:uslId|entityId|id)"\s*:\s*(\d+)', cell)
                    if m:
                        return int(m.group(1))
    raise SystemExit("Could not find numeric Unified Semantic Layer entity id for northpole_gov.command")

def save_policy(path, doc):
    c0, _ = z.get(path)
    print(f"GET {path} -> HTTP {c0}")
    c1, b1 = z.post(path, doc)
    c2, b2 = z.post(path, doc)
    ok_c, ok_b = (c2, b2) if c2 in (200, 201, 204) else (c1, b1)
    print(f"POST {path} -> HTTP {ok_c} {z.scrub(ok_b)[:200]}")
    if ok_c not in (200, 201, 204):
        raise SystemExit(f"Policy save failed for {path}")

def main():
    for p in PEOPLE:
        p["email"] = z.ENV[f"NP_Z_{p['key']}_EMAIL"]
        p["pw"] = z.ENV[f"NP_Z_{p['key']}_PASSWORD"]

    print("Admin login:", z.login())
    for p in PEOPLE:
        c, b, _ = z.sql(f"CREATE ROLE '{p['role']}' DESCRIBE BY '{p['desc']}'")
        must("CREATE ROLE " + p["role"], c, b)
        c, b = z.post("/api/proxy/users", {
            "email": p["email"], "name": p["name"], "level": "GENERAL",
            "password": p["pw"], "isLdap": False, "status": "Active",
        })
        must("POST user " + p["email"], c, b)
        c, b, _ = z.sql(f"ASSIGN USER '{p['email']}' TO ROLE '{p['role']}'")
        must("ASSIGN USER " + p["email"], c, b)

    for p in PEOPLE:
        for typ, tbl in GRANTS[p["key"]]:
            if typ == "USL NAMESPACE":
                c, b, _ = z.sql(f"GRANT SELECT ON USL NAMESPACE {tbl} TO ROLE '{p['role']}'")
                print(f"GRANT NAMESPACE {tbl} -> {p['role']}: HTTP {c}")
            elif typ == "STREAMING DATASOURCE":
                c, b, _ = z.sql(f"GRANT SELECT ON STREAMING DATASOURCE TABLE {tbl} TO ROLE '{p['role']}'")
                if not acceptable(c, b):
                    ds = tbl.split(".")[0]
                    c, b, _ = z.sql(f"GRANT SELECT ON STREAMING DATASOURCE TABLE {ds} TO ROLE '{p['role']}'")
                must(f"GRANT {tbl} -> {p['role']}", c, b)
            else:
                c, b, _ = z.sql(f"GRANT SELECT ON {typ} TABLE {tbl} TO ROLE '{p['role']}'")
                must(f"GRANT {tbl} -> {p['role']}", c, b)

    usl_id = find_usl_id()
    print("Found Unified Semantic Layer entity id for northpole_gov.command:", usl_id)
    role_names = [p["role"] for p in PEOPLE]
    c, b = z.post("/api/proxy/access-control/assign/role/usl", {"roleNames": role_names, "uslId": int(usl_id)})
    if not acceptable(c, b):
        for rn in role_names:
            c, b = z.post("/api/proxy/access-control/assign/role/usl", {"roleNames": [rn], "uslId": int(usl_id)})
            must(f"ASSIGN {rn} to Unified Semantic Layer {usl_id}", c, b)
    else:
        print(f"ASSIGN roles to Unified Semantic Layer {usl_id}: HTTP {c}")

    users_block = [
        {"username": p["email"], "roleSelected": p["role"], "userLevelPolicy": "$NONE"}
        for p in PEOPLE
    ]
    roles_block = [
        {"roleName": PEOPLE[0]["role"], "policy": "santa_full"},
        {"roleName": PEOPLE[1]["role"], "policy": "mrs_claus_ops"},
        {"roleName": PEOPLE[2]["role"], "policy": "sleigh_nav_north_atlantic"},
    ]

    # 1. Policy on recipient_delivery_manifest (row filter + MASK / DENY / HIDE -> tests Spike G2!)
    m_cols = describe(USL_MANIFEST)
    m_doc = {
        "id": USL_MANIFEST,
        "partitionColumns": [],
        "version": 0,
        "users": users_block,
        "roles": roles_block,
        "policies": [
            {"policyName": "santa_full",                "filter": "",                                "fields": manifest_fields(m_cols, "SANTA")},
            {"policyName": "mrs_claus_ops",             "filter": "",                                "fields": manifest_fields(m_cols, "MRS_CLAUS")},
            {"policyName": "sleigh_nav_north_atlantic", "filter": "sector_group = 'NORTH_ATLANTIC'", "fields": manifest_fields(m_cols, "NAV_ELF")},
        ],
    }
    save_policy(f"/api/proxy/access-control/cbac/usl/{usl_id}/recipient_delivery_manifest", m_doc)

    # 2. Policy on sleigh_sector_readiness (elf row filter NORTH_ATLANTIC)
    r_cols = describe(USL_READINESS)
    r_doc = {
        "id": USL_READINESS,
        "partitionColumns": [],
        "version": 0,
        "users": users_block,
        "roles": roles_block,
        "policies": [
            {"policyName": "santa_full",                "filter": "",                                "fields": plain_fields(r_cols, "SANTA")},
            {"policyName": "mrs_claus_ops",             "filter": "",                                "fields": plain_fields(r_cols, "MRS_CLAUS")},
            {"policyName": "sleigh_nav_north_atlantic", "filter": "sector_group = 'NORTH_ATLANTIC'", "fields": plain_fields(r_cols, "NAV_ELF")},
        ],
    }
    save_policy(f"/api/proxy/access-control/cbac/usl/{usl_id}/sleigh_sector_readiness", r_doc)
    print("Done configuring roles, users, grants, and Unified Semantic Layer CBAC policies!")

if __name__ == "__main__":
    main()
