from decimal import Decimal

from test_system import get_operation, operation_body, sample, system


def metadata(project, **changes):
    return {**{key: project[key] for key in ("code", "name", "model", "target_ct", "remark", "revision")}, **changes}


def test_edit_metadata_creates_version_and_preserves_saved_process_data(system):
    client, _ = system
    project = sample(client)
    path = f"/api/projects/{project['id']}"
    history = client.get(path + "/versions/1").json()
    operation = get_operation(client, "PUMP-QC")
    assert client.put(f"/api/operations/{operation['id']}", json=operation_body(operation, seconds="50")).status_code == 200
    response = client.put(path + "/metadata", json=metadata(project, name="列表编辑", code="EDITED-META",
        model="新版型号", remark="元数据更新", target_ct="50.125"))
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["revision"] == project["revision"] + 1
    assert updated["code"] == "EDITED-META" and updated["name"] == "列表编辑"
    assert updated["model"] == "新版型号" and updated["remark"] == "元数据更新"
    for key in ("assignments", "stations", "resources"):
        assert updated[key] == project[key]
    for key in ("ct", "uph", "line_balance", "model_version", "stations", "operators", "machines"):
        assert updated["result"][key] == project["result"][key]
    assert updated["result"]["target_met"] is False
    assert Decimal(updated["result"]["target_delta"]) == Decimal(project["result"]["ct"]) - Decimal("50.125")
    assert client.get(path + "/versions/1").json() == history
    assert client.put(path + "/metadata", json=metadata(project, name="过期保存")).status_code == 409
    assert client.get(path).json() == updated


def test_metadata_rejects_duplicates_and_archived_projects_without_changes(system):
    client, _ = system
    project = sample(client)
    other = client.post(f"/api/projects/{project['id']}/clone", json={"code":"OTHER-META", "name":"另一个项目"}).json()
    path = f"/api/projects/{project['id']}"
    assert client.put(path + "/metadata", json=metadata(project, code=other["code"])).status_code == 409
    assert client.get(path).json() == project
    assert client.put(path + "/metadata", json=metadata(project)).json()["revision"] == project["revision"]
    assert client.put(path + "/archive", json={"revision":project["revision"], "archived":True}).status_code == 200
    archived = client.get(path).json()
    assert client.put(path + "/metadata", json=metadata(archived, name="不可编辑")).status_code == 409
    assert client.get(path).json() == archived


def test_metadata_edit_preserves_applied_periodic_schedule(system):
    from test_periodic_api import inspection_line, periodic_run, save_candidate

    client, _ = system
    project, path = inspection_line(client, "34")
    run = periodic_run(client, path, project["revision"], "MIN_STAFF")
    candidate = next(row for row in run["output"]["candidates"] if row["result"]["operator_count"] == 1)
    draft = save_candidate(client, path, run, candidate)
    applied_response = client.post(path + f"/balance/drafts/{draft['id']}/apply", json={"revision":project["revision"], "confirmed":True})
    assert applied_response.status_code == 200, applied_response.text
    applied = applied_response.json()
    assert applied["result"]["periodic_validated"] is True
    response = client.put(path + "/metadata", json=metadata(applied, name="保留周期排程", target_ct="40.125"))
    assert response.status_code == 200, response.text
    edited = response.json()
    for key in ("assignments", "stations", "resources", "periodic"):
        assert edited[key] == applied[key]
    for key, value in applied["result"].items():
        if key not in {"target_ct", "target_met", "target_uph", "target_delta"}:
            assert edited["result"][key] == value
