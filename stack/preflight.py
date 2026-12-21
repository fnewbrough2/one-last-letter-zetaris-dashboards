#!/usr/bin/env python3
"""Preflight environment checker for the Zetaris North Pole Dashboards stack.

Stdlib-only Python 3.10+. Verifies Python version, Docker & Docker Compose v2,
required local ports, .env configuration, and optional Zetaris connectivity
(zetaris_default Docker network and localhost:3000), with clear OS-specific
remediation steps for Linux, macOS, and Windows WSL2.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

STACK_DIR = Path(__file__).resolve().parent
DEFAULT_ENV_FILE = STACK_DIR / ".env"

REQUIRED_PORTS: list[tuple[int, str]] = [
    (8500, "One Last Letter Master Dashboard"),
    (8510, "North Pole Command Centre Dashboard"),
    (8528, "Companion Dashboard (:8528)"),
    (8529, "Companion Dashboard (:8529)"),
    (8540, "Companion Dashboard (:8540)"),
    (25432, "PostgreSQL 16 (Workshop ERP)"),
    (23306, "MySQL 8.4 (Regional Post Offices)"),
    (29000, "RustFS S3 API (Parquet Lake)"),
    (29092, "Kafka 3.9.1 External Listener"),
]


def detect_os_family() -> str:
    sys_name = platform.system().lower()
    if sys_name == "darwin":
        return "macos"
    if sys_name == "windows":
        return "windows-wsl2"
    if sys_name == "linux":
        try:
            rel = Path("/proc/version").read_text(encoding="utf-8", errors="ignore").lower()
            if "microsoft" in rel or "wsl" in rel:
                return "windows-wsl2"
        except OSError:
            pass
        return "linux"
    return sys_name


def parse_env_file(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def run_cmd(cmd: list[str], timeout: int = 8) -> tuple[int, str, str]:
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return proc.returncode, proc.stdout.strip(), proc.stderr.strip()
    except FileNotFoundError:
        return 127, "", f"Command not found: {cmd[0]}"
    except subprocess.TimeoutExpired:
        return 124, "", f"Timed out after {timeout}s: {' '.join(cmd)}"
    except OSError as exc:
        return 1, "", str(exc)


def identify_port_owner(port: int) -> str | None:
    if shutil.which("lsof"):
        rc, out, _ = run_cmd(["lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN"], timeout=4)
        if rc == 0 and out:
            lines = out.splitlines()
            if len(lines) > 1:
                parts = lines[1].split()
                if len(parts) >= 2:
                    return f"{parts[0]} (PID {parts[1]})"
    if shutil.which("ss"):
        rc, out, _ = run_cmd(["ss", "-tlnp", f"sport = :{port}"], timeout=4)
        if rc == 0 and out:
            lines = out.splitlines()
            if len(lines) > 1:
                return lines[1].strip()[:100]
    return None


def check_port_free(port: int, bind_addr: str = "127.0.0.1") -> tuple[bool, str]:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.4)
        if probe.connect_ex((bind_addr, port)) == 0:
            owner = identify_port_owner(port)
            detail = f"in use on {bind_addr}:{port}"
            if owner:
                detail += f" by {owner}"
            return False, detail
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as srv:
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            srv.bind((bind_addr, port))
            return True, f"free on {bind_addr}:{port}"
        except OSError as exc:
            owner = identify_port_owner(port)
            detail = f"cannot bind {bind_addr}:{port} ({exc.strerror or exc})"
            if owner:
                detail += f" — {owner}"
            return False, detail


def check_python() -> dict[str, Any]:
    ver = sys.version_info
    ok = (ver.major, ver.minor) >= (3, 10)
    return {
        "name": "python",
        "required": True,
        "status": "pass" if ok else "fail",
        "detail": f"Python {ver.major}.{ver.minor}.{ver.micro} ({sys.executable})",
        "remediation": None if ok else "Install Python 3.10 or newer.",
    }


def check_docker(skip_docker: bool) -> list[dict[str, Any]]:
    if skip_docker:
        return [
            {
                "name": "docker",
                "required": False,
                "status": "skipped",
                "detail": "Skipped via --skip-docker",
                "remediation": None,
            }
        ]

    checks: list[dict[str, Any]] = []
    docker_bin = shutil.which("docker")
    if not docker_bin:
        checks.append({
            "name": "docker_cli",
            "required": True,
            "status": "fail",
            "detail": "docker CLI not found in PATH",
            "remediation": "Install Docker Engine / Docker Desktop and ensure docker is on PATH.",
        })
        return checks

    rc, out, err = run_cmd(["docker", "--version"])
    checks.append({
        "name": "docker_cli",
        "required": True,
        "status": "pass" if rc == 0 else "fail",
        "detail": out if rc == 0 else (err or "docker --version failed"),
        "remediation": None if rc == 0 else "Verify your Docker installation.",
    })

    rc_c, out_c, err_c = run_cmd(["docker", "compose", "version"])
    checks.append({
        "name": "docker_compose_v2",
        "required": True,
        "status": "pass" if rc_c == 0 else "fail",
        "detail": out_c if rc_c == 0 else (err_c or "docker compose (v2) unavailable"),
        "remediation": None if rc_c == 0 else "Install the Docker Compose v2 plugin (docker compose version).",
    })

    rc_i, out_i, err_i = run_cmd(["docker", "info", "--format", "{{.ServerVersion}}"])
    checks.append({
        "name": "docker_daemon",
        "required": True,
        "status": "pass" if rc_i == 0 else "fail",
        "detail": f"Docker daemon reachable (server {out_i})" if rc_i == 0 else (err_i or "Docker daemon unreachable"),
        "remediation": None if rc_i == 0 else "Start Docker Desktop or the dockerd service and verify socket permissions.",
    })
    return checks


def check_ports(bind_addr: str) -> dict[str, Any]:
    port_results: list[dict[str, Any]] = []
    busy: list[str] = []
    for port, label in REQUIRED_PORTS:
        free, detail = check_port_free(port, bind_addr=bind_addr)
        port_results.append({
            "port": port,
            "service": label,
            "free": free,
            "detail": detail,
        })
        if not free:
            busy.append(f"{port} ({label}: {detail})")

    ok = len(busy) == 0
    return {
        "name": "ports",
        "required": True,
        "status": "pass" if ok else "fail",
        "detail": (
            f"All {len(REQUIRED_PORTS)} required ports are free on {bind_addr}"
            if ok
            else f"{len(busy)} port conflict(s): " + "; ".join(busy)
        ),
        "ports": port_results,
        "remediation": (
            None
            if ok
            else "Stop the conflicting process or override NP_*_PUBLISH_PORT in stack/.env before starting the stack."
        ),
    }


def check_env_file(env_path: Path) -> dict[str, Any]:
    if not env_path.is_file():
        return {
            "name": "env_file",
            "required": False,
            "status": "warn",
            "detail": f"{env_path} not found yet",
            "remediation": "Run: python3 stack/init_env.py to generate stack/.env from stack/.env.example.",
        }
    vals = parse_env_file(env_path)
    unreplaced = [k for k, v in vals.items() if v.strip() == "REPLACE_ME"]
    if unreplaced:
        return {
            "name": "env_file",
            "required": False,
            "status": "warn",
            "detail": f"{env_path.name} exists, but {len(unreplaced)} key(s) still set to REPLACE_ME: {', '.join(unreplaced)}",
            "remediation": "Set remaining REPLACE_ME values in stack/.env (or pass --zetaris-env to python3 stack/init_env.py --force).",
        }
    return {
        "name": "env_file",
        "required": False,
        "status": "pass",
        "detail": f"{env_path.name} present with {len(vals)} keys and 0 REPLACE_ME placeholders",
        "remediation": None,
    }


def check_optional_zetaris(env: dict[str, str], skip_docker: bool) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    net_name = env.get("ZETARIS_DOCKER_NETWORK") or os.environ.get("ZETARIS_DOCKER_NETWORK") or "zetaris_default"
    z_url = (env.get("ZETARIS_URL") or os.environ.get("ZETARIS_URL") or "http://localhost:3000").rstrip("/")

    if skip_docker or not shutil.which("docker"):
        results.append({
            "name": "zetaris_docker_network",
            "required": False,
            "status": "info",
            "detail": f"Skipped Docker network check for '{net_name}'",
            "remediation": None,
        })
    else:
        rc, _, _ = run_cmd(["docker", "network", "inspect", net_name], timeout=5)
        if rc == 0:
            results.append({
                "name": "zetaris_docker_network",
                "required": False,
                "status": "pass",
                "detail": f"Docker network '{net_name}' exists (ready for docker compose up -d)",
                "remediation": None,
            })
        else:
            results.append({
                "name": "zetaris_docker_network",
                "required": False,
                "status": "info",
                "detail": f"Optional Docker network '{net_name}' not found yet (start Zetaris first, or create with: docker network create {net_name})",
                "remediation": f"Start your local Zetaris stack so '{net_name}' exists, or run: docker network create {net_name}",
            })

    req = urllib.request.Request(z_url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=2.5) as resp:
            results.append({
                "name": "zetaris_endpoint",
                "required": False,
                "status": "pass",
                "detail": f"Zetaris reachable at {z_url} (HTTP {resp.status})",
                "remediation": None,
            })
    except urllib.error.HTTPError as exc:
        results.append({
            "name": "zetaris_endpoint",
            "required": False,
            "status": "pass",
            "detail": f"Zetaris responding at {z_url} (HTTP {exc.code})",
            "remediation": None,
        })
    except Exception:
        results.append({
            "name": "zetaris_endpoint",
            "required": False,
            "status": "info",
            "detail": f"Optional Zetaris endpoint {z_url} is not reachable yet (normal if you have not started Zetaris yet)",
            "remediation": (
                f"Start your local Zetaris instance on {z_url} when ready to register the 5 sources, "
                "query in place via Query Director across 88 connectors, and activate the Unified Semantic Layer."
            ),
        })
    return results


REMEDIATION_GUIDE: dict[str, list[str]] = {
    "linux": [
        "Docker & Compose v2: install docker-ce + docker-compose-plugin, then run: sudo systemctl enable --now docker",
        "Non-root Docker access: sudo usermod -aG docker $USER && newgrp docker",
        "Python 3.10+: sudo apt-get update && sudo apt-get install -y python3 python3-venv",
        "Inspect port conflicts: ss -tulpn | grep -E '8500|8510|8528|8529|8540|25432|23306|29000|29092'",
    ],
    "macos": [
        "Docker & Compose v2: install Docker Desktop, OrbStack, or Colima and confirm it is running in the menu bar",
        "Python 3.10+: brew install python@3.12",
        "Inspect port conflicts: lsof -nP -iTCP:<PORT> -sTCP:LISTEN",
        "Memory tip: allocate at least 4 GB RAM (8 GB+ if running Zetaris locally alongside the 4 demo containers)",
    ],
    "windows-wsl2": [
        "Docker Desktop: enable Settings -> General -> 'Use the WSL 2 based engine' and Resources -> WSL Integration for your Ubuntu distro",
        "Filesystem tip: clone and run this repo inside your WSL2 Linux home directory (not /mnt/c) for fast Docker bind mounts",
        "Python 3.10+ in WSL2: sudo apt-get update && sudo apt-get install -y python3 python3-venv",
        "Inspect port conflicts: ss -tulpn (in WSL2) or netstat -ano | findstr <PORT> (in Windows PowerShell)",
    ],
}


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="Preflight check for the Zetaris North Pole Dashboards local stack (stdlib-only Python 3.10+).",
    )
    p.add_argument("--json", action="store_true", help="Output machine-readable JSON diagnostics.")
    p.add_argument(
        "--strict",
        action="store_true",
        help="Treat warnings (such as missing .env or REPLACE_ME placeholders) as failures.",
    )
    p.add_argument(
        "--skip-docker",
        action="store_true",
        help="Skip Docker CLI, Compose v2, daemon, and zetaris_default network checks.",
    )
    p.add_argument(
        "--env-file",
        type=Path,
        default=DEFAULT_ENV_FILE,
        help=f"Path to .env file to validate (default: {DEFAULT_ENV_FILE.name}).",
    )
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    os_family = detect_os_family()
    env_path = args.env_file.resolve()
    env = parse_env_file(env_path)
    bind_addr = env.get("NP_BIND_ADDR") or os.environ.get("NP_BIND_ADDR") or "127.0.0.1"

    checks: list[dict[str, Any]] = [
        check_python(),
        *check_docker(args.skip_docker),
        check_ports(bind_addr),
        check_env_file(env_path),
        *check_optional_zetaris(env, args.skip_docker),
    ]

    required_failures = [c for c in checks if c["required"] and c["status"] == "fail"]
    warnings = [c for c in checks if c["status"] == "warn"]
    ok = (len(required_failures) == 0) and (not args.strict or len(warnings) == 0)

    report = {
        "ok": ok,
        "strict": args.strict,
        "os": os_family,
        "platform": platform.platform(),
        "required_failures": len(required_failures),
        "warnings": len(warnings),
        "checks": checks,
        "remediation_by_os": REMEDIATION_GUIDE,
    }

    if args.json:
        print(json.dumps(report, indent=2))
        return 0 if ok else 1

    print(f"Zetaris North Pole Dashboards — Stack Preflight ({os_family})")
    print("=" * 68)
    tag_map = {"pass": "PASS", "fail": "FAIL", "warn": "WARN", "info": "INFO", "skipped": "SKIP"}
    for c in checks:
        tag = tag_map.get(c["status"], c["status"].upper())
        scope = "required" if c["required"] else "optional"
        print(f"[{tag:4s}] ({scope:8s}) {c['name']}: {c['detail']}")
        if c.get("remediation") and c["status"] in ("fail", "warn", "info"):
            print(f"       -> {c['remediation']}")

    print("\nOS-Specific Remediation Reference:")
    for label, key in (("Linux", "linux"), ("macOS", "macos"), ("Windows WSL2", "windows-wsl2")):
        marker = " (detected)" if key == os_family else ""
        print(f"  {label}{marker}:")
        for tip in REMEDIATION_GUIDE[key]:
            print(f"    - {tip}")

    print("-" * 68)
    summary = "READY" if ok else "ACTION REQUIRED"
    print(f"Summary: {summary} | required_failures={len(required_failures)} | warnings={len(warnings)}")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
