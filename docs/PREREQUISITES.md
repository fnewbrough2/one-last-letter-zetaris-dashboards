# Prerequisites & System Requirements

This repository is designed so anyone can launch the **Rehearsal Preview** with nothing more than Python 3 and Git, and then optionally add Docker to run the **Live Zetaris** data virtualization stack on the same machine.

---

## 1. For Instant Rehearsal Preview (60-Second Start)

| Requirement | Minimum Version | Notes |
|---|---|---|
| **Operating System** | macOS 13+, Windows 10/11 (PowerShell or WSL2), or Linux | Bash launchers (`.sh`) and PowerShell launchers (`.ps1`) are both included |
| **Python** | Python 3.10+ | Uses **pure Python standard library** only—no `pip install` or virtual environment required |
| **Git** | Any recent version | Used to clone the repository |
| **Web Browser** | Chrome, Edge, Firefox, or Safari (WebGL enabled) | WebGL is used by the 3D Observatory Globe (`:8528`) |

---

## 2. Additional Requirements for Live Zetaris Mode

To query live PostgreSQL, MySQL, S3/RustFS Parquet, and Apache Kafka containers through Zetaris locally:

| Resource | Recommended Minimum | Why |
|---|---|---|
| **Docker** | Docker Desktop 4.x or Docker Engine 25+ with Compose v2 | Runs Zetaris plus the 5 local synthetic data-source containers |
| **RAM** | **8 GB** allocated to Docker (12–16 GB ideal) | Spark / Presto query execution plus source containers |
| **CPU** | **4 vCPUs** allocated to Docker | Smooth concurrent multi-source query pushdown |
| **Disk Space** | **15 GB** free | Container images and synthetic Parquet / database volumes |

> **Windows users:** Running Docker Desktop with the **WSL2 backend** (Ubuntu 22.04/24.04) is strongly recommended for the Live Zetaris stack.

---

## 3. Required Local Ports

Every dashboard port can be overridden in `.env` (see `.env.example`) if a port is already occupied on your machine.

| Port | Env Variable | Service | Required For |
|---|---|---|---|
| **8500** | `MASTER_PORT` | North Pole Master Dashboard (Hub) | Rehearsal & Live |
| **8510** | `COMMAND_CENTRE_PORT` | North Pole Command Centre | Rehearsal & Live |
| **8528** | `GLOBE_PORT` | Global Observatory 3D Globe | Rehearsal & Live |
| **8529** | `WORKSHOP_LEDGER_PORT` | Peppermint Workshop & Privacy Ledger | Rehearsal & Live |
| **8540** | `STORM_CONSOLE_PORT` | North Atlantic Storm Telemetry Console | Rehearsal & Live |
| **3000** | `ZETARIS_URL` | Zetaris Web UI & REST Proxy | Live Zetaris only |
| **10000** | — | Zetaris JDBC Interface (optional BI tools) | Live Zetaris only |

---

## 4. Quick Pre-Flight Check

Verify your environment in one command:

```bash
python3 --version && git --version
```

And if you plan to run Live Zetaris:

```bash
docker --version && docker compose version
```
