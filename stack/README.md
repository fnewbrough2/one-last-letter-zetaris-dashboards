# North Pole Local Multi-Source & Zetaris Wiring Stack

This directory contains the zero-cost local data sources (**PostgreSQL**, **MySQL**, **RustFS S3 Parquet**, and **Apache Kafka**) plus the SQL and Python scripts that wire them into **Zetaris** with a governed **Unified Semantic Layer** and role-based personas.

> **Root `.env` vs `stack/.env`**
> - **Root `.env`** (copied from `.env.example` at the repository root) configures the **dashboard servers**: `DASHBOARD_MODE`, dashboard ports (`8500`, `8510`, `8528`, `8529`, `8540`), and `ZETARIS_URL`.
> - **`stack/.env`** (generated from `stack/.env.example`) configures the **local Docker data sources and Zetaris wiring credentials** (PostgreSQL, MySQL, RustFS S3, Kafka, and Zetaris admin/persona accounts).

---

## 1. Run Preflight Checks

From the repository root, verify Python 3.10+, Docker Compose v2, free ports, and environment readiness:

```bash
python3 stack/preflight.py
```

Add `--strict` once Zetaris (`http://localhost:3000`) is running to require live Zetaris reachability as well.

---

## 2. Generate `stack/.env`

Generate local demo passwords automatically (written with `0600` permissions; never prints secrets):

```bash
python3 stack/init_env.py
```

If you installed Zetaris locally via `zetaris/getting-started`, you can import your Zetaris admin credentials in the same step:

```bash
python3 stack/init_env.py --zetaris-env /path/to/zetaris-platform/.env
```

Verify all keys are populated:

```bash
python3 stack/init_env.py --check
```

---

## 3. Start the Local Data Sources

Launch PostgreSQL (`:25432`), MySQL (`:23306`), RustFS S3 (`:29000` / console `:29001`), and Apache Kafka (`:29092`):

```bash
docker compose -f stack/docker-compose.yml up -d
```

---

## 4. Generate & Load Synthetic Seed Data

Generate the deterministic synthetic North Pole datasets (`stack/seed/out/`) and load all four source systems (idempotent):

```bash
python3 stack/seed/gen_data.py
./stack/seed.sh
```

You can also re-seed a single source with `./stack/seed.sh pg`, `mysql`, `s3`, or `kafka`.

---

## 5. Register Sources & Deploy the Unified Semantic Layer in Zetaris

Make sure your local Zetaris instance is running (see [docs/ZETARIS-INSTALL-OPTIONS.md](../docs/ZETARIS-INSTALL-OPTIONS.md)), then run the wiring scripts in order from the repository root:

```bash
python3 stack/zetaris/z.py stack/zetaris/10_register_db_sources.sql
python3 stack/zetaris/z.py stack/zetaris/20_register_s3_and_kafka.sql
python3 stack/zetaris/z.py stack/zetaris/25_unified_semantic_layer.sql
python3 stack/zetaris/40_personas_policies.py
python3 stack/zetaris/50_verify_all.py
```

What each step does:
- `10_register_db_sources.sql` — Registers PostgreSQL (`workshop_erp`) and MySQL (`regional_post`) to be queried in place.
- `20_register_s3_and_kafka.sql` — Registers RustFS S3 Parquet tables and Apache Kafka streaming topics.
- `25_unified_semantic_layer.sql` — Builds and activates the governed Unified Semantic Layer views across all five sources.
- `40_personas_policies.py` — Creates the North Pole personas (`NP_SANTA_CLAUS`, `NP_MRS_CLAUS_OPS`, `NP_SLEIGH_NAV_ELF`) and column/row governance policies.
- `50_verify_all.py` — Runs end-to-end verification across sources, semantic views, and persona masking.

---

## 6. Fire a Live Kafka Blizzard Event

With the dashboards running in live mode (`./start-dashboards.sh`), publish a live Northern Europe blizzard batch (12 weather alerts + 600 sleigh telemetry events) into Apache Kafka:

```bash
python3 stack/scripts/fire_blizzard.py
```

Watch the Storm Telemetry Console (`:8540`), 3D Observatory Globe (`:8528`), and Command Centre (`:8510`) reflect the live storm surge.

---

## 7. Stop Cleanly (Without Wiping Data)

Stop the local source containers while preserving seeded volumes:

```bash
docker compose -f stack/docker-compose.yml down
```

> **Warning:** Do **not** pass `-v` (`down -v`) unless you want to erase all seeded PostgreSQL, MySQL, RustFS S3, and Kafka volumes and re-run `./stack/seed.sh`.
