#!/usr/bin/env python3
"""Run Zetaris SQL & REST calls against local Zetaris 2.4.3.1 (default http://localhost:3000).
Secrets are scrubbed from all output. Supports --as santa|mrs_claus|nav_elf.
"""
import json, os, re, sys, time, uuid
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV_PATH = os.environ.get("NP_ENV_FILE") or os.path.join(ROOT, ".env")
EXISTS = re.compile(r"already (?:exists|registered|granted|activated|present|in use)|duplicate", re.I)

def envfile(path):
    out = {}
    if not path or not os.path.isfile(path):
        return out
    with open(path, encoding="utf-8") as f:
        for line in f:
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            k, v = s.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out

def merged_env():
    m = envfile(ENV_PATH)
    for k, v in os.environ.items():
        if v != "":
            m[k] = v
    m.setdefault("ZETARIS_URL", "http://localhost:3000")
    m.setdefault("NP_SLEIGH_STREAM_TABLE", "sleigh_telemetry_stream")
    m.setdefault("NP_WEATHER_STREAM_TABLE", "weather_alerts_stream")
    # Inside-container Zetaris shared storage directory (not a host user path)
    stream_dir = m.setdefault("NP_STREAM_DATA_DIR", "/home/zetaris/customer-data/shared/northpole").rstrip("/")
    m.setdefault("NP_SLEIGH_STREAM_PATH", f"{stream_dir}/{m['NP_SLEIGH_STREAM_TABLE']}")
    m.setdefault("NP_WEATHER_STREAM_PATH", f"{stream_dir}/{m['NP_WEATHER_STREAM_TABLE']}")
    return m

ENV = merged_env()
BASE = ENV.get("ZETARIS_URL", "http://localhost:3000").rstrip("/")
SECRETS = [v for k, v in ENV.items() if any(s in k.upper() for s in ("PASS", "SECRET", "TOKEN", "ACCESS_KEY")) and v and v != "REPLACE_ME" and len(v) > 3]
tok = None
org = None

def scrub(x):
    s = json.dumps(x, default=str) if not isinstance(x, str) else x
    for v in SECRETS:
        s = s.replace(v, "<redacted>")
    s = re.sub(r"eyJ[\w-]+\.[\w-]+\.[\w-]+", "<jwt>", s)
    return re.sub(r'(?i)(secret\w*|password|accesskey\w*)(\W{1,4})[^\s\'",)]+', r'\1\2<redacted>', s)

def fill(q):
    q = re.sub(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}", lambda m: ENV.get(m.group(1), m.group(0)), q)
    return re.sub(r"\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}", lambda m: ENV.get(m.group(1), m.group(0)), q)

def call(path, body=None, method=None, auth=True, timeout=900):
    m = method or ("POST" if body is not None else "GET")
    h = {"X-Request-ID": str(uuid.uuid4())}
    if body is not None:
        h["Content-Type"] = "application/json"
    if auth:
        h["Authorization"] = "Bearer " + str(tok)
        h["X-Org-ID"] = str(org)
    data = json.dumps(body).encode() if body is not None else None
    try:
        with urlopen(Request(BASE + path, data=data, headers=h, method=m), timeout=timeout) as r:
            t = r.read().decode() or "{}"
            return r.status, (json.loads(t) if t.strip()[:1] in "[{" else t)
    except HTTPError as e:
        t = e.read(4000).decode("utf-8", "replace")
        try:
            t = json.loads(t)
        except Exception:
            pass
        return e.code, t
    except URLError as e:
        return 0, str(e)

def post(path, body, auth=True, timeout=900):
    return call(path, body=body, method="POST", auth=auth, timeout=timeout)

def get(path, auth=True, timeout=120):
    return call(path, body=None, method="GET", auth=auth, timeout=timeout)

def login(email=None, password=None):
    global tok, org
    em = email or ENV.get("ZETARIS_ADMIN_EMAIL")
    pw = password or ENV.get("ZETARIS_ADMIN_PASSWORD")
    c, b = post("/api/auth/login", {"username": em, "password": pw}, auth=False, timeout=60)
    if c != 200 or not isinstance(b, dict):
        raise SystemExit(f"Login failed for {em}: HTTP {c} {scrub(b)[:300]}")
    tok = b.get("idToken") or b.get("token") or (b.get("data") or {}).get("token") or b.get("accessToken")
    user = b.get("user") or (b.get("data") or {}).get("user") or b
    org = user.get("orgId") or user.get("organizationId") or b.get("orgId") or 1
    if not tok:
        raise SystemExit(f"Login succeeded but no token found for {em}")
    return c

def sql(q, limit=200, timeout=900):
    t = time.time()
    c, b = post("/api/proxy/sql-editor/sqls/run-query", {"sql": fill(q), "limit": limit}, timeout=timeout)
    return c, b, round(time.time() - t, 2)

def first_cell(b):
    if isinstance(b, dict) and b.get("data"):
        row = b["data"][0]
        if row:
            return row[0]
    return None

def split_sql(text):
    out = []
    for raw in text.split(";;"):
        notes = "\n".join(l for l in raw.splitlines() if l.strip().startswith("--"))
        lines = [l for l in raw.splitlines() if not l.strip().startswith("--")]
        q = "\n".join(lines).strip()
        if not q:
            continue
        if q.endswith(";") and not q.lstrip().upper().startswith("COMPILE"):
            q = q[:-1].strip()
        out.append((q, notes))
    return out

def run_file(path, ignore_exists=True):
    with open(path, encoding="utf-8") as f:
        pairs = split_sql(f.read())
    rc = 0
    for q, notes in pairs:
        c, b, secs = sql(q)
        shown = scrub(q)[:160].replace("\n", " ")
        ok = c == 200 and not (isinstance(b, str) and b.lower().startswith("error"))
        if not ok and ignore_exists and EXISTS.search(scrub(b)):
            print(f"SKIP (exists) | {shown} | {secs}s")
            continue
        if ok:
            rows = len(b.get("data") or []) if isinstance(b, dict) else 0
            sample = first_cell(b) if rows == 1 and len(b.get("headers") or []) == 1 else f"{rows} rows"
            print(f"OK   ({secs}s) | {shown} -> {sample}")
        else:
            print(f"FAIL (HTTP {c}, {secs}s) | {shown}")
            print("  ", scrub(b)[:400])
            rc = 1
    return rc

if __name__ == "__main__":
    args = sys.argv[1:]
    who = None
    if len(args) >= 2 and args[0] == "--as":
        who = args[1]
        args = args[2:]
    if who == "santa":
        login(ENV["NP_Z_SANTA_EMAIL"], ENV["NP_Z_SANTA_PASSWORD"])
    elif who == "mrs_claus":
        login(ENV["NP_Z_MRS_CLAUS_EMAIL"], ENV["NP_Z_MRS_CLAUS_PASSWORD"])
    elif who == "nav_elf":
        login(ENV["NP_Z_NAV_ELF_EMAIL"], ENV["NP_Z_NAV_ELF_PASSWORD"])
    else:
        login()
    if len(args) >= 2 and args[0] == "-f":
        sys.exit(run_file(args[1]))
    elif args:
        c, b, s = sql(" ".join(args))
        print(f"HTTP {c} ({s}s)")
        print(scrub(b)[:4000])
        sys.exit(0 if c == 200 else 1)
