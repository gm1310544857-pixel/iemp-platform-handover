from collections import Counter
import csv
from decimal import Decimal
from io import BytesIO, StringIO
import json
from pathlib import Path

import pytest
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import make_engine, migrate
from app.seed import load_seed
from app.main import create_app
from app.auth import put_user
from app.models import Operation, Project
from app.projects import details
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "reference/standard_time_v1_seed.json"

@pytest.fixture
def system(tmp_path):
    url = f"sqlite:///{(tmp_path / 'test.db').as_posix()}"
    engine = make_engine(url)
    migrate(engine)
    load_seed(engine, SEED)
    put_user(engine, "admin", "TestSecret-421!", "ADMIN")
    put_user(engine, "reader", "TestSecret-421!", "READER")
    app = create_app(engine, require_login=True)
    with TestClient(app, headers={"X-Standard-Time": "1"}) as client:
        assert client.post("/api/auth/login", json={"username": "admin", "password": "TestSecret-421!"}).status_code == 200
        yield client, engine
    engine.dispose()

def test_seed_idempotent(system):
    client, engine = system
    load_seed(engine, SEED)
    data = client.get("/api/operations").json()
    assert data["total"] == 41
    assert Counter(row["category"] for row in data["items"]) == {
        "PUMP": 5, "SWEDGE": 6, "HLT": 5, "TURN": 12, "PAD": 5, "Final": 8,
    }
    assert all("resource_type" not in row for row in data["items"])
    originals = json.loads(SEED.read_text(encoding="utf-8-sig"))["standardOperations"]
    assert {row["code"]: Decimal(str(row["seconds"])) for row in data["items"]} == {
        row["operationCode"]: Decimal(str(row["finalStandardTimeSeconds"])) for row in originals
    }
    projects = client.get("/api/projects").json()
    assert len(projects) == 1
    assert len(client.get(f"/api/projects/{projects[0]['id']}").json()["assignments"]) == 19

def test_seed_preserves_renamed_records(system):
    client, engine = system
    op = get_operation(client, "PUMP-LD")
    assert client.put(f"/api/operations/{op['id']}", json=operation_body(op, code="PUMP-LD-NEW")).status_code == 200
    original = sample(client)
    assert client.put(f"/api/projects/{original['id']}", json=project_body(original, code="RENAMED")).status_code == 200
    load_seed(engine, SEED)
    assert client.get("/api/operations").json()["total"] == 41
    assert [item["code"] for item in client.get("/api/projects").json()] == ["RENAMED"]

def sample(client):
    key = next(item["id"] for item in client.get("/api/projects").json() if item["code"] == "GLY-K011-PHEV")
    return client.get(f"/api/projects/{key}").json()

def get_operation(client, code):
    return next(row for row in client.get("/api/operations", params={"q": code}).json()["items"] if row["code"] == code)

def operation_body(operation, **changes):
    keys = "code name name_zh category_id seconds active remark version".split()
    return {**{key: operation[key] for key in keys}, **changes}

def project_body(project, **changes):
    keys = "code name model target_ct remark stations resources revision".split()
    rows = [{key: row[key] for key in ("id", "station", "resource", "operation_id", "operation_version", "predecessors")}
            for row in project["assignments"]]
    return {**{key: project[key] for key in keys}, "assignments": rows, **changes}

def confirm_sample(client):
    project = sample(client)
    body = project_body(project)
    for row in body["assignments"]:
        if row["station"] == "ST3":
            row["predecessors"] = []
    response = client.put(f"/api/projects/{project['id']}", json=body)
    assert response.status_code == 200
    return response.json()

def test_sample_and_excel_report_agree(system):
    client, _ = system
    project = sample(client)
    assert project["result"]["message"] is None
    assert all(row["predecessors"] is None for row in project["assignments"])
    key = project["id"]
    result = client.get(f"/api/projects/{key}/calculate").json()
    expected = json.loads(SEED.read_text(encoding="utf-8-sig"))["sampleProject"]["expectedResults"]
    assert result == project["result"]
    assert {row["code"]: float(row["ct"]) for row in result["stations"]} == expected["stationCTSeconds"]
    assert {row["code"]: float(row["workload"]) for row in result["operators"]} == expected["operatorWorkloadSeconds"]
    assert float(result["ct"]) == expected["overallCTSeconds"]
    assert float(result["uph"]) == pytest.approx(expected["uph"])
    assert float(result["line_balance"]) == pytest.approx(expected["lineBalanceRate"])
    assert result["operator_count"] == 5
    assert result["bottleneck_stations"] == ["ST4"]
    assert result["bottleneck_operators"] == ["OP4"]
    assert result["target_met"] and float(result["target_delta"]) == -20.5
    assert result["machines"][0]["code"] == "M1"
    assert Decimal(result["machines"][0]["workload"]) == 18
    assert result["bottleneck_machines"] == ["M1"]
    response = client.get(f"/api/projects/{key}/export")
    assert response.status_code == 200
    with BytesIO(response.content) as stream:
        workbook = load_workbook(stream, data_only=True)
        summary = workbook["项目汇总"]
        assert summary["B6"].value == float(result["ct"])
        assert summary["B7"].value == pytest.approx(float(result["uph"]))
        assert summary["B8"].value == pytest.approx(float(result["line_balance"]))
        assert summary["B8"].number_format == "0.00%"
        assert workbook["工位 CT"]["B4"].value == 31
        assert workbook["工序配置明细"].max_row == 20
        assert workbook["机器负荷"]["B2"].value == 18
        assert workbook["工序配置明细"]["I9"].value == "默认并行"
        workbook.close()

def test_catalog_validation_audit_and_reference(system):
    client, engine = system
    op = get_operation(client, "PUMP-QC")
    key, endpoint = op["id"], f"/api/operations/{op['id']}"
    for value in ("-1", "0", "NaN", "Infinity", "1.2345"):
        assert client.put(endpoint, json=operation_body(op, seconds=value)).status_code == 422
    assert client.post("/api/operations", json=operation_body(op)).status_code == 409
    response = client.put(endpoint, json=operation_body(op, seconds="40.125", reason="复核"))
    assert response.status_code == 200
    assert response.json()["version"] == 2
    assert client.put(endpoint, json=operation_body(op, seconds="45")).status_code == 409
    logs = client.get(endpoint + "/history").json()
    assert len(logs) == 1
    assert (Decimal(logs[0]["old_value"]), Decimal(logs[0]["new_value"])) == (40, Decimal("40.125"))
    assert (logs[0]["modifier"], logs[0]["reason"]) == ("admin", "复核")
    assert client.get(endpoint + "/references").json()[0]["code"] == "GLY-K011-PHEV"
    assert client.delete(endpoint).status_code == 422
    assert client.request("DELETE", endpoint, json={
        "code": op["code"], "version": response.json()["version"], "confirmed": True,
    }).status_code == 409
    from sqlalchemy.exc import IntegrityError
    with Session(engine) as db:
        db.delete(db.get(Operation, key))
        with pytest.raises(IntegrityError):
            db.commit()
    assert len(client.get("/api/operations", params={"category_id": op["category_id"]}).json()["items"]) == 5
    assert client.post("/api/operations", json=operation_body(op, code="PUMP-NEW")).status_code == 201

def test_catalog_and_exports_follow_category_order(system):
    client, _ = system
    final = next(item for item in client.get("/api/categories").json() if item["code"] == "Final")
    key = final.pop("id")
    final["sort_order"] = 0
    assert client.put(f"/api/categories/{key}", json=final).status_code == 200
    category_order = [item["code"] for item in client.get("/api/categories").json()]
    params = {"sort": "seconds", "direction": "desc"}
    rows = client.get("/api/operations", params=params).json()["items"]
    assert list(dict.fromkeys(row["category"] for row in rows)) == category_order
    assert [row["seconds"] for row in rows[:8]] == sorted((row["seconds"] for row in rows[:8]), reverse=True)

    csv_response = client.get("/api/operations/export", params={**params, "format": "csv"})
    exported = list(csv.DictReader(StringIO(csv_response.content.decode("utf-8-sig"))))
    assert [row["工序编号"] for row in exported] == [row["code"] for row in rows]

    xlsx_response = client.get("/api/operations/export", params=params)
    book = load_workbook(BytesIO(xlsx_response.content), data_only=True)
    assert [row[1] for row in book["标准工时库"].iter_rows(min_row=2, values_only=True)] == [row["code"] for row in rows]
    book.close()

def test_filtered_selection_and_exports(system):
    client, _ = system
    params = {"q": "Loading", "status": "active"}
    listed = client.get("/api/operations", params=params).json()["items"]
    selected = client.get("/api/operations/selection", params=params)
    assert selected.status_code == 200
    assert set(selected.json()["ids"]) == {row["id"] for row in listed}
    first = get_operation(client, "PUMP-LD")
    last = get_operation(client, "HLT-LD")
    payload = {"ids": [last["id"], first["id"], first["id"]]}
    exported = client.post("/api/operations/export", params={"format": "csv"}, json=payload)
    assert exported.status_code == 200
    rows = list(csv.DictReader(StringIO(exported.content.decode("utf-8-sig"))))
    assert [row["工序编号"] for row in rows] == ["PUMP-LD", "HLT-LD"]

    xlsx_response = client.post("/api/operations/export", json=payload)
    assert xlsx_response.status_code == 200
    book = load_workbook(BytesIO(xlsx_response.content), data_only=True)
    assert [row[1] for row in book["标准工时库"].iter_rows(min_row=2, values_only=True)] == ["PUMP-LD", "HLT-LD"]
    book.close()
    assert client.post("/api/operations/export", json={"ids": []}).status_code == 422
    assert client.post("/api/operations/export", json={"ids": [first["id"], 10000]}).status_code == 409

def test_downloaded_template_can_be_filled_and_imported(system):
    client, _ = system
    response = client.get("/api/operations/template")
    assert response.status_code == 200
    book = load_workbook(BytesIO(response.content))
    assert book.sheetnames == ["标准工时库", "填写说明", "可用工序分类"]
    data = book["标准工时库"]
    assert data.max_row == 1
    assert data["E1"].value == "最终标准工时（秒）"
    assert [row[0] for row in book["可用工序分类"].iter_rows(min_row=2, values_only=True)] == [
        row["code"] for row in client.get("/api/categories").json() if row["active"]
    ]
    assert len(data.data_validations.dataValidation) == 3
    data.append(("PUMP", "000041", "Template test", "模板验证", 12.345, None, "启用"))
    book.move_sheet("填写说明", offset=-1)
    with BytesIO() as stream:
        book.save(stream)
        file = {"file": ("标准工时导入模板.xlsx", stream.getvalue())}
    book.close()
    preview = client.post("/api/operations/import/preview", files=file).json()
    assert preview["counts"] == {"add": 1, "update": 0, "skip": 0, "error": 0}
    assert client.post("/api/operations/import/commit", files=file, data={"token": preview["token"]}).status_code == 200
    assert Decimal(str(get_operation(client, "000041")["seconds"])) == Decimal("12.345")

def test_snapshots_and_new_plan(system):
    client, engine = system
    old = confirm_sample(client)
    key = old["id"]
    op = get_operation(client, "TURN-HS-3BOSS")
    url = f"/api/operations/{op['id']}"
    assert client.put(url, json=operation_body(op, seconds="32.5")).status_code == 200
    load_seed(engine, SEED)
    assert float(get_operation(client, "TURN-HS-3BOSS")["seconds"]) == 32.5
    assert sample(client)["result"]["ct"] == old["result"]["ct"]
    saved = client.put(f"/api/projects/{key}", json=project_body(old, remark="已检查")).json()
    assert saved["revision"] == old["revision"] + 1 and float(saved["result"]["ct"]) == 69.5
    assert client.put(f"/api/projects/{key}", json=project_body(old)).status_code == 409
    assert client.get(f"/api/projects/{key}/versions/1").json()["configuration"]["remark"] == old["remark"]
    copy = client.post(f"/api/projects/{key}/clone", json={"code": "COPY", "name": "快照副本"}).json()
    assert float(copy["result"]["ct"]) == 69.5
    updates = client.get(f"/api/projects/{key}/updates").json()
    assert float(updates["items"][0]["delta"]) == 9
    body = {"code": "NEXT", "name": "更新方案", "update_token": updates["token"]}
    next_plan = client.post(f"/api/projects/{key}/clone", json=body).json()
    assert float(next_plan["result"]["ct"]) == 78.5
    assert float(sample(client)["result"]["ct"]) == 69.5
    current_op = get_operation(client, "TURN-HS-3BOSS")
    assert client.put(url, json=operation_body(current_op, active=False)).status_code == 200
    assert client.post(f"/api/projects/{key}/clone", json={**body, "code": "STALE"}).status_code == 409
    assert float(sample(client)["result"]["ct"]) == 69.5

def test_new_project_assignment_resolution_and_validation(system):
    client, _ = system
    op = get_operation(client, "PUMP-LD")
    row = {"station": "ST1", "resource": "OP1", "operation_id": op["id"], "operation_version": op["version"]}
    base = {"code": "NEW", "name": "新项目", "target_ct": "5.1", "stations": ["ST1"],
            "resources": [{"code": "OP1", "resource_type": "OPERATOR"}], "assignments": [row]}
    result = client.post("/api/projects/preview", json={k: base[k] for k in ("stations", "resources", "assignments", "target_ct")}).json()
    assert float(result["ct"]) == 5
    assert client.post("/api/projects", json={**base, "assignments": [{**row, "resource": "MISSING"}]}).status_code == 422
    assert client.post("/api/projects", json={**base, "target_ct": "0"}).status_code == 422
    created = client.post("/api/projects", json=base).json()
    assert created["assignments"][0]["name"] == "Loading"
    assert Decimal(created["assignments"][0]["seconds"]) == 5
    assert client.put(f"/api/operations/{op['id']}", json=operation_body(op, active=False)).status_code == 200
    assert client.post("/api/projects", json={**base, "code": "NEW2"}).status_code == 422
    archived = client.put(f"/api/projects/{created['id']}/archive", json={"archived": True, "revision": 1}).json()
    assert archived["archived"] and archived["revision"] == 2
    assert client.put(f"/api/projects/{created['id']}", json=project_body(created)).status_code == 409

def test_switch_resource_without_replacing_snapshot(system):
    client, _ = system
    original = confirm_sample(client)
    body = project_body(original)
    body["assignments"][7]["resource"] = "OP3"
    saved = client.put(f"/api/projects/{original['id']}", json=body).json()
    expected = original["assignments"][7]
    row = saved["assignments"][7]
    assert {k: row[k] for k in ("code", "name", "seconds", "operation_version")} == {
        k: expected[k] for k in ("code", "name", "seconds", "operation_version")
    }
    assert row["resource"] == "OP3"
    assert Decimal(saved["result"]["stations"][2]["ct"]) == 49
    assert Decimal(saved["result"]["operators"][2]["workload"]) == 49
    assert saved["result"]["machines"] == []
    invalid = project_body(saved, resources=[*saved["resources"], {"code": "RB1", "resource_type": "MACHINE"}])
    assert client.put(f"/api/projects/{original['id']}", json=invalid).status_code == 422

def test_saved_versions_remain_consistent_across_writes(system):
    client, engine = system
    original = confirm_sample(client)
    key = original["id"]
    body = project_body(original)
    with Session(engine) as reader:
        stale = reader.get(Project, key)
        copied = {**body["assignments"][10], "id": None, "copy_from_id": body["assignments"][10]["id"]}
        changed = {**body, "assignments": [*body["assignments"], copied]}
        assert client.put(f"/api/projects/{key}", json=changed).status_code == 200
        historical = details(reader, stale)
        assert historical["revision"] == original["revision"]
        assert len(historical["assignments"]) == 19 and float(historical["result"]["ct"]) == 69.5
    preview = {k: body[k] for k in ("stations", "resources", "assignments", "target_ct", "revision")}
    assert client.post(f"/api/projects/{key}/preview", json=preview).status_code == 409
    report = client.get(f"/api/projects/{key}/export", params={"revision": original["revision"]})
    workbook = load_workbook(BytesIO(report.content), data_only=True)
    assert workbook["工序配置明细"].max_row == 20
    assert workbook["项目汇总"]["B6"].value == 69.5
    workbook.close()

def test_old_project_version_still_references_operation(system):
    client, engine = system
    original = sample(client)
    key = original["id"]
    op = get_operation(client, "PUMP-LD")
    body = project_body(original)
    body["assignments"] = [row for row in body["assignments"] if row["operation_id"] != op["id"]]
    assert client.put(f"/api/projects/{key}", json=body).status_code == 200
    assert client.get(f"/api/operations/{op['id']}/references").json()[0]["id"] == key
    from sqlalchemy.exc import IntegrityError
    with Session(engine) as db:
        db.delete(db.get(Operation, op["id"]))
        with pytest.raises(IntegrityError):
            db.commit()

def test_import_preview_defaults_to_skip_and_reports_bad_rows(system):
    client, _ = system
    content = ("category,code,name,resource_type,seconds\n"
               "PUMP,PUMP-LD,Loading,Operator,80\n"
               "PUMP,NEW-IMPORT,New operation,,12.345\n"
               "PUMP,NEW-IMPORT,Second,,10\n"
               "PUMP,BAD,Bad,,invalid\n").encode()
    file = {"file": ("template.csv", content)}
    plan = client.post("/api/operations/import/preview", files=file).json()
    assert plan["counts"] == {"add": 1, "update": 0, "skip": 2, "error": 1}
    assert plan["lines"][-1]["line"] == 5 and plan["lines"][-1]["message"]
    assert client.get("/api/operations", params={"q": "NEW-IMPORT"}).json()["total"] == 0
    assert client.post("/api/operations/import/commit", files=file, data={"token": "wrong"}).status_code == 409
    assert client.post("/api/operations/import/commit", files=file, data={"token": plan["token"]}).status_code == 200
    assert "resource_type" not in get_operation(client, "NEW-IMPORT")
    assert float(get_operation(client, "PUMP-LD")["seconds"]) == 5
    update = client.post("/api/operations/import/preview", files=file, data={"update_existing": "true"}).json()
    assert update["counts"]["update"] == 2
    assert client.post("/api/operations/import/commit", files=file,
                       data={"token": update["token"], "update_existing": "true"}).status_code == 200
    assert float(get_operation(client, "PUMP-LD")["seconds"]) == 80
    assert client.post("/api/operations/import/preview", files={"file": ("bad.xlsx", b"oops")}).status_code == 422
    assert client.get("/api/operations/export", params={"format": "csv", "q": "NEW-IMPORT"}).content.count(b"NEW-IMPORT") == 1

def test_original_excel_and_json_preview(system):
    client, _ = system
    excel = next((ROOT / "资料").glob("*.xlsx"), None)
    if excel is None:
        pytest.skip("未随源码提供原始 Excel")
    for path in (excel, SEED):
        file = {"file": (path.name, path.read_bytes())}
        plan = client.post("/api/operations/import/preview", files=file).json()
        assert plan["counts"] == {"add": 0, "update": 0, "skip": 41, "error": 0}
        plan = client.post("/api/operations/import/preview", files=file, data={"update_existing": "true"}).json()
        assert plan["counts"]["update"] == 41
        assert all(Decimal(str(line["old"])) == Decimal(str(line["new"])) for line in plan["lines"])

def test_json_row_errors_and_xlsx_safe_text(system):
    client, _ = system
    data = {"standardOperations": [None, {
        "category": "PUMP", "operationCode": "TEXT-1",
        "operationName": "Burr\u000bcleaning", "finalStandardTimeSeconds": 2,
    }]}
    file = {"file": ("test.json", json.dumps(data).encode())}
    plan = client.post("/api/operations/import/preview", files=file).json()
    assert plan["counts"] == {"add": 1, "update": 0, "skip": 0, "error": 1}
    assert plan["lines"][0]["line"] == 1
    assert client.post("/api/operations/import/commit", files=file, data={"token": plan["token"]}).status_code == 200
    assert client.get("/api/operations/export").status_code == 200

def test_permissions_and_csrf(system):
    _, engine = system
    with TestClient(create_app(engine, require_login=True)) as client:
        assert client.get("/api/projects").status_code == 401
        assert client.post("/api/auth/login", json={"username": "reader", "password": "TestSecret-421!"}).status_code == 403
        client.headers["X-Standard-Time"] = "1"
        assert client.post("/api/auth/login", json={"username": "reader", "password": "TestSecret-421!"}).status_code == 200
        assert client.get("/api/projects").status_code == 200
        assert client.post("/api/categories", json={"code": "A", "name": "A"}).status_code == 403
        assert client.post("/api/auth/logout").status_code == 200
        assert client.get("/api/auth/me").status_code == 401


def test_default_workspace_allows_read_and_write_without_login(system, monkeypatch):
    _, engine = system
    monkeypatch.delenv("STANDARD_TIME_REQUIRE_LOGIN", raising=False)
    with TestClient(create_app(engine)) as client:
        response = client.get("/api/auth/me")
        assert response.status_code == 200
        assert response.json() == {"username": "本地工作区", "role": "ADMIN", "login_required": False}
        assert client.get("/api/projects").status_code == 200
        assert client.get("/api/projects/1/route").status_code == 200
        body = {"code": "OPEN-WORKSPACE", "name": "免登录编辑验收"}
        assert client.post("/api/categories", json=body).status_code == 403
        client.headers["X-Standard-Time"] = "1"
        created = client.post("/api/categories", json=body)
        assert created.status_code == 201
        assert client.put("/api/categories/" + str(created.json()["id"]), json={**body, "name": "可直接编辑"}).status_code == 200
        assert client.post("/api/auth/login", json={"username": "admin", "password": "TestSecret-421!"}).status_code == 404
        assert not client.cookies

