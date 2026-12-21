# Architecture — North Pole Observatory & Zetaris AI Data Harness

This showcase demonstrates how **Zetaris** delivers governed, real-time, **query-in-place** analytics across heterogeneous data sources—without building ETL pipelines or copying data into a centralized warehouse.

---

## System Topology

```mermaid
flowchart TB
    subgraph Users["North Pole Crew & Dashboards (Pure Python 3 Stdlib · Zero External CDNs)"]
        M[":8500 Master Dashboard<br/>Observatory Hub &amp; Live SQL Drawer"]
        G[":8528 3D Observatory Globe<br/>Mrs. Claus · CesiumJS + Three.js"]
        C[":8510 Command Centre<br/>Santa &amp; Crew · Persona Switch &amp; Audit"]
        W[":8529 Workshop &amp; Privacy Ledger<br/>Theo &amp; Marcus · ERP &amp; Governance"]
        S[":8540 Storm Telemetry Console<br/>Dana &amp; Flight Ops · Kafka SSE"]
    end

    subgraph Zetaris["Zetaris AI Data Harness (:3000 REST / :10000 JDBC · 88 Platform Connectors)"]
        GA["1. Governed Access Layer<br/>REST · JDBC · ODBC · MCP (Read-Only)"]
        SEMANTIC["2A. Unified Semantic Layer<br/>north_pole_command_summary<br/>sleigh_sector_readiness<br/>recipient_delivery_manifest<br/>(Deny by Default · Mask · Deny · Hide · Row Filters)"]
        QD["2B. Query Director<br/>Routed to the best, most cost-efficient engine (Apache Spark + source pushdown)<br/>Push Down to Sources"]
    end

    subgraph Sources["3. Five Live Data Sources (Queried in Place · Synthetic Dataset)"]
        PG[("PostgreSQL 16<br/>NP_WORKSHOP_ERP")]
        MY[("MySQL 8.4<br/>NP_POST_OFFICES")]
        S3[("S3 / RustFS Parquet<br/>Naughty/Nice &amp; Routes")]
        K1[["Apache Kafka<br/>weather_alerts_stream"]]
        K2[["Apache Kafka<br/>sleigh_telemetry_stream"]]
    end

    M -. "Health &amp; Links" .-> G & C & W & S
    G & C & W --> GA
    S -. "Live SSE / Kafka" .-> K1
    GA --> SEMANTIC
    SEMANTIC --> QD
    QD -- "Push down to sources" --> PG & MY
    QD -- "Read in place (partition/file pruning)" --> S3
    QD -- "Streaming aggregation" --> K1 & K2
```

---

## Key Architectural Concepts

### 1. Query in Place Across 88 Connectors
Zetaris supports **88 connectors** spanning enterprise relational databases, cloud warehouses, data lakes, lakehouses, REST APIs, and streaming brokers. In this demo, **5 live sources** are queried directly where they live—no nightly warehouse loads and no brittle copy pipelines. (For the ~25%+ of enterprise workloads where materialization is helpful, Zetaris also supports optional caching and Apache Iceberg open table format.)

### 2. Query Director
**Query Director** is Zetaris's continuous routing and optimization engine. It evaluates each incoming SQL query and routes it to the **best, most cost-efficient engine** (**Apache Spark** with source pushdown), pushing eligible filters, projections, joins, and aggregations down to the underlying PostgreSQL and MySQL engines while pruning Parquet files on S3/RustFS.

### 3. Unified Semantic Layer
The **Unified Semantic Layer** exposes clean, reusable business views (`north_pole_command_summary`, `sleigh_sector_readiness`, and `recipient_delivery_manifest`) written in portable SQL. Every dashboard, BI tool, and AI agent queries the exact same governed definitions—so changing a source table never breaks downstream apps.

### 4. Deny-by-Default Governance
Every persona authenticates as its own identity:
- **Direct raw source access is denied by default** for non-admin roles.
- **Column policies** enforce **Regex Masking**, **Deny (`NULL`)**, and **Hide** dynamically per persona.
- **Row-level filters** restrict `NP_NAV_ELF` to `sector_group = 'NORTH_ATLANTIC'` automatically on every query.
- **Full Audit Trail** records every allowed and refused query in Zetaris for real-time inspection in the Command Centre (`:8510`).

### 5. Dual-Mode Standalone Design
To make this repository welcoming for hackathon participants:
- **`rehearsal` mode** (automatic fallback when `DASHBOARD_MODE=auto` and `:3000` is offline) lets anyone launch and interact with all 5 dashboards in 60 seconds with zero Docker setup.
- **`live` mode** activates automatically the moment your local Zetaris stack is running at `http://localhost:3000`, with transparent status badges showing whether each station is in **REHEARSAL PREVIEW** or **LIVE ZETARIS**.
