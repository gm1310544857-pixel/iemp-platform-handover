from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.main import create_app
from app.models import OptimizationDraft, OptimizationRun
from test_system import sample, system


def make_run(db, project, status="COMPLETED"):
    run = OptimizationRun(id=uuid4().hex, project_id=project["id"], source_revision=project["revision"],
                          source_hash="test", snapshot={}, settings={}, status=status, modifier="test", output={})
    db.add(run)
    db.flush()
    return run.id


@pytest.mark.parametrize("status", ["COMPLETED", "FAILED", "CANCELLED"])
def test_delete_history_cleans_drafts_and_preserves_project_versions(system, status):
    client, engine = system
    project = sample(client)
    path = f"/api/projects/{project['id']}"
    versions = client.get(path + "/versions").json()
    with Session(engine) as db:
        key = make_run(db, project, status)
        kept = make_run(db, project)
        draft = OptimizationDraft(run_id=key, candidate_id=1, name="已应用草稿", modifier="test", applied_revision=project["revision"])
        db.add(draft)
        db.commit()
        draft_id = draft.id
    endpoint = path + "/balance/runs/" + key
    assert client.request("DELETE", endpoint, json={"confirmed":False}).status_code == 422
    response = client.request("DELETE", endpoint, json={"confirmed":True})
    assert response.status_code == 200, response.text
    assert client.get(endpoint).status_code == 404
    assert client.get(path).json() == project
    assert client.get(path + "/versions").json() == versions
    assert client.get(path + "/export").status_code == 200
    with Session(engine) as db:
        assert db.get(OptimizationRun, key) is None
        assert db.get(OptimizationDraft, draft_id) is None
        assert db.get(OptimizationRun, kept) is not None


def test_running_history_cannot_be_deleted_and_wrong_project_is_not_accessible(system):
    client, engine = system
    project = sample(client)
    with Session(engine) as db:
        key = make_run(db, project, "RUNNING")
        db.commit()
    endpoint = f"/api/projects/{project['id']}/balance/runs/{key}"
    assert client.request("DELETE", endpoint, json={"confirmed":True}).status_code == 409
    other = client.post(f"/api/projects/{project['id']}/clone", json={"code":"OTHER-HISTORY", "name":"Other"}).json()
    assert client.request("DELETE", f"/api/projects/{other['id']}/balance/runs/{key}", json={"confirmed":True}).status_code == 404
    with TestClient(create_app(engine, require_login=True), headers={"X-Standard-Time":"1"}) as reader:
        reader.post("/api/auth/login", json={"username":"reader", "password":"TestSecret-421!"})
        assert reader.request("DELETE", endpoint, json={"confirmed":True}).status_code == 403
    assert client.get(endpoint).status_code == 200
