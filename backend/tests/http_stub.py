"""Tiny recording HTTP server for unit tests (stdlib only).

    stub = HttpStub().start()
    stub.respond(200, {"ok": True})          # default answer
    stub.queue(404, {"error": "..."})        # one-off answers, used first, in order
    ... code under test calls stub.url + "/path" ...
    stub.requests  -> [Request(method, path, headers, body), ...]
    stub.stop()
"""

import json
import threading
import time
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


@dataclass
class Request:
    method: str
    path: str
    headers: dict
    body: bytes

    def json(self):
        return json.loads(self.body)


class HttpStub:
    def __init__(self):
        self.requests = []
        self._default = (200, b"{}", 0)
        self._queue = []
        self._lock = threading.Lock()
        self._server = ThreadingHTTPServer(("127.0.0.1", 0), self._handler())
        host, port = self._server.server_address
        self.url = f"http://{host}:{port}"

    @staticmethod
    def _encode(body):
        if isinstance(body, bytes):
            return body
        if isinstance(body, str):
            return body.encode()
        return json.dumps(body).encode()

    def respond(self, status, body=None, delay=0):
        self._default = (status, self._encode(body if body is not None else {}), delay)
        return self

    def queue(self, status, body=None, delay=0):
        with self._lock:
            self._queue.append((status, self._encode(body if body is not None else {}), delay))
        return self

    def start(self):
        threading.Thread(target=self._server.serve_forever, daemon=True).start()
        return self

    def stop(self):
        self._server.shutdown()
        self._server.server_close()

    def _next(self):
        with self._lock:
            return self._queue.pop(0) if self._queue else self._default

    def _handler(self):
        stub = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, fmt, *args):
                return

            def _handle(self):
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length) if length else b""
                stub.requests.append(Request(self.command, self.path, dict(self.headers), body))
                status, data, delay = stub._next()
                if delay:
                    time.sleep(delay)
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(data)

            do_GET = do_POST = do_PUT = do_DELETE = do_HEAD = _handle

        return Handler
