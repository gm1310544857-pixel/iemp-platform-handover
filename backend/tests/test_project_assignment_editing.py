from decimal import Decimal

from test_system import get_operation, operation_body, project_body, sample, system


def allocation(operation, station="ST4", resource="OP4"):
    return dict(operation_id=operation["id"], operation_version=operation["version"],
                station=station, resource=resource)


def test_bulk_assignment_preserves_each_instance_and_recalculates(system):
    client, _ = system
    original = sample(client)
    url = f"/api/projects/{original['id']}"
    pump = get_operation(client, "PUMP-LD")
    swedge = get_operation(client, "SWEDGE-LD")
    body = project_body(original)
    body["assignments"].extend([allocation(pump), allocation(pump), allocation(swedge)])
    response = client.put(url, json=body)
    assert response.status_code == 200, response.text
    saved = response.json()
    added = saved["assignments"][-3:]
    assert [row["code"] for row in added] == ["PUMP-LD", "PUMP-LD", "SWEDGE-LD"]
    assert len({row["id"] for row in saved["assignments"]}) == 22
    assert Decimal(saved["result"]["ct"]) == Decimal("84.5")

    assert client.put(f"/api/operations/{pump['id']}", json=operation_body(pump, seconds="17")).status_code == 200
    body = project_body(saved)
    for row in body["assignments"][-3:-1]:
        row.update(station="ST2", resource="M1")
    response = client.put(url, json=body)
    assert response.status_code == 200, response.text
    updated = response.json()
    for before, after in zip(added, updated["assignments"][-3:]):
        assert {key: after[key] for key in ("code", "name", "seconds", "operation_version")} == {
            key: before[key] for key in ("code", "name", "seconds", "operation_version")
        }
    assert Decimal(updated["result"]["ct"]) == Decimal("74.5")
    selected = updated["assignments"][-3]
    copied_body = project_body(updated)
    copied_body["assignments"].append({
        "copy_from_id": selected["id"], "station": selected["station"], "resource": selected["resource"],
        "operation_id": selected["operation_id"], "operation_version": selected["operation_version"],
    })
    response = client.put(url, json=copied_body)
    assert response.status_code == 200, response.text
    copy = response.json()["assignments"][-1]
    assert copy["id"] != selected["id"]
    assert (copy["code"], copy["seconds"], copy["operation_version"]) == (
        selected["code"], selected["seconds"], selected["operation_version"]
    )
    version = client.get(f"{url}/versions/{original['revision']}").json()
    assert version["configuration"]["assignments"] == original["assignments"]
    assert version["result"] == original["result"]


def test_invalid_import_save_does_not_persist_any_rows(system):
    client, _ = system
    original = sample(client)
    url = f"/api/projects/{original['id']}"
    pump = get_operation(client, "PUMP-LD")
    body = project_body(original)
    body["assignments"].extend([allocation(pump), allocation(pump, station="UNKNOWN", resource="UNKNOWN")])
    response = client.put(url, json=body)
    assert response.status_code == 422
    errors = response.json()["detail"]["errors"]
    assert any("工位" in message for message in errors["21"])
    assert any("资源" in message for message in errors["21"])
    assert client.get(url).json() == original
