#!/usr/bin/env python3
"""Order 08 Playable Proof & Read-Only Live Zetaris Bridge Server.

Default port: 8528.
- Static files served from order08/ (100% backward-compatible with rehearsal & prop modes).
- GET /health              -> server health & live-bridge capability status
- GET /api/live-snapshot   -> single read-only Zetaris Lightning + Kafka + S3 Parquet snapshot
- GET /api/live-stream     -> Server-Sent Events (SSE) stream of read-only live snapshots

Strict invariants: Zero edits to :8510. Zero writes to Zetaris or Kafka.
"""

from __future__ import annotations

import argparse
import json
import os
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Dict, Optional
from urllib.parse import parse_qs, urlparse

import live_bridge

ROOT = Path(__file__).resolve().parent


class Order08HTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(
        self,
        server_address,
        handler_cls,
        *,
        snapshot_fn: Optional[Callable[[float], Dict[str, Any]]] = None,
        regional_summary_fn: Optional[Callable[[float], Dict[str, Any]]] = None,
    ):
        super().__init__(server_address, handler_cls)
        self.live_client = live_bridge.ZetarisReadOnlyClient()
        self.snapshot_fn = snapshot_fn
        self.regional_summary_fn = regional_summary_fn


class Order08Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _get_snapshot(self, timeout: float, *, use_cache: bool = True) -> Dict[str, Any]:
        srv: Order08HTTPServer = self.server  # type: ignore[assignment]
        if srv.snapshot_fn is not None:
            return srv.snapshot_fn(timeout)
        return live_bridge.fetch_live_snapshot(client=srv.live_client, timeout=timeout, use_cache=use_cache)

    def _get_regional_summary(self, timeout: float, *, use_cache: bool = True) -> Dict[str, Any]:
        srv: Order08HTTPServer = self.server  # type: ignore[assignment]
        if srv.regional_summary_fn is not None:
            return srv.regional_summary_fn(timeout)
        return live_bridge.fetch_regional_summary(client=srv.live_client, timeout=timeout, use_cache=use_cache)

    def _send_json(self, payload: Dict[str, Any], status: int = 200) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _handle_sse(self, query: Dict[str, list]) -> None:
        try:
            interval = float((query.get("interval") or ["2.0"])[0])
        except ValueError:
            interval = 2.0
        interval = max(0.5, min(interval, 30.0))

        try:
            timeout = float((query.get("timeout") or [str(live_bridge.DEFAULT_TIMEOUT_SECONDS)])[0])
        except ValueError:
            timeout = live_bridge.DEFAULT_TIMEOUT_SECONDS
        timeout = max(1.0, min(timeout, 15.0))

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-store")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        try:
            while True:
                snap = self._get_snapshot(timeout)
                frame = f"event: snapshot\ndata: {json.dumps(snap, ensure_ascii=False)}\n\n".encode("utf-8")
                self.wfile.write(frame)
                self.wfile.flush()
                time.sleep(interval)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            return

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        if path == "/health":
            srv: Order08HTTPServer = self.server  # type: ignore[assignment]
            self._send_json({
                "ok": True,
                "master_url": f"http://localhost:{os.environ.get('MASTER_PORT', '8500')}",
                "order": "08",
                "liveBridge": True,
                "endpoint": srv.live_client.endpoint,
                "persona": live_bridge.VERIFIED_NAV_ROLE,
                "readOnly": True,
                "cacheSeconds": srv.live_client.cache_ttl_seconds,
                "waypointsSource": srv.live_client.env.get("NP_ROUTE_WAYPOINTS_TABLE", live_bridge.DEFAULT_WAYPOINTS_TABLE),
                "regionalSummaryEndpoint": "/api/regional-summary",
            })
            return

        if path == "/api/live-snapshot":
            try:
                timeout = float((query.get("timeout") or [str(live_bridge.DEFAULT_TIMEOUT_SECONDS)])[0])
            except ValueError:
                timeout = live_bridge.DEFAULT_TIMEOUT_SECONDS
            timeout = max(1.0, min(timeout, 15.0))
            nocache = (query.get("nocache") or ["0"])[0] in ("1", "true", "yes")
            snap = self._get_snapshot(timeout, use_cache=not nocache)
            self._send_json(snap, status=200)
            return

        if path == "/api/regional-summary":
            try:
                timeout = float((query.get("timeout") or [str(live_bridge.DEFAULT_TIMEOUT_SECONDS)])[0])
            except ValueError:
                timeout = live_bridge.DEFAULT_TIMEOUT_SECONDS
            timeout = max(1.0, min(timeout, 25.0))
            nocache = (query.get("nocache") or ["0"])[0] in ("1", "true", "yes")
            summary = self._get_regional_summary(timeout, use_cache=not nocache)
            self._send_json(summary, status=200)
            return

        if path == "/api/live-stream":
            self._handle_sse(query)
            return

        super().do_GET()

    def log_message(self, fmt, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description="Order 08 Playable Proof & Read-Only Live Zetaris Bridge")
    parser.add_argument("--port", type=int, default=int(os.environ.get("ORDER08_PORT", "8528")))
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()
    srv = Order08HTTPServer((args.host, args.port), Order08Handler)
    print(
        f"Order 08 Playable Proof serving at http://{args.host}:{args.port}/ "
        f"(rehearsal + ?source=live read-only bridge -> {srv.live_client.endpoint})",
        flush=True,
    )
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
