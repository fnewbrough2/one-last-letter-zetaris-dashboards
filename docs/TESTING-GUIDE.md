# Testing & Verification Guide

Use this guide to verify that all 5 North Pole Observatory dashboards—and, when enabled, your live Zetaris data virtualization stack—are working end to end.

---

## 1. Automated Smoke Test — Rehearsal Mode

Start the dashboards and run `smoke-test.py` in default `rehearsal` mode:

```bash
./start-dashboards.sh
python3 smoke-test.py --mode rehearsal
```

### What `--mode rehearsal` Verifies
1. All **5 HTTP servers** (`:8500`, `:8510`, `:8528`, `:8529`, `:8540`) return `HTTP 200`.
2. Key static assets load cleanly (Observatory background `.webp`, character portraits, and the December-24 snowy polar Earth texture `observatory_gold_polar_v3.webp`).
3. Every `/health` and `/api/*` JSON endpoint returns valid structured data, including:
   - `platform_connectors == 88`
   - `/api/status` and `/api/sql-examples` on Master (`:8500`)
   - `/api/overview`, `/api/governance`, `/api/audit`, `/api/provenance`, and `POST /api/governance/test-raw` on Command Centre (`:8510`)
   - `/api/workshop` and `/api/ledger` on Workshop & Privacy Ledger (`:8529`)
   - `/api/telemetry` on Storm Telemetry Console (`:8540`)
4. Zero terminology drift or stale `86` connector counts appear in HTML or JSON responses.

> **Tip — Testing on Custom Ports:** If ports `8500–8540` are busy, override them without editing any files:
> ```bash
> MASTER_PORT=18500 COMMAND_CENTRE_PORT=18510 GLOBE_PORT=18528 WORKSHOP_LEDGER_PORT=18529 STORM_CONSOLE_PORT=18540 ./start-dashboards.sh
> MASTER_PORT=18500 COMMAND_CENTRE_PORT=18510 GLOBE_PORT=18528 WORKSHOP_LEDGER_PORT=18529 STORM_CONSOLE_PORT=18540 python3 smoke-test.py --mode rehearsal
> ```

---

## 2. Automated Smoke Test — Live Zetaris Mode

Once your local Zetaris stack is running at `http://localhost:3000` and `.env` is configured:

```bash
python3 smoke-test.py --mode live
```

This runs every check above **plus**:
- Verifies `http://localhost:3000` is reachable.
- Executes `stack/zetaris/50_verify_all.py` (when present) to validate all live cross-source queries and governance rules against your running Zetaris instance.

---

## 3. Manual Interactive Walkthrough (Governance & Storm Reroute)

### A. Persona Governance Checks (C1–C8)
Open the **Command Centre** (`http://localhost:8510`) or **Enchanted Privacy Ledger** (`http://localhost:8529/?view=ledger`) and switch between the three personas:

| Check | Persona | Expected Behaviour via Unified Semantic Layer |
|---|---|---|
| **C1** | **Santa Claus** (`NP_SANTA_CLAUS`) | Sees all **12 sector groups**, all **15/15 columns** unmasked, clear `nice_score` and `behaviour_notes`. |
| **C2** | **Santa Claus** | Raw S3/RustFS Parquet access test returns **ALLOWED**. |
| **C3** | **Mrs. Claus** (`NP_MRS_CLAUS_OPS`) | Sees all **12 sector groups** and **15/15 columns**, with `behaviour_notes` **regex-masked** and `nice_score` **denied (`NULL`)**. |
| **C4** | **Mrs. Claus** | Direct raw Parquet test returns **REFUSED (Deny by Default)**. |
| **C5** | **Navigation Elf** (`NP_NAV_ELF`) | Row filter restricts view to **`sector_group = 'NORTH_ATLANTIC'` only** (1/12 groups). |
| **C6** | **Navigation Elf** | `recipient_name` and `street_address` are **regex-masked**; `nice_score` is **denied (`NULL`)**. |
| **C7** | **Navigation Elf** | `naughty_flag`, `behaviour_notes`, and `gifts_count` are **hidden** (**12/15 columns** returned). |
| **C8** | **Navigation Elf** | Direct raw Parquet test returns **REFUSED (Deny by Default)** and logs an audit entry. |

### B. Live Blizzard Trigger & Reroute Test
1. Open the **Command Centre** (`http://localhost:8510`) and click the **Trigger Blizzard** control (or inspect the **Storm Telemetry Console** at `http://localhost:8540`).
2. Confirm North Atlantic alerts escalate to **Severity 5** and the **ALT-B Bypass** corridor engages (North Pole → Iceland → Scotland → Frankfurt).
3. Open **Mrs. Claus's 3D Observatory Globe** (`http://localhost:8528`) and verify the December-24 snowy Arctic Earth loads cleanly with glowing golden constellation arcs and zero broken textures.

### C. Master Dashboard Visual Checklist (`http://localhost:8500`)
- Top status ribbon shows either **REHEARSAL PREVIEW** (amber) or **LIVE ZETARIS** (emerald).
- All 6 character station cards render crisp circular portraits (Mrs. Claus, Santa Claus & Crew, Theo, Marcus, Dana & Flight Ops, Zetaris Explorer).
- Clicking **Inspect Live SQL** opens the slide-over drawer with 4 copy-pasteable Unified Semantic Layer & Query Director SQL examples.
- Clicking any station opens its sub-dashboard, and the **← Master** link brings you right back to `:8500`.
