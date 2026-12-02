from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.main import create_app
from app.models import (Assignment, Operation, OptimizationDraft, OptimizationRun, ProcessRouteDraft,
                        Project, ProjectOperationReference, ProjectVersion, Resource, Station)
from test_system import sample, system


def clone(client, source, code):
    response = client.post(f"/api/projects/{source}/clone", json={"code": code, "name": code})
    assert response.status_code == 201, response.text
    return response.json()


def remove(client, project, **overrides):
    return client.request("DELETE", f"/api/projects/{project['id']}", json={
        "code": project["code"], "revision": project["revision"], "confirmed": True, **overrides,
    })


def test_delete_project_cleans_only_its_records_and_keeps_copies_and_catalog(system):
    client, engine = system
    original = sample(client)
    project = clone(client, original["id"], "DELETE-PROJECT")
    copied = clone(client, project["id"], "KEEP-COPY")
    copy_versions = client.get(f"/api/projects/{copied['id']}/versions").json()
    run_id, route_id = uuid4().hex, uuid4().hex
    with Session(engine) as db:
        catalog_count = db.scalar(select(func.count()).select_from(Operation))
        db.add(OptimizationRun(id=run_id, project_id=project["id"], source_revision=project["revision"],
                               source_hash="test", snapshot={}, settings={}, output={}, status="COMPLETED",
                               modifier="test", completed_at="2026-11-19T00:00:00+00:00"))
        db.flush()
        db.add(OptimizationDraft(run_id=run_id, candidate_id=1, name="待删除草稿", modifier="test"))
        db.add(ProcessRouteDraft(id=route_id, project_id=project["id"], source_revision=project["revision"],
                                 definition={}, preview={}, modifier="test"))
        db.commit()

    assert remove(client, project, confirmed=False).status_code == 422
    assert remove(client, project, revision=project["revision"] + 1).status_code == 409
    assert remove(client, project, code="OTHER-PROJECT").status_code == 409
    response = remove(client, project)
    assert response.status_code == 200, response.text
    assert client.get(f"/api/projects/{project['id']}").status_code == 404
    assert project["id"] not in {row["id"] for row in client.get("/api/projects").json()}
    assert client.get(f"/api/projects/{original['id']}").json() == original
    preserved = client.get(f"/api/projects/{copied['id']}").json()
    assert preserved["source_project_id"] is None
    for field in ("revision", "assignments", "stations", "resources", "result"):
        assert preserved[field] == copied[field]
    assert client.get(f"/api/projects/{copied['id']}/versions").json() == copy_versions
    with Session(engine) as db:
        assert db.get(Project, project["id"]) is None
        assert db.get(Project, copied["id"]).source_project_id is None
        for model in (Assignment, Station, Resource, ProjectVersion, ProjectOperationReference, OptimizationRun, ProcessRouteDraft):
            assert db.scalar(select(func.count()).select_from(model).where(model.project_id == project["id"])) == 0
        assert db.scalar(select(func.count()).select_from(OptimizationDraft).where(OptimizationDraft.run_id == run_id)) == 0
        assert db.scalar(select(func.count()).select_from(Operation)) == catalog_count


@pytest.mark.parametrize("archived", [False, True])
def test_delete_active_or_archived_project_after_running_search_finishes(system, archived):
    client, engine = system
    project = clone(client, sample(client)["id"], "DELETE-ARCHIVED" if archived else "DELETE-ACTIVE")
    if archived:
        response = client.put(f"/api/projects/{project['id']}/archive", json={"revision": project["revision"], "archived": True})
        assert response.status_code == 200
        project = client.get(f"/api/projects/{project['id']}").json()
    run_id = uuid4().hex
    with Session(engine) as db:
        db.add(OptimizationRun(id=run_id, project_id=project["id"], source_revision=project["revision"],
                               source_hash="test", snapshot={}, settings={}, status="RUNNING", modifier="test"))
        db.commit()
    blocked = remove(client, project)
    assert blocked.status_code == 409
    assert "求解" in blocked.json()["detail"]
    with Session(engine) as db:
        db.get(OptimizationRun, run_id).status = "COMPLETED"
        db.commit()
    assert remove(client, project).status_code == 200
    assert remove(client, project).status_code == 404


def test_project_delete_requires_write_permission_and_system_header(system):
    client, engine = system
    project = sample(client)
    with TestClient(create_app(engine, require_login=True)) as reader:
        reader.headers["X-Standard-Time"] = "1"
        assert reader.post("/api/auth/login", json={"username": "reader", "password": "TestSecret-421!"}).status_code == 200
        assert remove(reader, project).status_code == 403
    client.headers.pop("X-Standard-Time")
    assert remove(client, project).status_code == 403
    assert client.get(f"/api/projects/{project['id']}").status_code == 200
