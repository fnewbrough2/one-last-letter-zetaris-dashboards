#!/usr/bin/env python3
"""North Pole Special — Part 2 Props HTTP Server (:8529).

Serves Scene 04 (The Peppermint Workshop Gauge) and Scene 05 (The Enchanted Privacy Ledger)
as an isolated read-only stdlib ThreadingHTTPServer, leaving :8510 and :8528 untouched.

Endpoints:
  GET /health
  GET /api/workshop?source=live|rehearsal&category=...
  GET /api/ledger?source=live|rehearsal&role=santa|mrs_claus|nav_elf
  GET / (index.html, styles.css, app.js)
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict

from ledger_adapter import LedgerSessionManager
from workshop_adapter import get_workshop_payload
from zetaris_client import ZetarisReadOnlyClient

HERE = Path(__file__).resolve().parent


def make_handler(client: ZetarisReadOnlyClient, ledger_mgr: LedgerSessionManager):
    class Part2Handler(BaseHTTPRequestHandler):
        server_version = "NorthPolePart2Props/1.0"

        def log_message(self, fmt: str, *args: Any) -> None:
            if os.environ.get("PART2_QUIET", "").strip() == "1":
                return
            super().log_message(fmt, *args)

        def _send_json(self, payload: Dict[str, Any], status: int = 200) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _send_static(self, rel_path: str) -> None:
            clean = rel_path.lstrip("/") or "index.html"
            if clean in ("workshop", "ledger"):
                clean = "index.html"
            target = (HERE / clean).resolve()
            if not str(target).startswith(str(HERE)) or not target.is_file():
                self.send_error(HTTPStatus.NOT_FOUND, "Not found")
                return
            ctype, _ = mimetypes.guess_type(str(target))
            data = target.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", f"{ctype or 'application/octet-stream'}; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)
            path = parsed.path

            if path == "/favicon.ico":
                self.send_response(HTTPStatus.NO_CONTENT)
                self.end_headers()
                return

            if path == "/health":
                self._send_json({
                    "ok": True,
                    "master_url": f"http://localhost:{os.environ.get('MASTER_PORT', '8500')}",
                    "service": "northpole-part2-props",
                    "port": self.server.server_address[1],
                    "views": ["workshop", "ledger"],
                    "read_only": True,
                })
                return

            if path == "/api/workshop":
                source = (qs.get("source") or ["rehearsal"])[0]
                category = (qs.get("category") or ["All"])[0]
                payload = get_workshop_payload(source=source, category=category, client=client)
                self._send_json(payload, status=200 if payload.get("ok") else 503)
                return

            if path == "/api/ledger":
                source = (qs.get("source") or ["rehearsal"])[0]
                role = (qs.get("role") or ["santa"])[0]
                payload = ledger_mgr.get_ledger_payload(source=source, role=role)
                self._send_json(payload, status=200 if payload.get("ok") else 503)
                return

            self._send_static(path)

    return Part2Handler


def create_server(host: str = "127.0.0.1", port: int = 8529) -> ThreadingHTTPServer:
    client = ZetarisReadOnlyClient()
    ledger_mgr = LedgerSessionManager(client=client)
    handler = make_handler(client, ledger_mgr)
    return ThreadingHTTPServer((host, port), handler)


def main() -> None:
    parser = argparse.ArgumentParser(description="North Pole Special Part 2 Props Server (:8529)")
    parser.add_argument("--host", default=os.environ.get("PART2_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PART2_PORT", "8529")))
    args = parser.parse_args()
    srv = create_server(args.host, args.port)
    print(f"[part2-props] Listening on http://{args.host}:{args.port} (read-only)", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
