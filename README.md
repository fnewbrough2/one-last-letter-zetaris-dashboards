# One Last Letter — North Pole Observatory Dashboards (Zetaris Community Edition)

Welcome to the **North Pole Observatory**, the interactive dashboard suite behind ***One Last Letter***—built as a free, runnable gift for hackathon participants, data engineers, and first-time explorers who want to experience **Zetaris data virtualization** hands-on.

In under 60 seconds you can launch all **5 standalone dashboards** (powered by pure Python 3 stdlib with zero external CDN dependencies) and explore every station from the **North Pole Master Dashboard** hub—then connect the exact same dashboards to a **free local Zetaris instance** querying PostgreSQL, MySQL, S3/RustFS Parquet, and Apache Kafka **in place** through **Query Director** and the **Unified Semantic Layer**.

---

## Dashboard Links (Bookmark These!)

Once started, open the **Master Dashboard** first—every character station is one click away:

| Station | Crew Character | URL | What You Can Explore |
|---|---|---|---|
| **Master Hub (Start Here)** | **North Pole Observatory** | **http://localhost:8500** | Live service health bar, mission KPIs, clickable character cards, and an **Inspect the Live SQL** drawer |
| **1. 3D Observatory Globe** | **Mrs. Claus** | http://localhost:8528 | Interactive 3D Crystal Earth Globe (December-24 snowy Arctic Earth), live storm reroute arcs, 12-region rollup |
| **2. Command Centre** | **Santa Claus & Crew** | http://localhost:8510 | Executive KPIs, persona governance switch (Santa / Mrs. Claus / Nav Elf), audit trail, Ask the Elves, blizzard trigger |
| **3. Peppermint Workshop** | **Theo** | http://localhost:8529/?view=workshop | Live Workshop ERP telemetry joining PostgreSQL 16 and MySQL 8.4 in place with push down to sources |
| **4. Enchanted Privacy Ledger** | **Marcus** | http://localhost:8529/?view=ledger | Zero-trust governance: column masking, NULL deny, column hiding, and row-level filters across personas |
| **5. Storm Telemetry Console** | **Dana & Flight Ops** | http://localhost:8540 | Real-time Apache Kafka weather feed & Server-Sent Events (SSE) stream for the Greenland → Scotland corridor |
| **6. Zetaris SQL Workspace** | **Zetaris Explorer** | http://localhost:3000 | Live Zetaris UI (available once your no-cost local Zetaris Docker stack is running) |

---

## 60-Second Instant Preview (No Docker Required)

Every dashboard ships with a clearly badged **Rehearsal Preview** mode (`DASHBOARD_MODE=auto`) so you can clone, launch, and explore the entire North Pole Observatory immediately—even before installing Zetaris.

### macOS / Linux / Windows WSL2
```bash
git clone https://github.com/fnewbrough2/one-last-letter-zetaris-dashboards.git
cd one-last-letter-zetaris-dashboards
./start-dashboards.sh
```

### Windows PowerShell
```powershell
git clone https://github.com/fnewbrough2/one-last-letter-zetaris-dashboards.git
cd one-last-letter-zetaris-dashboards
.\start-dashboards.ps1
```

Open **http://localhost:8500** in your browser. When you are done:
```bash
./stop-dashboards.sh    # or .\stop-dashboards.ps1 on Windows
```

---

## Full Live Zetaris Quickstart (Zero-Cost Local Stack)

Ready to switch from **Rehearsal Preview** to **Live Zetaris** querying real PostgreSQL, MySQL, S3/RustFS Parquet, and Apache Kafka containers in place?

1. Review **[docs/PREREQUISITES.md](docs/PREREQUISITES.md)** (Python 3.10+, Git, Docker Desktop/Engine with 8 GB RAM).
2. Choose any free Zetaris option in **[docs/ZETARIS-INSTALL-OPTIONS.md](docs/ZETARIS-INSTALL-OPTIONS.md)** (recommended: Local Docker Free Evaluation).
3. Copy the environment template and fill in your local Zetaris credentials:
   ```bash
   cp .env.example .env
   ```
4. Start the local data sources and Zetaris wiring inside `stack/` (see [stack/README.md](stack/README.md)), then restart the dashboards:
   ```bash
   ./stop-dashboards.sh && ./start-dashboards.sh
   ```
   As soon as `http://localhost:3000` is reachable, the Master Dashboard (`:8500`) and Command Centre (`:8510`) automatically switch their status badges from **REHEARSAL PREVIEW** to **LIVE ZETARIS**.

---

## Architecture at a Glance

Zetaris acts as the **AI Data Harness**—a governed **data virtualization** layer supporting **88 connectors** across enterprise databases, data lakes, lakehouses, REST APIs, and streaming topics. In this showcase, **5 live synthetic sources** are **queried in place** with **no new pipelines** and **no migration requirement**:

- **PostgreSQL 16** (`NP_WORKSHOP_ERP`) — Toy workshop inventory, elf shifts, and build coverage
- **MySQL 8.4** (`NP_POST_OFFICES`) — Global wish letters and regional post-office demand
- **S3 / RustFS Parquet** (`np_s3_parquet`) — Naughty/Nice records and sleigh route corridors
- **Apache Kafka** (`weather_alerts_stream` & `sleigh_telemetry_stream`) — Real-time North Atlantic storm alerts and sleigh telemetry
- **Query Director** — Automatically routes each query to the best, most cost-efficient engine (Apache Spark + source pushdown) with **push down to sources**
- **Unified Semantic Layer** — Exposes governed SQL views (`north_pole_command_summary`, `sleigh_sector_readiness`, `recipient_delivery_manifest`) enforcing deny-by-default access, regex column masking, NULL deny, column hiding, and row-level filters

Read the full architectural walkthrough and Mermaid diagram in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

---

## Testing & Verification

Run the built-in smoke test suite at any time:

```bash
# Verify all 5 dashboards, API endpoints, static assets, and terminology in Rehearsal Preview
python3 smoke-test.py --mode rehearsal

# Verify live Zetaris connectivity (:3000) and live persona governance checks
python3 smoke-test.py --mode live
```

See **[docs/TESTING-GUIDE.md](docs/TESTING-GUIDE.md)** for the full persona governance checklist (Santa vs. Mrs. Claus vs. Navigation Elf), live blizzard trigger walkthrough, and visual QA steps.

---

## Documentation Directory

- **[docs/PREREQUISITES.md](docs/PREREQUISITES.md)** — OS, Python, Git, Docker specs, and required ports
- **[docs/ZETARIS-INSTALL-OPTIONS.md](docs/ZETARIS-INSTALL-OPTIONS.md)** — Every verified no-cost Zetaris install & evaluation option
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — System diagram, data sources, Query Director, and Unified Semantic Layer
- **[docs/TESTING-GUIDE.md](docs/TESTING-GUIDE.md)** — Rehearsal and Live Zetaris testing procedures
- **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)** — Vendored open-source libraries (CesiumJS, Three.js, Apache ECharts)

---

## License

Released under the **Apache License 2.0** — see [LICENSE](LICENSE). All data in this repository is 100% synthetic Christmas Eve telemetry created for community learning and hackathon exploration.
