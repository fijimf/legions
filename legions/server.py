"""A tiny JSON-over-HTTP server for LEGIONS, standard library only.

    GET  /api/scenarios            menu of battles
    GET  /api/rules                troop and terrain tables for the codex
    POST /api/games                {scenario, controllers, difficulty} -> full state
    GET  /api/games/<id>           full state (map, briefing, units)
    POST /api/games/<id>/act       {action} -> {events, state}
    POST /api/games/<id>/ai        one AI activation -> {events, state, done}

Everything else is served from ./static.
"""
from __future__ import annotations

import json
import mimetypes
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Dict
from urllib.parse import urlparse

from . import ai, scenarios
from .game import Game, RuleError
from .rules import TERRAIN, UNIT_TYPES

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, "static")
GAMES: Dict[str, Game] = {}
LOCK = threading.Lock()
MAX_GAMES = 64

# Minimal images (Alpine) ship no system MIME table, so the fonts would
# otherwise go out as application/octet-stream.
mimetypes.add_type("font/woff2", ".woff2")


def _new_game(body: dict) -> Game:
    sc = scenarios.load(body.get("scenario", "cannae"))
    controllers = {s: "human" for s in sc["order"]}
    for side, who in (body.get("controllers") or {}).items():
        if side in controllers and who in ("human", "ai"):
            controllers[side] = who
    diff = body.get("difficulty", "normal")
    if diff not in ("easy", "normal", "hard"):
        diff = "normal"
    g = Game(sc, controllers=controllers, seed=body.get("seed"), difficulty=diff)
    if len(GAMES) >= MAX_GAMES:
        GAMES.pop(next(iter(GAMES)))
    GAMES[g.id] = g
    return g


class Handler(BaseHTTPRequestHandler):
    server_version = "Legions/1.0"

    def log_message(self, fmt, *args):      # keep the console quiet
        pass

    # ---- helpers ----------------------------------------------------------
    def _json(self, obj, status: int = 200) -> None:
        data = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0:
            return {}
        if n > 65536:
            raise ValueError("request too large")
        return json.loads(self.rfile.read(n).decode("utf-8") or "{}")

    def _static(self, path: str) -> None:
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        if rel.startswith("static/"):
            rel = rel[len("static/"):]
        base = os.path.realpath(STATIC)
        full = os.path.realpath(os.path.join(base, rel))
        if not full.startswith(base + os.sep) or not os.path.isfile(full):
            self.send_error(404, "Not found")
            return
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        with open(full, "rb") as fh:
            data = fh.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype + ("; charset=utf-8" if ctype.startswith("text/")
                                                  or ctype.endswith("javascript") else ""))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ---- routes -------------------------------------------------------------
    def do_GET(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/scenarios":
                return self._json({"scenarios": scenarios.catalog()})
            if path == "/api/rules":
                return self._json({"units": UNIT_TYPES, "terrain": TERRAIN})
            if path.startswith("/api/games/"):
                gid = path.split("/")[3]
                with LOCK:
                    g = GAMES.get(gid)
                    if g is None:
                        return self._json({"error": "That battle is no longer in memory."}, 404)
                    return self._json({"state": g.state(full=True)})
            if path.startswith("/api/"):
                return self._json({"error": "Unknown endpoint."}, 404)
            return self._static(path)
        except Exception as exc:                       # pragma: no cover
            return self._json({"error": "Server error: %s" % exc}, 500)

    def do_POST(self):
        path = urlparse(self.path).path
        try:
            body = self._body()
        except (ValueError, json.JSONDecodeError):
            return self._json({"error": "Malformed request."}, 400)
        try:
            with LOCK:
                if path == "/api/games":
                    g = _new_game(body)
                    return self._json({"state": g.state(full=True)})
                parts = path.split("/")
                if len(parts) == 5 and parts[1] == "api" and parts[2] == "games":
                    g = GAMES.get(parts[3])
                    if g is None:
                        return self._json({"error": "That battle is no longer in memory."}, 404)
                    if parts[4] == "act":
                        if g.controllers.get(g.active) != "human":
                            raise RuleError("It is the computer's turn.")
                        events = g.act(body.get("action") or {})
                        return self._json({"events": events, "state": g.state()})
                    if parts[4] == "ai":
                        if g.winner:
                            return self._json({"events": [], "state": g.state(), "done": True})
                        if g.controllers.get(g.active) != "ai":
                            raise RuleError("It is not the computer's turn.")
                        events, done = ai.step(g)
                        return self._json({"events": events, "state": g.state(), "done": done})
            return self._json({"error": "Unknown endpoint."}, 404)
        except RuleError as exc:
            return self._json({"error": str(exc)}, 400)
        except KeyError as exc:
            return self._json({"error": "Missing or unknown value: %s" % exc}, 400)
        except Exception as exc:                       # pragma: no cover
            import traceback
            traceback.print_exc()
            return self._json({"error": "Server error: %s" % exc}, 500)


def serve(host: str = "127.0.0.1", port: int = 8216) -> ThreadingHTTPServer:
    httpd = ThreadingHTTPServer((host, port), Handler)
    httpd.daemon_threads = True
    return httpd
