"""Stand-in for the reader's status API (the real reader is not built yet).

    POST /status    -> {"files": [...]} as configured; body {"file_ids": [...]};
                       needs header X-API-Key = MOCK_READER_API_KEY
    POST /_control  -> change behaviour: {"files": [...], "status_code": 200, "raw": null, "delay": 0}
    GET  /_control  -> current behaviour + "calls" + "last_api_key" + "last_body"

Runs as the `mock-reader` service in docker-compose.test.yml and inside unit tests (thread).
Standard library only.
"""

import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DEFAULTS = {"files": [], "status_code": 200, "raw": None, "delay": 0}


class _State:
    def __init__(self, api_key):
        self.api_key = api_key
        self.lock = threading.Lock()
        self.config = dict(DEFAULTS)
        self.calls = 0
        self.last_api_key = None
        self.last_body = None


def _handler(state):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):  # keep test output quiet
            return

        def _send(self, code, body):
            data = body if isinstance(body, bytes) else json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path.startswith("/_control"):
                with state.lock:
                    return self._send(
                        200, {**state.config, "calls": state.calls, "last_api_key": state.last_api_key, "last_body": state.last_body}
                    )
            return self._send(404, {"detail": "not found"})

        def _status(self, body):
            with state.lock:
                state.calls += 1
                state.last_api_key = self.headers.get("X-API-Key")
                state.last_body = body
                config = dict(state.config)
            if config["delay"]:
                time.sleep(config["delay"])
            if self.headers.get("X-API-Key") != state.api_key:
                return self._send(401, {"detail": "bad key"})
            if config["raw"] is not None:
                return self._send(config["status_code"], config["raw"].encode())
            return self._send(config["status_code"], {"files": config["files"]})

        def do_POST(self):
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) or b"{}"
            if self.path.startswith("/status"):
                try:
                    return self._status(json.loads(raw))
                except ValueError:
                    return self._send(400, {"detail": "body must be JSON"})
            if not self.path.startswith("/_control"):
                return self._send(404, {"detail": "not found"})
            body = json.loads(raw)
            with state.lock:
                if body.pop("reset", False):
                    state.config, state.calls, state.last_api_key, state.last_body = dict(DEFAULTS), 0, None, None
                state.config.update({k: v for k, v in body.items() if k in DEFAULTS})
                return self._send(200, state.config)

    return Handler


def make_server(host="127.0.0.1", port=0, api_key="test-reader-key"):
    """A ready-to-run server; `port=0` picks a free port (see server.server_address)."""
    return ThreadingHTTPServer((host, port), _handler(_State(api_key)))


if __name__ == "__main__":
    server = make_server(
        host="0.0.0.0", port=int(os.environ.get("MOCK_READER_PORT", "8080")),
        api_key=os.environ.get("MOCK_READER_API_KEY", "test-reader-key"),
    )
    print(f"mock reader listening on {server.server_address}", flush=True)
    server.serve_forever()
