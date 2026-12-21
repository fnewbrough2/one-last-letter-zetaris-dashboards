#!/usr/bin/env python3
"""Deterministic SYNTHETIC data generator for the North Pole Command Centre demo.
Seed: 20261224. Produces:
  - PostgreSQL CSVs: toy_inventory.csv (12,000), elf_shifts.csv (60,000), build_queues.csv (40,000)
  - MySQL CSVs:      regional_mail_hubs.csv (1,200), wish_list_intake.csv (320,000)
  - S3 Parquet:      naughty_nice/recipient_behaviour_part{1..4}.parquet (250,000 total)
                     route_cache/global_delivery_sectors.parquet (5,000; SUM(recipient_count) ~ 2.1B)
                     route_cache/route_waypoints.parquet (252,000: 250k PRIMARY + 2k ALT-B)
  - Kafka JSONL:     sleigh_telemetry_baseline.jsonl (6,000), weather_alerts_baseline.jsonl (40)
"""
import csv, datetime as dt, json, math, os, random
import pyarrow as pa
import pyarrow.parquet as pq

SEED = 20261224
R = random.Random(SEED)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(BASE_DIR, "out")
NN_DIR = os.path.join(OUT, "naughty_nice")
RC_DIR = os.path.join(OUT, "route_cache")
for d in (OUT, NN_DIR, RC_DIR):
    os.makedirs(d, exist_ok=True)

# 12 Regions & Sector Groups (1:1 vocabulary across all 5 sources)
REGIONS = [
    ("NA-E",    "NORTH_ATLANTIC",           "SL-01", 56.0,  -4.0, 220_000_000),
    ("NA-C",    "NORTH_AMERICA_CENTRAL",    "SL-02", 41.0, -90.0, 145_000_000),
    ("NA-W",    "NORTH_AMERICA_WEST",       "SL-03", 38.0,-118.0, 110_000_000),
    ("LATAM-N", "CARIBBEAN_ANDES",          "SL-04", 10.0, -74.0, 130_000_000),
    ("LATAM-S", "SOUTHERN_CONE",            "SL-05",-26.0, -58.0, 125_000_000),
    ("EU-C",    "CENTRAL_EUROPE",           "SL-06", 48.0,  11.0, 155_000_000),
    ("EU-E",    "EASTERN_EUROPE",           "SL-07", 52.0,  28.0, 115_000_000),
    ("MENA",    "MIDDLE_EAST_NORTH_AFRICA", "SL-08", 27.0,  30.0, 165_000_000),
    ("AFR-S",   "SUB_SAHARAN_AFRICA",       "SL-09", -4.0,  22.0, 240_000_000),
    ("ASIA-S",  "SOUTH_ASIA",               "SL-10", 22.0,  79.0, 345_000_000),
    ("ASIA-E",  "EAST_ASIA",                "SL-11", 34.0, 116.0, 285_000_000),
    ("APAC",    "OCEANIA_PACIFIC",          "SL-12",-22.0, 142.0,  65_000_000),
]
# Sum of target recipients = 2,100,000,000 (~2.1B global rollup)

# 195 ISO-2 countries mapped to the 12 regions
COUNTRIES_BY_REGION = {
    "NA-E": [
        ("GB","United Kingdom",54.0,-2.0),("IE","Ireland",53.3,-8.0),("IS","Iceland",64.9,-18.5),
        ("NO","Norway",60.5,8.5),("SE","Sweden",60.1,18.6),("DK","Denmark",56.0,10.0),
        ("FI","Finland",62.0,25.7),("NL","Netherlands",52.1,5.3),("BE","Belgium",50.8,4.5),
        ("LU","Luxembourg",49.8,6.1),("FR","France",46.6,2.2),("ES","Spain",40.4,-3.7),
        ("PT","Portugal",39.4,-8.2),("AD","Andorra",42.5,1.5),("MC","Monaco",43.7,7.4),
        
    ],
    "NA-C": [
        ("US","United States",39.8,-98.5),("CA","Canada",56.1,-106.3),("MX","Mexico",23.6,-102.5),
        ("BZ","Belize",17.2,-88.5),("GT","Guatemala",15.8,-90.2),("HN","Honduras",15.2,-86.2),
        ("SV","El Salvador",13.8,-88.9),("NI","Nicaragua",12.9,-85.2),("CR","Costa Rica",9.7,-83.8),
        ("PA","Panama",8.5,-80.8),
    ],
    "NA-W": [
        ("BS","Bahamas",25.0,-77.4),("BB","Barbados",13.2,-59.5),("AG","Antigua and Barbuda",17.1,-61.8),
        ("DM","Dominica",15.4,-61.4),("GD","Grenada",12.1,-61.7),("KN","Saint Kitts and Nevis",17.3,-62.7),
        ("LC","Saint Lucia",13.9,-61.0),("VC","Saint Vincent",13.2,-61.2),("TT","Trinidad and Tobago",10.7,-61.2),
        ("JM","Jamaica",18.1,-77.3),("HT","Haiti",19.0,-72.3),("DO","Dominican Republic",18.7,-70.2),
        ("CU","Cuba",21.5,-77.8),
    ],
    "LATAM-N": [
        ("CO","Colombia",4.6,-74.3),("VE","Venezuela",6.4,-66.6),("GY","Guyana",4.9,-58.9),
        ("SR","Suriname",3.9,-56.0),("EC","Ecuador",-1.8,-78.2),("PE","Peru",-9.2,-75.0),
        ("BO","Bolivia",-16.3,-63.6),
    ],
    "LATAM-S": [
        ("BR","Brazil",-14.2,-51.9),("PY","Paraguay",-23.4,-58.4),("UY","Uruguay",-32.5,-55.8),
        ("AR","Argentina",-38.4,-63.6),("CL","Chile",-35.7,-71.5),
    ],
    "EU-C": [
        ("DE","Germany",51.2,10.4),("AT","Austria",47.5,14.5),("CH","Switzerland",46.8,8.2),
        ("LI","Liechtenstein",47.2,9.6),("IT","Italy",41.9,12.6),("SM","San Marino",43.9,12.5),
        ("VA","Vatican City",41.9,12.5),("MT","Malta",35.9,14.4),("CZ","Czechia",49.8,15.5),
        ("SK","Slovakia",48.7,19.7),("HU","Hungary",47.2,19.5),("SI","Slovenia",46.2,14.9),
        ("HR","Croatia",45.1,15.2),("BA","Bosnia and Herzegovina",43.9,17.7),("RS","Serbia",44.0,21.0),
        ("ME","Montenegro",42.7,19.4),("AL","Albania",41.2,20.2),("MK","North Macedonia",41.6,21.7),
        ("GR","Greece",39.1,21.8),("CY","Cyprus",35.1,33.4),
    ],
    "EU-E": [
        ("PL","Poland",51.9,19.1),("LT","Lithuania",55.2,23.9),("LV","Latvia",56.9,24.6),
        ("EE","Estonia",58.6,25.0),("RO","Romania",45.9,24.9),("BG","Bulgaria",42.7,25.5),
        ("MD","Moldova",47.4,28.4),("UA","Ukraine",48.4,31.2),("BY","Belarus",53.7,27.9),
        ("RU","Russia",61.5,105.3),("GE","Georgia",42.3,43.4),("AM","Armenia",40.1,45.0),
        ("AZ","Azerbaijan",40.1,47.6),("KZ","Kazakhstan",48.0,66.9),("UZ","Uzbekistan",41.4,64.6),
        ("TM","Turkmenistan",38.9,59.6),("KG","Kyrgyzstan",41.2,74.8),("TJ","Tajikistan",38.9,71.3),
    ],
    "MENA": [
        ("MA","Morocco",31.8,-7.1),("DZ","Algeria",28.0,1.7),("TN","Tunisia",33.9,9.5),
        ("LY","Libya",26.3,17.2),("EG","Egypt",26.8,30.8),("TR","Turkiye",38.9,35.2),
        ("SY","Syria",34.8,39.0),("LB","Lebanon",33.9,35.9),("JO","Jordan",30.6,36.2),
        ("IL","Israel",31.0,34.9),("PS","Palestine",31.9,35.2),("IQ","Iraq",33.2,43.7),
        ("KW","Kuwait",29.3,47.5),("SA","Saudi Arabia",23.9,45.1),("BH","Bahrain",26.0,50.5),
        ("QA","Qatar",25.4,51.2),("AE","United Arab Emirates",23.4,53.8),("OM","Oman",21.5,55.9),
        ("YE","Yemen",15.6,48.5),("IR","Iran",32.4,53.7),
    ],
    "AFR-S": [
        ("MR","Mauritania",21.0,-10.9),("ML","Mali",17.6,-4.0),("NE","Niger",17.6,8.1),
        ("TD","Chad",15.5,18.7),("SD","Sudan",12.9,30.2),("SS","South Sudan",6.9,31.3),
        ("ER","Eritrea",15.2,39.8),("DJ","Djibouti",11.8,42.6),("ET","Ethiopia",9.1,40.5),
        ("SO","Somalia",5.2,46.2),("SN","Senegal",14.5,-14.5),("GM","Gambia",13.4,-15.3),
        ("GW","Guinea-Bissau",11.8,-15.2),("GN","Guinea",9.9,-9.7),("SL","Sierra Leone",8.5,-11.8),
        ("LR","Liberia",6.4,-9.4),("CI","Cote d'Ivoire",7.5,-5.5),("BF","Burkina Faso",12.2,-1.6),
        ("GH","Ghana",7.9,-1.0),("TG","Togo",8.6,0.8),("BJ","Benin",9.3,2.3),
        ("NG","Nigeria",9.1,8.7),("CM","Cameroon",7.4,12.4),("CF","Central African Republic",6.6,20.9),
        ("GQ","Equatorial Guinea",1.7,10.3),("GA","Gabon",-0.8,11.6),("CG","Republic of Congo",-0.2,15.8),
        ("CD","DR Congo",-4.0,21.8),("UG","Uganda",1.4,32.3),("KE","Kenya",-0.0,37.9),
        ("RW","Rwanda",-1.9,29.9),("BI","Burundi",-3.4,29.9),("TZ","Tanzania",-6.4,34.9),
        ("AO","Angola",-11.2,17.9),("ZM","Zambia",-13.1,27.8),("MW","Malawi",-13.3,34.3),
        ("MZ","Mozambique",-18.7,35.5),("ZW","Zimbabwe",-19.0,29.2),("BW","Botswana",-22.3,24.7),
        ("NA","Namibia",-22.9,18.5),("ZA","South Africa",-30.6,22.9),("LS","Lesotho",-29.6,28.2),
        ("SZ","Eswatini",-26.5,31.5),("MG","Madagascar",-18.8,46.9),("MU","Mauritius",-20.3,57.6),
        ("SC","Seychelles",-4.7,55.5),("KM","Comoros",-11.6,43.3),("CV","Cabo Verde",16.5,-23.0),
        ("ST","Sao Tome and Principe",0.2,6.6),
    ],
    "ASIA-S": [
        ("AF","Afghanistan",33.9,67.7),("PK","Pakistan",30.4,69.3),("IN","India",20.6,78.9),
        ("NP","Nepal",28.4,84.1),("BT","Bhutan",27.5,90.4),("BD","Bangladesh",23.7,90.4),
        ("LK","Sri Lanka",7.9,80.8),("MV","Maldives",3.2,73.2),("MM","Myanmar",21.9,95.9),
    ],
    "ASIA-E": [
        ("CN","China",35.9,104.2),("MN","Mongolia",46.9,103.8),("KP","North Korea",40.3,127.5),
        ("KR","South Korea",35.9,127.8),("JP","Japan",36.2,138.3),
        ("VN","Vietnam",14.1,108.3),("LA","Laos",19.9,102.5),("KH","Cambodia",12.6,105.0),
        ("TH","Thailand",15.9,100.9),("MY","Malaysia",4.2,101.9),("SG","Singapore",1.4,103.8),
        ("BN","Brunei",4.5,114.7),("ID","Indonesia",-0.8,113.9),("PH","Philippines",12.9,121.8),
        ("TL","Timor-Leste",-8.9,125.7),
    ],
    "APAC": [
        ("AU","Australia",-25.3,133.8),("NZ","New Zealand",-40.9,174.9),("PG","Papua New Guinea",-6.3,143.9),
        ("SB","Solomon Islands",-9.6,160.2),("VU","Vanuatu",-15.4,166.9),("FJ","Fiji",-17.7,178.1),
        ("WS","Samoa",-13.8,-172.1),("TO","Tonga",-21.2,-175.2),("KI","Kiribati",-3.4,-168.7),
        ("TV","Tuvalu",-7.1,177.6),("NR","Nauru",-0.5,166.9),("MH","Marshall Islands",7.1,171.2),
        ("FM","Micronesia",7.4,150.6),("PW","Palau",7.5,134.6),
    ],
}

ALL_COUNTRIES = []
for reg, sg, sleigh, rlat, rlon, target in REGIONS:
    for cc, cname, clat, clon in COUNTRIES_BY_REGION[reg]:
        ALL_COUNTRIES.append((cc, cname, reg, sg, sleigh, clat, clon))
assert len(ALL_COUNTRIES) == 195, f"Expected 195 countries, got {len(ALL_COUNTRIES)}"

print(f"Countries verified: {len(ALL_COUNTRIES)} across {len(REGIONS)} regions")

# 1. Source 5: global_delivery_sectors (5,000 rows, SUM(recipient_count) == 2,100,000,000)
CACHE_TS = dt.datetime(2026, 12, 23, 18, 0, 0)
SNAP_ID = "SNAP-2026-12-23-01"
sectors = []
# Allocate sector counts per region summing to 5,000
reg_sector_counts = {
    "NA-E": 500, "NA-C": 420, "NA-W": 320, "LATAM-N": 340, "LATAM-S": 330,
    "EU-C": 450, "EU-E": 350, "MENA": 380, "AFR-S": 540, "ASIA-S": 560,
    "ASIA-E": 510, "APAC": 300,
}
assert sum(reg_sector_counts.values()) == 5000

# Featured Northern Europe blizzard sectors inside NA-E (NORTH_ATLANTIC)
FEATURED_BLIZZARD = {
    "NA-0412": ("Bergen-Oslo North Sea Corridor", "NO", 60.39, 5.32),
    "NA-0413": ("Stockholm-Gothenburg Baltic Corridor", "SE", 59.33, 18.07),
    "NA-0414": ("Copenhagen-Hamburg Skagerrak Corridor", "DK", 55.68, 12.57),
}

sec_idx_by_reg = {}
seq = 0
for reg, sg, sleigh, rlat, rlon, target_pop in REGIONS:
    n_sec = reg_sector_counts[reg]
    ctrs = COUNTRIES_BY_REGION[reg]
    weights = [R.uniform(0.5, 1.8) for _ in range(n_sec)]
    wsum = sum(weights)
    pops = [max(5000, int(round(target_pop * w / wsum))) for w in weights]
    pops[-1] += target_pop - sum(pops)
    prefix = "NA" if reg == "NA-E" else reg.replace("-", "")[:4]
    reg_list = []
    for i in range(n_sec):
        seq += 1
        sid = f"{prefix}-{i+1:04d}"
        if sid in FEATURED_BLIZZARD:
            sname, cc, lat, lon = FEATURED_BLIZZARD[sid]
        else:
            cc, cname, clat, clon = ctrs[i % len(ctrs)]
            lat = round(max(-85.0, min(85.0, clat + R.uniform(-3.5, 3.5))), 4)
            lon = round(max(-179.5, min(179.5, clon + R.uniform(-4.5, 4.5))), 4)
            sname = f"{cname} Zone {(i // len(ctrs)) + 1:02d}"
        rc = pops[i]
        hh_est = max(1000, int(rc / R.uniform(2.3, 3.0)))
        win_start = dt.datetime(2026, 12, 24, (i * 24 // n_sec) % 24, 0, 0)
        win_end = win_start + dt.timedelta(hours=2)
        row = {
            "sector_id": sid, "sector_name": sname, "sector_group": sg,
            "region_code": reg, "country_code": cc, "centroid_lat": lat, "centroid_lon": lon,
            "recipient_count": rc, "households_est": hh_est, "sleigh_id": sleigh,
            "planned_sequence": i + 1, "window_start_utc": win_start, "window_end_utc": win_end,
            "cache_built_ts": CACHE_TS, "snapshot_id": SNAP_ID,
        }
        sectors.append(row)
        reg_list.append(row)
    sec_idx_by_reg[reg] = reg_list

pq.write_table(
    pa.Table.from_pylist(sectors, schema=pa.schema([
        ("sector_id", pa.string()), ("sector_name", pa.string()), ("sector_group", pa.string()),
        ("region_code", pa.string()), ("country_code", pa.string()),
        ("centroid_lat", pa.float64()), ("centroid_lon", pa.float64()),
        ("recipient_count", pa.int64()), ("households_est", pa.int64()),
        ("sleigh_id", pa.string()), ("planned_sequence", pa.int32()),
        ("window_start_utc", pa.timestamp("us")), ("window_end_utc", pa.timestamp("us")),
        ("cache_built_ts", pa.timestamp("us")), ("snapshot_id", pa.string()),
    ])),
    os.path.join(RC_DIR, "global_delivery_sectors.parquet"),
    compression="snappy",
)
print(f"global_delivery_sectors.parquet: {len(sectors)} rows, SUM(recipient_count)={sum(s['recipient_count'] for s in sectors):,}")

# 2. Source 1: Workshop ERP (PostgreSQL 16)
WORKSHOPS = ["WS-NP01", "WS-NP02", "WS-NP03", "WS-NP04", "WS-NP05"]
CATEGORIES = ["Plush", "Puzzles", "Bikes", "Books", "Electronics", "Wooden Toys", "Art Kits", "Board Games", "Trains", "Dolls"]
AGE_BANDS = ["0-2", "3-5", "6-8", "9-12", "13+"]
TOY_ADJ = ["Polar", "Frosty", "Starlight", "Tinsel", "Glacier", "Aurora", "Velvet", "Clockwork", "Cedar", "Snowbell", "Solstice", "Comet"]
TOY_NOUN = ["Express Train", "Teddy Bear", "Balance Bike", "Logic Cube", "Telescope", "Storybook", "Snowglobe", "Robotics Kit", "Sled", "Craft Box", "Guitar", "Drone"]

skus = []
for i in range(1, 2401):
    cat = CATEGORIES[(i - 1) % len(CATEGORIES)]
    skus.append((
        f"SKU-{i:06d}",
        f"{TOY_ADJ[i % len(TOY_ADJ)]} {TOY_NOUN[(i // 3) % len(TOY_NOUN)]} #{i % 97 + 1}",
        cat,
        AGE_BANDS[i % len(AGE_BANDS)],
        round(R.uniform(0.18, 6.40), 3),
    ))

with open(os.path.join(OUT, "toy_inventory.csv"), "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["sku_id","workshop_id","toy_name","toy_category","age_band","units_on_hand","units_reserved","units_target","unit_weight_kg","reorder_point","last_updated"])
    n_inv = 0
    for sku_id, tname, cat, age, wt in skus:
        for ws in WORKSHOPS:
            target = R.randint(400, 2600)
            on_hand = int(target * R.uniform(0.65, 1.12))
            reserved = min(on_hand, int(on_hand * R.uniform(0.35, 0.85)))
            reorder = int(target * 0.25)
            lu = (dt.datetime(2026, 12, 23, 12, 0, 0) - dt.timedelta(minutes=R.randint(0, 720))).strftime("%Y-%m-%d %H:%M:%S")
            w.writerow([sku_id, ws, tname, cat, age, on_hand, reserved, target, f"{wt:.3f}", reorder, lu])
            n_inv += 1
print(f"toy_inventory.csv: {n_inv} rows")

ELF_FIRST = "Alabaster Barnaby Clover Dandelion Evergreen Figgy Ginger Holly Ivy Juniper Kringle Linden Maple Nutmeg Oliver Pepper Quince Rowan Sage Thistle Umber Vesper Willow Yarrow".split()
ELF_LAST = "Bellsong Candycane Driftwood Frostleaf Gingersnap Hearthglow Icicle Jingletoe Mintspark Pinebough Ribbonwrap Snowdrift Starweaver Sugarplum Tinselwright Wintermint".split()
LINES = [f"LN-{i:02d}" for i in range(1, 13)]

with open(os.path.join(OUT, "elf_shifts.csv"), "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["shift_id","elf_id","elf_name","workshop_id","line_id","shift_date","shift_start","shift_hours","units_built","defect_units","shift_status"])
    sid_n = 0
    for e in range(1, 4001):
        eid = f"ELF-{e:05d}"
        ename = f"{ELF_FIRST[e % len(ELF_FIRST)]} {ELF_LAST[(e // 7) % len(ELF_LAST)]}"
        ws = WORKSHOPS[e % len(WORKSHOPS)]
        line = LINES[e % len(LINES)]
        for d in range(15):
            sid_n += 1
            sdate = dt.date(2026, 12, 9) + dt.timedelta(days=d)
            shour = (e % 3) * 8
            sstart = dt.datetime.combine(sdate, dt.time(shour, 0))
            if d < 14:
                status = "OFF_SICK" if R.random() < 0.03 else "COMPLETE"
            else:
                status = R.choices(["ON_SHIFT", "SCHEDULED", "COMPLETE", "OFF_SICK"], weights=[55, 25, 16, 4])[0]
            hrs = 0.0 if status == "OFF_SICK" else R.choice([8.0, 8.0, 8.5, 9.0])
            built = 0 if status in ("OFF_SICK", "SCHEDULED") else R.randint(45, 165)
            defects = 0 if built == 0 else R.randint(0, max(1, built // 40))
            w.writerow([f"SH-{sid_n:07d}", eid, ename, ws, line, sdate.isoformat(), sstart.strftime("%Y-%m-%d %H:%M:%S"), f"{hrs:.1f}", built, defects, status])
print(f"elf_shifts.csv: {sid_n} rows")

BLOCK_REASONS = ["Out of wheels", "Paint cure backlog", "Battery pack shortage", "Ribbon spool jam", "Quality hold"]
REG_CODES = [r[0] for r in REGIONS]
with open(os.path.join(OUT, "build_queues.csv"), "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["queue_id","workshop_id","line_id","sku_id","region_code","units_queued","units_completed","priority","due_by","queue_status","blocked_reason"])
    for q in range(1, 40001):
        ws = WORKSHOPS[q % len(WORKSHOPS)]
        line = LINES[q % len(LINES)]
        sku_id = skus[R.randrange(len(skus))][0]
        reg = REG_CODES[q % len(REG_CODES)]
        uq = R.randint(80, 900)
        # Ensure LN-03 in WS-NP01 has clear "Out of wheels" bottlenecks for Pip's story
        if ws == "WS-NP01" and line == "LN-03" and q % 3 == 0:
            st = "BLOCKED"
            reason = "Out of wheels"
            uc = int(uq * R.uniform(0.1, 0.4))
            prio = 1
        else:
            st = R.choices(["DONE", "BUILDING", "QUEUED", "BLOCKED"], weights=[48, 28, 18, 6])[0]
            reason = R.choice(BLOCK_REASONS) if st == "BLOCKED" else ""
            uc = uq if st == "DONE" else (0 if st == "QUEUED" else int(uq * R.uniform(0.2, 0.85)))
            prio = R.choices([1, 2, 3, 4], weights=[20, 35, 30, 15])[0]
        due = (dt.datetime(2026, 12, 24, 6, 0, 0) + dt.timedelta(hours=R.randint(-12, 16))).strftime("%Y-%m-%d %H:%M:%S")
        w.writerow([f"BQ-{q:07d}", ws, line, sku_id, reg, uq, uc, prio, due, st, reason])
print("build_queues.csv: 40000 rows")

# 3. Source 2: Regional Post Offices (MySQL 8.4)
hubs = []
hubs_by_reg = {r[0]: [] for r in REGIONS}
# Ensure every one of 195 countries gets at least 1 hub, total 1,200 hubs
for i in range(1200):
    cc, cname, reg, sg, _sl, clat, clon = ALL_COUNTRIES[i % len(ALL_COUNTRIES)]
    hid = f"HUB-{cc}-{i+1:04d}"
    hname = f"{cname} Central Sorting Post #{(i // len(ALL_COUNTRIES)) + 1}"
    lat = round(max(-85.0, min(85.0, clat + R.uniform(-2.0, 2.0))), 4)
    lon = round(max(-179.5, min(179.5, clon + R.uniform(-2.5, 2.5))), 4)
    rec = R.randint(1500, 95000)
    cap = R.randint(1200, 18000)
    st = R.choices(["OPEN", "STRAINED", "CLOSED_WEATHER"], weights=[78, 18, 4])[0]
    backlog = R.randint(50, 2500) if st == "OPEN" else R.randint(3000, 28000)
    row = (hid, hname, cc, cname, reg, sg, lat, lon, rec, backlog, cap, st)
    hubs.append(row)
    hubs_by_reg[reg].append(hid)

with open(os.path.join(OUT, "regional_mail_hubs.csv"), "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["hub_id","hub_name","country_code","country_name","region_code","sector_group","latitude","longitude","letters_received_today","backlog_letters","sorting_capacity_per_hr","hub_status"])
    w.writerows(hubs)
print(f"regional_mail_hubs.csv: {len(hubs)} rows")

# 4. Source 3 (recipient_behaviour, 250k across 4 Parquet files) + Source 5 (route_waypoints, 252k) + Source 2 (wish_list_intake, 320k)
R_FIRST = "Amelia Arthur Beatrice Callum Clara Daniel Eleanor Felix Freya George Hannah Henry Isla Jack Leo Lily Lucas Maya Noah Oliver Poppy Ruby Samuel Sophia Theo Violet William Zara".split()
R_LAST = "Anderson Bennett Brooks Campbell Carter Collins Davies Edwards Evans Foster Green Hall Harris Hughes Jackson Jenkins Kelly King Lewis Martin Mitchell Morgan Morris Parker Price Roberts Robinson Shaw Taylor Thomas Turner Walker White Wright Young".split()
STREETS = ["Maple Lane", "Cedar Crescent", "Oakwood Road", "Pineview Terrace", "Willow Way", "Birch Street", "Elm Avenue", "Chestnut Close", "Snowdrop Walk", "Harbour Road", "Station Road", "High Street"]
NICE_NOTES = [
    "Helped neighbour shovel snow and shared mittens at school",
    "Left extra carrots for Dasher and finished all homework early",
    "Donated outgrown winter coat to the community shelter",
    "Read bedtime stories to younger sibling every evening",
    "Organised classroom charity toy drive without being asked",
    "Practised piano daily and helped bake gingerbread for grandparents",
]
NAUGHTY_NOTES = [
    "Hid sister's snow boots twice and blamed the family dog",
    "Ate half the Advent calendar chocolates on December 4th",
    "Refused to tidy bedroom and launched indoor snowball ambush",
    "Swapped salt for sugar in dad's morning cocoa",
]
REVIEWERS = [f"ELF-{i:05d}" for i in range(1, 121)]
CHIMNEY_STATUSES = ["CLEAR", "NARROW", "BLOCKED", "DOOR_ENTRY"]

# Allocate 250,000 households across regions (exact 25,000 in NORTH_ATLANTIC / NA-E)
hh_per_reg = {
    "NA-E": 25000, "NA-C": 21000, "NA-W": 16000, "LATAM-N": 17000, "LATAM-S": 16500,
    "EU-C": 22500, "EU-E": 17500, "MENA": 19000, "AFR-S": 27000, "ASIA-S": 28000,
    "ASIA-E": 25500, "APAC": 15000,
}
assert sum(hh_per_reg.values()) == 250000

nn_schema = pa.schema([
    ("household_id", pa.string()), ("recipient_name", pa.string()), ("contact_email", pa.string()),
    ("street_address", pa.string()), ("country_code", pa.string()), ("region_code", pa.string()),
    ("sector_id", pa.string()), ("sector_group", pa.string()), ("children_count", pa.int32()),
    ("nice_score", pa.float64()), ("naughty_flag", pa.bool_()), ("behaviour_notes", pa.string()),
    ("last_reviewed_ts", pa.timestamp("us")), ("reviewer_elf_id", pa.string()), ("synthetic", pa.bool_()),
])

wp_schema = pa.schema([
    ("waypoint_id", pa.string()), ("sector_id", pa.string()), ("household_id", pa.string()),
    ("route_id", pa.string()), ("stop_seq", pa.int32()),
    ("lat", pa.float64()), ("lon", pa.float64()),
    ("chimney_clearance_cm", pa.int32()), ("chimney_status", pa.string()),
    ("payload_kg", pa.float64()), ("eta_utc", pa.timestamp("us")),
    ("cache_built_ts", pa.timestamp("us")), ("snapshot_id", pa.string()),
])

wp_cols = {k: [] for k in wp_schema.names}
hh_reg_map = []  # store (hh_id, reg) for wish_list_intake
featured_hh = [] # households in NA-0412/0413/0414 for ALT-B routes

hh_num = 0
part_size = 62500
part_idx = 1
nn_cols = {k: [] for k in nn_schema.names}

def flush_nn(pidx):
    pq.write_table(pa.Table.from_pydict(nn_cols, schema=nn_schema), os.path.join(NN_DIR, f"recipient_behaviour_part{pidx}.parquet"), compression="snappy")
    for k in nn_cols:
        nn_cols[k].clear()

base_rev_ts = dt.datetime(2026, 12, 20, 8, 0, 0)
for reg, sg, _sl, _rlat, _rlon, _tp in REGIONS:
    sec_list = sec_idx_by_reg[reg]
    n_hh = hh_per_reg[reg]
    n_sec = len(sec_list)
    for i in range(n_hh):
        hh_num += 1
        hh_id = f"HH-{hh_num:06d}"
        sec = sec_list[i % n_sec]
        fn = R_FIRST[hh_num % len(R_FIRST)]
        ln = R_LAST[(hh_num // 5) % len(R_LAST)]
        rname = f"{fn} {ln}"
        email = f"{fn.lower()}.{ln.lower()}.{hh_num}@northpole.synthetic"
        addr = f"{(hh_num * 17) % 980 + 10} {STREETS[hh_num % len(STREETS)]}"
        kids = R.choices([1, 2, 3, 4], weights=[38, 38, 17, 7])[0]
        is_naughty = R.random() < 0.08
        score = round(R.uniform(8.0, 34.5) if is_naughty else R.uniform(58.0, 99.8), 1)
        note = NAUGHTY_NOTES[hh_num % len(NAUGHTY_NOTES)] if is_naughty else NICE_NOTES[hh_num % len(NICE_NOTES)]
        rev_ts = base_rev_ts + dt.timedelta(minutes=(hh_num * 3) % 4320)

        nn_cols["household_id"].append(hh_id)
        nn_cols["recipient_name"].append(rname)
        nn_cols["contact_email"].append(email)
        nn_cols["street_address"].append(addr)
        nn_cols["country_code"].append(sec["country_code"])
        nn_cols["region_code"].append(reg)
        nn_cols["sector_id"].append(sec["sector_id"])
        nn_cols["sector_group"].append(sg)
        nn_cols["children_count"].append(kids)
        nn_cols["nice_score"].append(score)
        nn_cols["naughty_flag"].append(is_naughty)
        nn_cols["behaviour_notes"].append(note)
        nn_cols["last_reviewed_ts"].append(rev_ts)
        nn_cols["reviewer_elf_id"].append(REVIEWERS[hh_num % len(REVIEWERS)])
        nn_cols["synthetic"].append(True)

        if len(nn_cols["household_id"]) == part_size:
            flush_nn(part_idx)
            part_idx += 1

        # Primary waypoint
        cst = R.choices(CHIMNEY_STATUSES, weights=[76, 14, 4, 6])[0]
        clr = R.randint(80, 140) if cst == "CLEAR" else (R.randint(45, 72) if cst == "NARROW" else (R.randint(15, 35) if cst == "BLOCKED" else 0))
        plat = round(sec["centroid_lat"] + R.uniform(-0.35, 0.35), 4)
        plon = round(sec["centroid_lon"] + R.uniform(-0.45, 0.45), 4)
        pkg = round(kids * R.uniform(0.9, 2.8), 2)
        eta = sec["window_start_utc"] + dt.timedelta(seconds=(i * 17) % 7200)

        wp_cols["waypoint_id"].append(f"WP-{hh_num:06d}")
        wp_cols["sector_id"].append(sec["sector_id"])
        wp_cols["household_id"].append(hh_id)
        wp_cols["route_id"].append("PRIMARY")
        wp_cols["stop_seq"].append((i // n_sec) + 1)
        wp_cols["lat"].append(plat)
        wp_cols["lon"].append(plon)
        wp_cols["chimney_clearance_cm"].append(clr)
        wp_cols["chimney_status"].append(cst)
        wp_cols["payload_kg"].append(pkg)
        wp_cols["eta_utc"].append(eta)
        wp_cols["cache_built_ts"].append(CACHE_TS)
        wp_cols["snapshot_id"].append(SNAP_ID)

        hh_reg_map.append((hh_id, reg))
        if sec["sector_id"] in FEATURED_BLIZZARD or (sg == "NORTH_ATLANTIC" and len(featured_hh) < 2000):
            featured_hh.append((hh_id, sec["sector_id"], plat, plon, pkg, eta))

# Add 2,000 ALT-B alternate route stops (prioritising NA-0412, NA-0413, NA-0414 and NORTH_ATLANTIC)
featured_hh.sort(key=lambda x: (0 if x[1] in FEATURED_BLIZZARD else 1, x[1]))
for idx, (hh_id, sid, plat, plon, pkg, eta) in enumerate(featured_hh[:2000], 1):
    wp_cols["waypoint_id"].append(f"WP-ALT-{idx:04d}")
    wp_cols["sector_id"].append(sid)
    wp_cols["household_id"].append(hh_id)
    wp_cols["route_id"].append("ALT-B")
    wp_cols["stop_seq"].append(idx)
    wp_cols["lat"].append(round(plat + 0.12, 4))
    wp_cols["lon"].append(round(plon - 0.18, 4))
    wp_cols["chimney_clearance_cm"].append(R.randint(85, 135))
    wp_cols["chimney_status"].append("CLEAR")
    wp_cols["payload_kg"].append(pkg)
    wp_cols["eta_utc"].append(eta + dt.timedelta(minutes=14))
    wp_cols["cache_built_ts"].append(CACHE_TS)
    wp_cols["snapshot_id"].append(SNAP_ID)

pq.write_table(pa.Table.from_pydict(wp_cols, schema=wp_schema), os.path.join(RC_DIR, "route_waypoints.parquet"), compression="snappy")
print(f"recipient_behaviour_part1..4.parquet: {hh_num} rows")
print(f"route_waypoints.parquet: {len(wp_cols['waypoint_id'])} rows (250k PRIMARY + 2k ALT-B)")

# 5. wish_list_intake (320,000 rows in MySQL)
CHANNELS = ["LETTER", "EMAIL", "APP"]
WISH_STATUSES = ["FULFILLED", "QUEUED", "MATCHED", "RECEIVED", "UNMATCHED"]
base_wish_ts = dt.datetime(2026, 12, 1, 0, 0, 0)
with open(os.path.join(OUT, "wish_list_intake.csv"), "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["wish_id","household_id","hub_id","sku_id","received_ts","channel","quantity","wish_status"])
    for wi in range(1, 320001):
        hh_id, reg = hh_reg_map[(wi - 1) % 250000]
        hlist = hubs_by_reg[reg]
        hub_id = hlist[wi % len(hlist)]
        sku_id = skus[(wi * 13) % len(skus)][0]
        rts = (base_wish_ts + dt.timedelta(minutes=(wi * 7) % 31680)).strftime("%Y-%m-%d %H:%M:%S")
        ch = CHANNELS[wi % 3] if wi % 5 != 0 else "LETTER"
        qty = 1 if wi % 4 else 2
        wst = R.choices(WISH_STATUSES, weights=[42, 26, 18, 10, 4])[0]
        w.writerow([f"WSH-{wi:07d}", hh_id, hub_id, sku_id, rts, ch, qty, wst])
print("wish_list_intake.csv: 320000 rows")

# 6. Source 4: Kafka baseline JSONL (6,000 sleigh telemetry + 40 weather alerts)
base_tel_ts = dt.datetime(2026, 12, 23, 20, 0, 0)
with open(os.path.join(OUT, "sleigh_telemetry_baseline.jsonl"), "w") as f:
    for i in range(1, 6001):
        reg, sg, sleigh, rlat, rlon, _tp = REGIONS[i % len(REGIONS)]
        sec = sec_idx_by_reg[reg][i % len(sec_idx_by_reg[reg])]
        ev = {
            "event_id": f"TEL-{i:07d}",
            "sleigh_id": sleigh,
            "sector_id": sec["sector_id"],
            "event_ts": (base_tel_ts + dt.timedelta(seconds=i * 2)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "lat": round(sec["centroid_lat"] + R.uniform(-0.8, 0.8), 4),
            "lon": round(sec["centroid_lon"] + R.uniform(-0.8, 0.8), 4),
            "altitude_m": round(R.uniform(1200.0, 3800.0), 1),
            "airspeed_kts": round(R.uniform(185.0, 265.0), 1),
            "payload_kg": round(R.uniform(8500.0, 42000.0), 1),
            "reindeer_fatigue_pct": round(R.uniform(8.0, 44.0), 1),
            "chimney_stops_done": R.randint(120, 4800),
            "synthetic": True,
        }
        f.write(json.dumps(ev) + "\n")
print("sleigh_telemetry_baseline.jsonl: 6000 events")

ALERT_TYPES = ["FOG", "WIND_SHEAR", "ICING", "BLIZZARD"]
with open(os.path.join(OUT, "weather_alerts_baseline.jsonl"), "w") as f:
    for i in range(1, 41):
        reg, sg, _sl, _rlat, _rlon, _tp = REGIONS[i % len(REGIONS)]
        sec = sec_idx_by_reg[reg][i % len(sec_idx_by_reg[reg])]
        # Keep baseline alerts mild (severity 1-3, reroute_required=False) so the live blizzard batch stands out!
        atype = ALERT_TYPES[i % 3]
        sev = R.randint(1, 3)
        ev = {
            "alert_id": f"WX-BASE-{i:04d}",
            "sector_id": sec["sector_id"],
            "sector_group": sg,
            "event_ts": (base_tel_ts + dt.timedelta(minutes=i * 3)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "alert_type": atype,
            "severity": sev,
            "wind_kts": round(R.uniform(15.0, 38.0), 1),
            "visibility_m": round(R.uniform(1200.0, 4500.0), 0),
            "reroute_required": False,
            "synthetic": True,
        }
        f.write(json.dumps(ev) + "\n")
print("weather_alerts_baseline.jsonl: 40 alerts")
print("Done! All synthetic North Pole seed files generated.")
