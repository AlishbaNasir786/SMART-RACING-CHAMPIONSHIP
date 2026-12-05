"""Run a local HTTP service or a worker that reads one JSON request per line."""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import sys

from .api import execute_payload
from .common import ALGORITHMS, NORMALIZATION, PRESETS
from .sessions import race_sessions
from .application import application


MAX_BODY_BYTES = 2_000_000
REQUEST_ERRORS = (ValueError, TypeError, KeyError, OverflowError, RecursionError)


def reject_nonfinite_number(value):
    raise ValueError(f"Nonfinite JSON number {value} is not allowed.")


def decode_json(value):
    return json.loads(value, parse_constant=reject_nonfinite_number)


def encode_json(value):
    return json.dumps(value, allow_nan=False, separators=(",", ":"))


def error_response(error):
    return {
        "error": {
            "code": "invalid_request",
            "message": str(error),
        }
    }


class Handler(BaseHTTPRequestHandler):
    """Translate HTTP requests into calls to the same execute_payload function."""

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def reply(self, status, payload):
        body = encode_json(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def reply_not_found(self):
        self.reply(
            404,
            {
                "error": {
                    "code": "not_found",
                    "message": "Use /health, POST /run or POST /race.",
                }
            },
        )

    def do_GET(self):
        if self.path != "/health":
            self.reply_not_found()
            return

        self.reply(
            200,
            {
                "status": "ok",
                "runtime": "python",
                "races": True,
                "schemaVersion": 2,
                "application": True,
                "algorithms": ALGORITHMS,
                "normalization": NORMALIZATION,
                "presets": PRESETS,
            },
        )

    def do_POST(self):
        if self.path not in ("/run", "/race", "/app"):
            self.reply_not_found()
            return

        try:
            if self.headers.get_content_type() != "application/json":
                raise ValueError("Content-Type must be application/json.")

            body_size = int(self.headers.get("Content-Length", "0"))
            if body_size <= 0 or body_size > MAX_BODY_BYTES:
                raise ValueError("JSON body must contain 1 to 2,000,000 bytes.")

            body = self.rfile.read(body_size)
            request = decode_json(body)
            if not isinstance(request, (dict, list)):
                raise ValueError("Request must be a JSON object or algorithm batch.")
            if self.path == "/race":
                if not isinstance(request, dict):
                    raise ValueError("Race request must be a JSON object.")
                result = application.observe(race_sessions.execute(request))
            elif self.path == '/app':
                if not isinstance(request,dict):raise ValueError('Application request must be an object.')
                result = application.execute(request)
            else:
                result = execute_payload(request)

            # Check serialization before sending a successful HTTP status.
            encode_json(result)
        except REQUEST_ERRORS as error:
            self.reply(400, error_response(error))
            return

        self.reply(200, result)


def serve(port):
    """Bind only to this computer; port zero asks the OS for a free test port."""
    address = ("127.0.0.1", port)
    with ThreadingHTTPServer(address, Handler) as server:
        print(
            f"Python algorithm experiment: http://127.0.0.1:{server.server_port}",
            flush=True,
        )
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

    return 0


def run_json_lines():
    """Keep stdout machine-readable: exactly one JSON response per input line."""
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    had_error = False

    for line in sys.stdin:
        try:
            if len(line.encode("utf-8")) > MAX_BODY_BYTES:
                raise ValueError("JSON line exceeds 2 MB.")

            request = decode_json(line)
            result = execute_payload(request)
            output = encode_json(result)
        except REQUEST_ERRORS as error:
            output = encode_json(error_response(error))
            had_error = True

        print(output, flush=True)

    return 1 if had_error else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["serve", "stdio"], nargs="?", default="stdio")
    parser.add_argument("--port", type=int, default=8765)
    arguments = parser.parse_args()

    if arguments.mode == "serve":
        if not 0 <= arguments.port <= 65535:
            parser.error("port must be between 0 and 65535 (0 selects a free port)")
        return serve(arguments.port)

    return run_json_lines()


if __name__ == "__main__":
    raise SystemExit(main())
