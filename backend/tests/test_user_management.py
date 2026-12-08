from fastapi.testclient import TestClient

from app.auth import put_user
from app.db import make_engine, migrate
from app.main import create_app
from app.seed import load_seed


HDR = {"X-Standard-Time": "1"}


def make_client(tmp_path):
    engine = make_engine(f"sqlite:///{(tmp_path / 'users.db').as_posix()}")
    migrate(engine)
    load_seed(engine)
    put_user(engine, "admin", "abc123123", "ADMIN")
    app = create_app(engine, require_login=True)
    return app, engine


def test_admin_can_manage_users_view_passwords_assign_modules_and_isolate_data(tmp_path):
    app, engine = make_client(tmp_path)
    try:
        admin_client = TestClient(app)
        pkg_only_client = TestClient(app)
        user_b_client = TestClient(app)
        user_c_client = TestClient(app)

        assert admin_client.get("/api/auth/users").status_code == 401

        # 管理员登录并查看自身明文密码
        login = admin_client.post("/api/auth/login", headers=HDR, json={"username": "admin", "password": "abc123123"})
        assert login.status_code == 200
        assert login.json()["role"] == "ADMIN"
        users = admin_client.get("/api/auth/users").json()
        assert len(users) == 1
        admin_id = users[0]["id"]
        assert users[0]["password"] == "abc123123"

        # 新增仅授权「包装方案设计」的用户 A
        ua = admin_client.post(
            "/api/auth/users",
            headers=HDR,
            json={"username": "pkg_only", "password": "pkgpass1", "role": "READER", "modules": ["packaging"]},
        )
        assert ua.status_code == 201
        assert ua.json()["modules"] == ["packaging"]
        assert ua.json()["password"] == "pkgpass1"

        # 新增同时授权「标准工时 + 包装」的用户 B 与用户 C
        ub = admin_client.post(
            "/api/auth/users",
            headers=HDR,
            json={"username": "user_b", "password": "userb123", "role": "READER", "modules": ["standard-time", "packaging"]},
        )
        uc = admin_client.post(
            "/api/auth/users",
            headers=HDR,
            json={"username": "user_c", "password": "userc123", "role": "READER", "modules": ["standard-time", "packaging"]},
        )
        assert ub.status_code == 201 and uc.status_code == 201

        # 1. 模块权限拦截校验：仅包装用户访问标准工时全部 403，访问包装模块可正常读写
        assert pkg_only_client.post("/api/auth/login", headers=HDR, json={"username": "pkg_only", "password": "pkgpass1"}).status_code == 200
        assert pkg_only_client.get("/api/projects").status_code == 403
        assert pkg_only_client.get("/api/categories").status_code == 403
        assert pkg_only_client.get("/api/auth/users").status_code == 403
        pkg_a = pkg_only_client.post(
            "/api/packaging-plans/shell",
            headers=HDR,
            json={"name": "A的包装方案", "code": "PA1", "snapshot": {"schemaVersion": 1, "request": {"a": 1}}},
        )
        assert pkg_a.status_code == 201
        assert pkg_a.json()["owner_username"] == "pkg_only"

        # 2. 用户 B 与用户 C 登录，各自可建公共工时分类、各自新建项目和包装方案
        assert user_b_client.post("/api/auth/login", headers=HDR, json={"username": "user_b", "password": "userb123"}).status_code == 200
        assert user_c_client.post("/api/auth/login", headers=HDR, json={"username": "user_c", "password": "userc123"}).status_code == 200

        # 公共标准工时库共享且普通用户可编辑
        cat_resp = user_b_client.post("/api/categories", headers=HDR, json={"code": "SHARED-USER", "name": "共享分类", "sort_order": 50})
        assert cat_resp.status_code == 201
        assert any(c["code"] == "SHARED-USER" for c in user_c_client.get("/api/categories").json())

        # 用户 B 和用户 C 初始都看不到管理员原有的 seed 项目
        assert user_b_client.get("/api/projects").json() == []
        assert user_c_client.get("/api/projects").json() == []

        # 用户 B 新建自己的项目与包装方案
        proj_b = user_b_client.post("/api/projects", headers=HDR, json={
            "code": "PROJ-B", "name": "B的项目", "target_ct": "60", "stations": [], "resources": [], "assignments": [],
        })
        assert proj_b.status_code == 201
        proj_b_id = proj_b.json()["id"]
        assert proj_b.json()["owner_username"] == "user_b"
        pkg_b = user_b_client.post("/api/packaging-plans/shell", headers=HDR, json={
            "name": "B的包装方案", "code": "PB1", "snapshot": {"schemaVersion": 1, "request": {"b": 1}},
        })
        assert pkg_b.status_code == 201
        pkg_b_id = pkg_b.json()["id"]

        # 用户 C 新建自己的项目
        proj_c = user_c_client.post("/api/projects", headers=HDR, json={
            "code": "PROJ-C", "name": "C的项目", "target_ct": "70", "stations": [], "resources": [], "assignments": [],
        })
        assert proj_c.status_code == 201

        # 3. 严格数据隔离：C 看不到 B 的项目和包装方案，也不能通过直拼 URL 访问或导出
        c_projects = user_c_client.get("/api/projects").json()
        assert [p["code"] for p in c_projects] == ["PROJ-C"]
        assert user_c_client.get(f"/api/projects/{proj_b_id}").status_code == 404
        assert user_c_client.get(f"/api/projects/{proj_b_id}/export").status_code == 404
        assert user_c_client.get(f"/api/projects/{proj_b_id}/balance").status_code == 404
        assert user_c_client.get(f"/api/projects/{proj_b_id}/route").status_code == 404
        assert user_c_client.get("/api/packaging-plans/shell").json()["items"] == []
        assert user_c_client.get(f"/api/packaging-plans/shell/{pkg_b_id}").status_code == 404

        # 4. 管理员可以看到全部用户的项目与包装方案，且带 owner_username
        admin_projects = admin_client.get("/api/projects").json()
        assert {"PROJ-B", "PROJ-C"}.issubset({p["code"] for p in admin_projects})
        admin_pkgs = admin_client.get("/api/packaging-plans/shell").json()["items"]
        assert {"pkg_only", "user_b"}.issubset({p["owner_username"] for p in admin_pkgs})

        # 5. 普通用户自助改密后，管理员后台能看到最新明文密码
        assert user_b_client.post("/api/auth/password", headers=HDR, json={"current_password": "userb123", "new_password": "newb8888"}).status_code == 200
        all_users = {u["username"]: u for u in admin_client.get("/api/auth/users").json()}
        assert all_users["user_b"]["password"] == "newb8888"

        # 6. 管理员动态修改用户模块权限（给 pkg_only 加上 standard-time）
        upd = admin_client.put(f"/api/auth/users/{ua.json()['id']}", headers=HDR, json={"modules": ["packaging", "standard-time"]})
        assert upd.status_code == 200
        assert set(upd.json()["modules"]) == {"packaging", "standard-time"}
        assert pkg_only_client.get("/api/projects").status_code == 200

        # 7. 防锁死与删除校验
        assert admin_client.put(f"/api/auth/users/{admin_id}", headers=HDR, json={"active": False}).status_code == 409
        assert admin_client.delete(f"/api/auth/users/{admin_id}", headers=HDR).status_code == 409
        assert admin_client.delete(f"/api/auth/users/{uc.json()['id']}", headers=HDR).status_code == 204
    finally:
        engine.dispose()
