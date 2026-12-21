#!/usr/bin/env python3
"""Initialize or validate stack/.env from stack/.env.example (stdlib-only Python 3.10+).

Generates strong local demo passwords for container services and demo personas,
optionally imports ZETARIS_ADMIN_EMAIL / ZETARIS_ADMIN_PASSWORD from a local
Zetaris platform .env file (via --zetaris-env or ZETARIS_PLATFORM_ENV), and
never prints secret values or overwrites an existing .env without --force.
"""

from __future__ import annotations

import argparse
import os
import secrets
import string
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DEFAULT_EXAMPLE = ROOT / ".env.example"
DEFAULT_ENV = ROOT / ".env"

ZETARIS_ADMIN_KEYS = ("ZETARIS_ADMIN_EMAIL", "ZETARIS_ADMIN_PASSWORD")
AUTO_GENERATE_KEYS = {
    "NP_Z_SANTA_PASSWORD",
    "NP_Z_MRS_CLAUS_PASSWORD",
    "NP_Z_NAV_ELF_PASSWORD",
    "NP_PG_SUPERPASS",
    "NP_PG_RO_PASSWORD",
    "NP_MYSQL_ROOT_PASSWORD",
    "NP_MYSQL_RO_PASSWORD",
    "NP_S3_ROOT_PASSWORD",
}


def parse_env_file(path: Path) -> dict[str, str]:
    data: dict[str, str] = {}
    if not path.is_file():
        return data
    for line in path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        data[k.strip()] = v.strip().strip('"').strip("'")
    return data


def generate_local_password(length: int = 20) -> str:
    alphabet = string.ascii_letters + string.digits
    return "Np!" + "".join(secrets.choice(alphabet) for _ in range(length))


def resolve_zetaris_env_path(cli_path: str | None, existing: dict[str, str]) -> Path | None:
    candidates = [
        cli_path,
        os.environ.get("ZETARIS_PLATFORM_ENV"),
        existing.get("ZETARIS_PLATFORM_ENV"),
    ]
    for raw in candidates:
        if raw and raw.strip() and raw.strip() != "REPLACE_ME":
            p = Path(os.path.expanduser(raw.strip()))
            return p
    return None


def check_env(env_path: Path, example_path: Path) -> int:
    if not env_path.is_file():
        print(f"FAIL: {env_path} does not exist. Run: python3 init_env.py")
        return 1
    expected = parse_env_file(example_path)
    actual = parse_env_file(env_path)
    missing = [k for k in expected if k not in actual]
    placeholders = [k for k, v in actual.items() if v.strip() == "REPLACE_ME"]

    if not missing and not placeholders:
        print(f"OK: {env_path} has all {len(expected)} keys set with no REPLACE_ME placeholders.")
        return 0

    if missing:
        print(f"WARN: Missing keys in {env_path}: {', '.join(missing)}")
    if placeholders:
        print(f"WARN: Unreplaced REPLACE_ME values in {env_path}: {', '.join(placeholders)}")
    return 1


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        description="Safely generate or validate stack/.env from stack/.env.example (never prints secret values).",
    )
    p.add_argument(
        "--env-file",
        type=Path,
        default=DEFAULT_ENV,
        help=f"Target .env file path (default: {DEFAULT_ENV.name})",
    )
    p.add_argument(
        "--example-file",
        type=Path,
        default=DEFAULT_EXAMPLE,
        help=f"Template .env.example path (default: {DEFAULT_EXAMPLE.name})",
    )
    p.add_argument(
        "--zetaris-env",
        type=str,
        default=None,
        help="Optional path to your local Zetaris platform .env file to import admin credentials.",
    )
    p.add_argument(
        "--force",
        action="store_true",
        help="Overwrite an existing .env file (preserves non-REPLACE_ME values unless replaced).",
    )
    p.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview which keys would be populated without writing .env.",
    )
    p.add_argument(
        "--check",
        action="store_true",
        help="Validate an existing .env for missing keys or unreplaced REPLACE_ME placeholders.",
    )
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    env_path: Path = args.env_file.resolve()
    example_path: Path = args.example_file.resolve()

    if not example_path.is_file():
        print(f"ERROR: Template file not found: {example_path}", file=sys.stderr)
        return 2

    if args.check:
        return check_env(env_path, example_path)

    if env_path.exists() and not args.force and not args.dry_run:
        print(
            f"Refusing to overwrite existing {env_path} without --force.\n"
            "  - Run with --check to validate your existing .env\n"
            "  - Run with --force to refresh/fill missing keys in .env"
        )
        return 0

    existing = parse_env_file(env_path) if env_path.is_file() else {}
    z_env_path = resolve_zetaris_env_path(args.zetaris_env, existing)
    z_env: dict[str, str] = {}
    if z_env_path is not None:
        if z_env_path.is_file():
            z_env = parse_env_file(z_env_path)
            print(f"Detected ZETARIS_PLATFORM_ENV: {z_env_path}")
        else:
            print(f"WARN: ZETARIS_PLATFORM_ENV path not found: {z_env_path}")

    out_lines: list[str] = []
    generated_keys: list[str] = []
    imported_keys: list[str] = []
    kept_keys: list[str] = []
    unresolved_keys: list[str] = []

    for raw_line in example_path.read_text(encoding="utf-8").splitlines(keepends=True):
        s = raw_line.strip()
        if not s or s.startswith("#") or "=" not in s:
            out_lines.append(raw_line)
            continue
        k, default_val = s.split("=", 1)
        k = k.strip()
        default_val = default_val.strip()

        cur = existing.get(k, "").strip()
        env_override = os.environ.get(k, "").strip()

        if k == "ZETARIS_PLATFORM_ENV" and z_env_path is not None:
            val = str(z_env_path)
            imported_keys.append(k)
        elif cur and cur != "REPLACE_ME":
            val = cur
            kept_keys.append(k)
        elif k in ZETARIS_ADMIN_KEYS and env_override and env_override != "REPLACE_ME":
            val = env_override
            imported_keys.append(k)
        elif k in ZETARIS_ADMIN_KEYS and z_env.get(k):
            val = z_env[k]
            imported_keys.append(k)
        elif default_val == "REPLACE_ME" and k in AUTO_GENERATE_KEYS:
            val = generate_local_password()
            generated_keys.append(k)
        elif default_val == "REPLACE_ME":
            val = "REPLACE_ME"
            unresolved_keys.append(k)
        else:
            val = default_val

        out_lines.append(f"{k}={val}\n")

    if args.dry_run:
        print(f"[dry-run] Would write {env_path} from {example_path} (values hidden):")
        print(f"  - Generated local demo passwords ({len(generated_keys)}): {', '.join(generated_keys) or 'none'}")
        print(f"  - Imported from env / ZETARIS_PLATFORM_ENV ({len(imported_keys)}): {', '.join(imported_keys) or 'none'}")
        print(f"  - Preserved existing values ({len(kept_keys)}): {len(kept_keys)} keys")
        if unresolved_keys:
            print(f"  - Still REPLACE_ME ({len(unresolved_keys)}): {', '.join(unresolved_keys)}")
        return 0

    env_path.write_text("".join(out_lines), encoding="utf-8")
    try:
        os.chmod(env_path, 0o600)
    except OSError:
        pass

    print(f"Wrote {env_path} (mode 0600, values hidden)")
    print(f"  - Generated local demo passwords: {len(generated_keys)} keys")
    if imported_keys:
        print(f"  - Imported Zetaris settings: {', '.join(imported_keys)}")
    if unresolved_keys:
        print(
            f"  - Action needed: set {', '.join(unresolved_keys)} in {env_path.name} "
            "(or rerun with --zetaris-env /path/to/zetaris-platform/.env --force)"
        )
    print(
        "\nNext steps:\n"
        "  1. python3 preflight.py            # Verify Python, Docker, free ports, and optional Zetaris\n"
        "  2. docker compose up -d            # Start PostgreSQL, MySQL, RustFS S3, and Kafka\n"
        "  3. python3 seed/gen_data.py        # Generate deterministic synthetic demo datasets\n"
        "  4. bash seed.sh                    # Load all 5 demo sources\n"
        "  5. python3 zetaris/z.py -f zetaris/10_register_db_sources.sql"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
