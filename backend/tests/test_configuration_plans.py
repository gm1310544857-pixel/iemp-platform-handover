from decimal import Decimal

from test_system import get_operation, operation_body, sample, system


def test_named_configuration_can_be_imported_as_an_independent_project_version(system):
    client, _ = system
    source = sample(client)
    target = client.post("/api/projects", json={"code": "PLAN-TARGET", "name": "方案导入验收", "target_ct": "85"}).json()
    source_path = f"/api/projects/{source['id']}"
    target_path = f"/api/projects/{target['id']}"
    library = "/api/configuration-plans"
    saved = client.post(library, json={"name": "装配线试产", "project_id": source["id"], "revision": source["revision"]})
    assert saved.status_code == 201, saved.text
    plan = saved.json()
    assert client.get(library).json() == [plan]
    assert plan["operation_count"] == len(source["assignments"])
    assert plan["source_project_code"] == source["code"]
    assert client.get(source_path).json() == source

    operation = get_operation(client, "PUMP-LD")
    updated = client.put(f"/api/operations/{operation['id']}", json=operation_body(operation, seconds="6.125"))
    assert updated.status_code == 200, updated.text
    request = {"revision": target["revision"], "confirmed": True}
    endpoint = target_path + f"/configuration-plans/{plan['id']}/import"
    imported = client.post(endpoint, json=request)
    assert imported.status_code == 200, imported.text
    result = imported.json()
    assert result["revision"] == target["revision"] + 1
    assert result["code"] == target["code"] and result["name"] == target["name"]
    assert Decimal(result["target_ct"]) == Decimal(85)
    assert result["stations"] == source["stations"] and result["resources"] == source["resources"]
    assert len(result["assignments"]) == len(source["assignments"])
    assert {row["id"] for row in result["assignments"]}.isdisjoint(row["id"] for row in source["assignments"])
    for actual, expected in zip(result["assignments"], source["assignments"]):
        for key in ("operation_id", "operation_version", "station", "resource", "predecessors", "seconds"):
            assert actual[key] == expected[key]
    assert client.get(target_path + "/versions/1").json()["configuration"]["assignments"] == []
    assert client.post(endpoint, json=request).status_code == 409
    assert client.get(target_path).json() == result
    assert client.get(source_path).json() == source
