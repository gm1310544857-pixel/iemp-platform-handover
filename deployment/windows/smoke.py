"""Verify a complete Windows release payload without administrator privileges."""
import argparse
from contextlib import closing, contextmanager
from http.cookiejar import CookieJar
import json
from pathlib import Path
import re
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
        # Idempotent re-run must keep seeded database intact
        subprocess.run([*command, "prepare"], check=True)

        login = {"username": "admin", "password": "abc123123"}
        url = f"http://127.0.0.1:{port}"

        def call(opener, path, body=None, method=None):
            if body is None and method is None:
                return opener.open(url + path, timeout=8)
            headers = {"X-Standard-Time": "1"}
            data = None
            if body is not None:
                headers["Content-Type"] = "application/json"
                data = json.dumps(body).encode()
            request = Request(url + path, data=data, headers=headers, method=method or "POST")
            return opener.open(request, timeout=8)

        with server(command, port) as opener:
            for path in ("/", "/assets/packaging/index.html"):
                with call(opener, path) as response:
                    html = response.read().decode()
                assert "<html" in html
                scripts = re.findall(r'<script[^>]+src="([^"]+)"', html)
                assert scripts and all(call(opener, script).read() for script in scripts)

            # Verify Word report template asset is served cleanly under /assets/packaging/
            docx_files = list((payload / "frontend/dist/assets/packaging").rglob("*.docx"))
            assert docx_files, "Word report template .docx missing from packaged frontend"
            rel_docx = "/" + docx_files[0].relative_to(payload / "frontend/dist").as_posix()
            with call(opener, rel_docx) as response:
                assert response.read()[:2] == b"PK"

            # Unauthenticated access must be rejected
            for protected in ("/api/projects", "/api/auth/users"):
                try:
                    call(opener, protected)
                except HTTPError as error:
                    assert error.code == 401
                else:
                    raise AssertionError(f"{protected} was accessible without login")

            # Seeded default admin login
            with call(opener, "/api/auth/login", login) as response:
                assert json.load(response)["role"] == "ADMIN"

            # Verify seeded original business data is present
            categories = json.load(call(opener, "/api/categories"))
            operations = json.load(call(opener, "/api/operations?size=100"))
            projects = json.load(call(opener, "/api/projects"))
            assert len(categories) >= 6 and operations["total"] >= 41 and len(projects) >= 1

            # Verify admin user management API: create normal user with module permissions, view password, verify isolation & RBAC
            created_user = json.load(call(opener, "/api/auth/users", {
                "username": "smokeuser", "password": "user1234", "role": "READER", "modules": ["packaging"],
            }))
            assert created_user["username"] == "smokeuser" and created_user["role"] == "READER"
            assert created_user["password"] == "user1234" and created_user["modules"] == ["packaging"]

            user_opener = build_opener(HTTPCookieProcessor(CookieJar()))
            with call(user_opener, "/api/auth/login", {"username": "smokeuser", "password": "user1234"}) as response:
                assert json.load(response)["modules"] == ["packaging"]
            # Module permission enforcement: standard-time blocked with 403
            for blocked in ("/api/projects", "/api/auth/users"):
                try:
                    call(user_opener, blocked)
                except HTTPError as error:
                    assert error.code == 403
                else:
                    raise AssertionError(f"smokeuser accessed {blocked}")
            # Normal user sees isolated packaging workspace (cannot see admin's seeded plan) and can create own plan
            assert json.load(call(user_opener, "/api/packaging-plans/shell"))["items"] == []
            user_pkg = json.load(call(user_opener, "/api/packaging-plans/shell", {
                "name": "smokeuser own plan", "code": "SU1", "snapshot": {"schemaVersion": 1, "request": {"u": 1}},
            }))
            assert user_pkg["owner_username"] == "smokeuser"
            # Admin can see smokeuser's plan and password
            admin_shell_plans = json.load(call(opener, "/api/packaging-plans/shell"))["items"]
            assert any(item["id"] == user_pkg["id"] and item["owner_username"] == "smokeuser" for item in admin_shell_plans)

            # Admin can update modules, reset password and delete user
            updated_u = json.load(call(opener, f"/api/auth/users/{created_user['id']}", {"password": "user5678", "modules": ["standard-time", "packaging"]}, method="PUT"))
            assert updated_u["password"] == "user5678" and set(updated_u["modules"]) == {"standard-time", "packaging"}
            call(opener, f"/api/auth/users/{created_user['id']}", method="DELETE").close()

            # Verify category write & all four packaging APIs
            operation_name = "Packaging smoke category"
            with call(opener, "/api/categories", {"code": "SMOKE", "name": operation_name, "sort_order": 99}) as response:
                assert json.load(response)["name"] == operation_name
            ids = {}
            for module in ("shell", "assembly", "board-box", "rack"):
                path = f"/api/packaging-plans/{module}"
                with call(opener, path, {"name": module + " smoke", "code": "SMOKE", "snapshot": {
                    "schemaVersion": 1, "request": {"smoke": True}
                }}) as response:
                    ids[module] = json.load(response)["id"]
                items = json.load(call(opener, path))["items"]
                assert any(item["id"] == ids[module] for item in items)

            backup = folder / "backup.db"
            subprocess.run([*command, "backup", str(backup)], check=True)
            with closing(sqlite3.connect(backup)) as db:
                assert db.execute("PRAGMA quick_check").fetchone()[0] == "ok"
                assert db.execute("SELECT count(*) FROM packaging_plans").fetchone()[0] >= 4

        with server(command, port) as opener:
            call(opener, "/api/auth/login", login).close()
            assert any(c["code"] == "SMOKE" for c in json.load(call(opener, "/api/categories")))
            for module, plan_id in ids.items():
                saved = json.load(call(opener, f"/api/packaging-plans/{module}/{plan_id}"))
                assert saved["snapshot"]["request"]["smoke"] is True
            if args.browser:
                source = Path(__file__).resolve().parents[2]
                subprocess.run(["node.exe", str(args.browser), url, str(source)],
                               input=json.dumps(login), text=True, check=True)
        print("Packaged runtime verified: seeded DB, admin/user login & management, both frontends, Word template, four packaging APIs, backup, restart and CP-SAT.")


if __name__ == "__main__":
    main()
