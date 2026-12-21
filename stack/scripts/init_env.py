#!/usr/bin/env python3
"""Compatibility wrapper that delegates to stack/init_env.py."""

from __future__ import annotations

import sys
from pathlib import Path

STACK_DIR = Path(__file__).resolve().parent.parent
if str(STACK_DIR) not in sys.path:
    sys.path.insert(0, str(STACK_DIR))

import init_env  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(init_env.main(sys.argv[1:]))
