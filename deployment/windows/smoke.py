"""Verify a complete Windows release payload without administrator privileges."""
import argparse
from contextlib import closing, contextmanager
from http.cookiejar import CookieJar
import json
from pathlib import Path
import socket
import sqlite3
import subprocess
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener


@contextmanager
def server(command, port):
    with tempfile.TemporaryFile() as log:
        process = subprocess.Popen([*command, "serve"], stdout=log, stderr=log)
        try:
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline and process.poll() is None:
                try:
                    opener = build_opener(HTTPCookieProcessor(CookieJar()))
                    with opener.open(f"http://127.0.0.1:{port}/api/health", timeout=2) as response:
                        assert json.load(response) == {"status": "ok"}
                    break
                except OSError:
                    time.sleep(0.25)
            else:
                log.seek(0)
                raise RuntimeError(log.read().decode("utf-8", errors="replace"))
            yield opener
        finally:
            if process.poll() is None:
                process.terminate()
            process.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("payload", type=Path)
    parser.add_argument("--browser", type=Path)
    args = parser.parse_args()
    payload = args.payload.resolve()
    solver = """
from ortools.sat.python import cp_model
model = cp_model.CpModel()
x = model.new_int_var(0, 10, "x")
model.add(x >= 3)
model.minimize(x)
solver = cp_model.CpSolver()
assert solver.solve(model) == cp_model.OPTIMAL and solver.value(x) == 3
"""
    subprocess.run([str(payload / "python/python.exe"), "-B", "-c", solver], check=True)
    with tempfile.TemporaryDirectory(prefix="IEMP 安装验证 ") as folder:
        folder = Path(folder)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        settings = folder / "settings.json"
        settings.write_text(json.dumps({"port": port, "lan": False}), encoding="utf-8")
        command = [str(payload / "python/python.exe"), str(payload / "launch.py"), "--data-dir", str(folder)]
        subprocess.run([*command, "prepare"], check=True)
        account_path = folder / "first-login.txt"
        account = account_path.read_text(encoding="utf-8").splitlines()
        credentials = dict(line.split("=", 1) for line in account if "=" in line)
        login = dict(username=credentials["username"], password=credentials["password"])
        subprocess.run([*command, "prepare"], check=True)
        assert account_path.read_text(encoding="utf-8").splitlines() == account

        url = f"http://127.0.0.1:{port}"
        def call(opener, path, body=None):
            if body is None:
                return opener.open(url + path, timeout=8)
            request = Request(url + path, json.dumps(body).encode(),
                              {"Content-Type": "application/json", "X-Standard-Time": "1"})
            return opener.open(request, timeout=8)

        with server(command, port) as opener:
            for path in ("/", "/assets/packaging/index.html"):
                with call(opener, path) as response:
                    html = response.read().decode()
                assert "<html" in html
                import re
                scripts = re.findall(r'<script[^>]+src="([^"]+)"', html)
                assert scripts and all(call(opener, script).read() for script in scripts)
            try:
                call(opener, "/api/projects")
            except HTTPError as error:
                assert error.code == 401
            else:
                raise AssertionError("Projects were accessible without login")

            with call(opener, "/api/auth/login", login) as response:
                assert json.load(response)["role"] == "ADMIN"
            operation_name = "Packaging smoke category"
            with call(opener, "/api/categories", {"code": "SMOKE", "name": operation_name, "sort_order": 10}) as response:
                assert json.load(response)["name"] == operation_name
            ids = {}
            for module in ("shell", "assembly", "board-box", "rack"):
                path = f"/api/packaging-plans/{module}"
                with call(opener, path, {"name": module + " smoke", "code": "SMOKE", "snapshot": {
                    "schemaVersion": 1, "request": {"smoke": True}
                }}) as response:
                    ids[module] = json.load(response)["id"]
                assert json.load(call(opener, path))["items"][0]["id"] == ids[module]
            backup = folder / "backup.db"
            subprocess.run([*command, "backup", str(backup)], check=True)
            with closing(sqlite3.connect(backup)) as db:
                assert db.execute("PRAGMA quick_check").fetchone()[0] == "ok"
                assert db.execute("SELECT count(*) FROM packaging_plans").fetchone()[0] == 4

        with server(command, port) as opener:
            call(opener, "/api/auth/login", login).close()
            assert len(json.load(call(opener, "/api/categories"))) == 1
            for module, plan_id in ids.items():
                saved = json.load(call(opener, f"/api/packaging-plans/{module}/{plan_id}"))
                assert saved["snapshot"]["request"]["smoke"] is True
            if args.browser:
                source = Path(__file__).resolve().parents[2]
                subprocess.run(["node.exe", str(args.browser), url, str(source)],
                               input=json.dumps(login), text=True, check=True)
        print("Packaged runtime verified: both frontends, login, standard time, four packaging APIs, backup, restart and CP-SAT.")


if __name__ == "__main__":
    main()
