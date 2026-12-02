from decimal import Decimal

from test_system import get_operation, operation_body, project_body, sample, system


def test_clone_archived_project_with_editable_metadata_keeps_saved_configuration(system):
    client, _ = system
    original = sample(client)
    endpoint = f"/api/projects/{original['id']}"
    response = client.put(endpoint, json=project_body(original, model="旧型号", remark="原备注"))
    assert response.status_code == 200, response.text
    response = client.put(endpoint + "/archive", json={"archived": True, "revision": response.json()["revision"]})
    assert response.status_code == 200, response.text
    source = client.get(endpoint).json()
    versions = client.get(endpoint + "/versions").json()

    operation = get_operation(client, "TURN-HS-3BOSS")
    response = client.put(f"/api/operations/{operation['id']}", json=operation_body(operation, seconds="32.5"))
    assert response.status_code == 200, response.text

    response = client.post(endpoint + "/clone", json={
        "code": "COPY-EDITED", "name": "复制方案", "target_ct": "60.125", "model": "新型号", "remark": "",
    })
    assert response.status_code == 201, response.text
    copy = response.json()
    assert copy["source_project_id"] == source["id"]
    assert copy["revision"] == 1 and not copy["archived"]
    assert copy["model"] == "新型号" and copy["remark"] == ""
    assert Decimal(copy["target_ct"]) == Decimal("60.125")
    assert copy["result"]["ct"] == source["result"]["ct"]
    assert Decimal(copy["result"]["target_ct"]) == Decimal("60.125")
    assert copy["result"]["target_met"] is False
    assert copy["stations"] == source["stations"]
    assert copy["resources"] == source["resources"]
    assert [{key: value for key, value in row.items() if key != "id"} for row in copy["assignments"]] == [
        {key: value for key, value in row.items() if key != "id"} for row in source["assignments"]
    ]
    assert client.get(endpoint).json() == source
    assert client.get(endpoint + "/versions").json() == versions
