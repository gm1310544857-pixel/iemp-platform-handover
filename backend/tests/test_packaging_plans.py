from fastapi.testclient import TestClient

from app.main import create_app
from test_system import system


def test_packaging_plan_versions_and_archive(system):
    client, engine = system
    url = "/api/packaging-plans/shell"
    draft = {"schemaVersion": 1, "request": {"product": {"length": 1200}}}
    result = {**draft, "result": {"otherCandidates": [{"id": "other"}]}, "selectedId": "other"}
    response = client.post(url, json={"name": "项目方案", "code": "K011", "snapshot": draft})
    assert response.status_code == 201, response.text
    created = response.json()
    path = f"{url}/{created['id']}"
    update = {"name": "修改后的方案", "code": "K011", "snapshot": result, "version": created["version"]}
    saved = client.put(path, json=update).json()
    assert saved["revision"] == 2
    assert client.put(path, json=update).status_code == 409
    assert client.get(path + "/versions/1").json()["snapshot"] == draft
    assert [item["revision"] for item in client.get(path + "/versions").json()] == [2, 1]
    assert client.get(f"/api/packaging-plans/rack/{created['id']}").status_code == 404

    archive = client.put(path + "/archive", json={"archived": True, "version": saved["version"]}).json()
    assert client.get(url).json()["items"] == []
    assert client.get(url, params={"archived": True}).json()["items"] == [archive]
    assert client.put(path, json={**update, "version": archive["version"]}).status_code == 409
    restored = client.put(path + "/archive", json={"archived": False, "version": archive["version"]}).json()
    assert restored["revision"] == 2
    with TestClient(create_app(engine, require_login=False)) as fresh:
        assert fresh.get(path).json()["snapshot"] == result
    assert client.request("DELETE", path, json={"version": restored["version"], "confirmed": False}).status_code == 422
    assert client.request("DELETE", path, json={"version": restored["version"], "confirmed": True}).status_code == 204
    assert client.get(path + "/versions/1").status_code == 404


def test_packaging_plan_respects_workspace_roles_and_validates_snapshot(system):
    admin, engine = system
    url = "/api/packaging-plans/rack"
    body = {"name": "料架", "snapshot": {"schemaVersion": 1, "request": {}}}
    assert admin.post(url, json={**body, "snapshot": {"schemaVersion": 2, "request": {}}}).status_code == 422
    assert admin.post(url, json=body).status_code == 201
    with TestClient(create_app(engine, require_login=True), headers={"X-Standard-Time": "1"}) as reader:
        assert reader.get(url).status_code == 401
        assert reader.post("/api/auth/login", json={"username": "reader", "password": "TestSecret-421!"}).status_code == 200
        records = reader.get(url).json()
        assert records["writable"] is False
        assert len(records["items"]) == 1
        assert reader.post(url, json=body).status_code == 403
