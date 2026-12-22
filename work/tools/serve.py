#!/usr/bin/env python3
"""Multi-threaded static HTTP server for Shenmu PC Web (Python 3.6+ compatible)."""
import argparse
import http.server
import os
import socketserver


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 128


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?", 1)[0] == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        try:
            super().do_GET()
        except (ConnectionResetError, BrokenPipeError):
            pass

    def handle_one_request(self):
        try:
            super().handle_one_request()
        except (ConnectionResetError, BrokenPipeError):
            self.close_connection = True


def main():
    parser = argparse.ArgumentParser(description="Multi-threaded static server for Shenmu Web")
    parser.add_argument("port", nargs="?", type=int, default=18080, help="Port to listen on (default: 18080)")
    parser.add_argument("--bind", "-b", default="0.0.0.0", help="Bind address (default: 0.0.0.0)")
    args = parser.parse_args()

    script_dir = os.path.dirname(os.path.abspath(__file__))
    web_dir = os.path.abspath(os.path.join(script_dir, "..", "web"))
    os.chdir(web_dir)

    server = ThreadedHTTPServer((args.bind, args.port), QuietHandler)
    print(f"Serving {web_dir} on http://{args.bind}:{args.port} (multi-threaded, backlog=128) ...", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
