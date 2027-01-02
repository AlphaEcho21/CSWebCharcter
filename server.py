import json
import os
import sys
from atexit import register
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse


ROOT = os.path.dirname(os.path.abspath(__file__))
NODE_NAMES_PATH = os.path.join(ROOT, "nodeNames.json")
NODE_EXCLUSIONS_PATH = os.path.join(ROOT, "nodeExclusions.json")
NODE_DEPENDENCIES_PATH = os.path.join(ROOT, "nodeDependencies.json")
PID_PATH = os.path.join(ROOT, "server.pid")


def process_is_running(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def acquire_server_lock():
    if os.path.exists(PID_PATH):
        try:
            with open(PID_PATH, encoding="utf-8") as pid_file:
                pid = int(pid_file.read().strip())
        except (OSError, ValueError):
            pid = None

        if pid is not None and process_is_running(pid):
            return False

        try:
            os.remove(PID_PATH)
        except OSError:
            pass

    try:
        pid_file = open(PID_PATH, "x", encoding="utf-8")
    except FileExistsError:
        return False

    pid_file.write(str(os.getpid()))
    pid_file.close()
    register(remove_server_lock)
    return True


def remove_server_lock():
    try:
        os.remove(PID_PATH)
    except OSError:
        pass


class EditorRequestHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        print(f"GET {self.path}", flush=True)
        path = urlparse(self.path).path
        if path == "/":
            path = "/index.html"

        relative_path = path.lstrip("/")
        file_path = os.path.abspath(os.path.join(ROOT, relative_path))
        if os.path.commonpath((ROOT, file_path)) != ROOT or not os.path.isfile(file_path):
            self.send_error(404)
            return

        content_type = "application/json" if file_path.endswith(".json") else None
        if file_path.endswith(".js"):
            content_type = "application/javascript"
        if file_path.endswith(".css"):
            content_type = "text/css"
        if file_path.endswith(".html"):
            content_type = "text/html"

        try:
            with open(file_path, "rb") as source:
                content = source.read()

            self.send_response(200)
            self.send_header("Content-Type", content_type or "application/octet-stream")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)
        except Exception as error:
            print(f"GET error: {error}", flush=True)
            self.send_error(500, str(error))

    def log_message(self, format_string, *args):
        print(f"{self.address_string()} - {format_string % args}", flush=True)

    def do_PUT(self):
        path = urlparse(self.path).path
        if path not in (
            "/nodeNames.json",
            "/nodeExclusions.json",
            "/nodeDependencies.json",
        ):
            self.send_error(404)
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length))

            if path == "/nodeNames.json":
                if not isinstance(payload, list):
                    raise ValueError("Node names must be a JSON array")
                target_path = NODE_NAMES_PATH
            elif path == "/nodeExclusions.json":
                if (
                    not isinstance(payload, list)
                    or not all(isinstance(index, int) and not isinstance(index, bool) for index in payload)
                ):
                    raise ValueError("Node exclusions must be a JSON array of integer indices")
                target_path = NODE_EXCLUSIONS_PATH
            else:
                if (
                    not isinstance(payload, list)
                    or not all(
                        isinstance(pair, list)
                        and len(pair) == 2
                        and all(
                            isinstance(index, int) and not isinstance(index, bool)
                            for index in pair
                        )
                        for pair in payload
                    )
                ):
                    raise ValueError("Node dependencies must be a JSON array of index pairs")

                relationships = set()
                for pair in payload:
                    source, dependent = pair
                    relationship = tuple(sorted((source, dependent)))
                    if source == dependent or relationship in relationships:
                        raise ValueError("Node dependencies cannot contain duplicates, reversed duplicates, or self-dependencies")
                    relationships.add(relationship)
                target_path = NODE_DEPENDENCIES_PATH

            temporary_path = target_path + ".tmp"
            with open(temporary_path, "w", encoding="utf-8") as output:
                json.dump(payload, output, indent=2)
                output.write("\n")
            os.replace(temporary_path, target_path)

            self.send_response(204)
            self.end_headers()
        except (json.JSONDecodeError, ValueError) as error:
            self.send_response(400)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(error)}).encode())
        except OSError as error:
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(error)}).encode())


if __name__ == "__main__":
    if not acquire_server_lock():
        print("Editor server is already running.", file=sys.stderr)
        raise SystemExit(1)

    try:
        server = HTTPServer(("127.0.0.1", 8000), EditorRequestHandler)
    except OSError as error:
        remove_server_lock()
        print(f"Unable to start editor server: {error}", file=sys.stderr)
        raise SystemExit(1)

    print("Editor available at http://localhost:8000", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        remove_server_lock()
