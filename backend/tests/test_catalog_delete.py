from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.main import create_app
from app.models import (AuditLog, BalanceTemplate, ConfigurationPlan, Operation,
                        OptimizationRun, ProcessRouteDraft, ProjectVersion)
from test_system import get_operation, operation_body, project_body, sample, system


def unused_operation(client):
    source = get_operation(client, "PUMP-LD")
    response = client.post("/api/operations", json=operation_body(source, code="DELETE-TEST", name="Delete test"))
    assert response.status_code == 201
    return response.json()


def deletion(op, **changes):
    return {"code": op["code"], "version": op["version"], "confirmed": True, **changes}


def test_delete_unused_operation_cleans_audit_selection_and_export(system):
    client, engine = system
    op = unused_operation(client)
    op = client.put(f"/api/operations/{op['id']}", json=operation_body(op, seconds="7.125")).json()
    endpoint = f"/api/operations/{op['id']}"
    assert client.get(endpoint + "/history").json()
    assert client.request("DELETE", endpoint, json=deletion(op)).status_code == 200
    assert client.get("/api/operations", params={"q": op["code"]}).json()["total"] == 0
    assert op["id"] not in client.get("/api/operations/selection").json()["ids"]
    assert op["code"] not in client.get("/api/operations/export?format=csv").text
    assert client.get(endpoint + "/history").status_code == 404
    with Session(engine) as db:
        assert db.get(Operation, op["id"]) is None
        assert not list(db.scalars(select(AuditLog).where(AuditLog.operation_id == op["id"])))


def test_delete_requires_confirmation_matching_version_and_admin(system):
    client, engine = system
    op = unused_operation(client)
    endpoint = f"/api/operations/{op['id']}"
    for body, status in [(deletion(op, confirmed=False), 422), (deletion(op, version=99), 409),
                         (deletion(op, code="OTHER"), 409), ({}, 422)]:
        assert client.request("DELETE", endpoint, json=body).status_code == status
    with TestClient(create_app(engine, require_login=True), headers={"X-Standard-Time": "1"}) as reader:
        reader.post("/api/auth/login", json={"username": "reader", "password": "TestSecret-421!"})
        assert reader.request("DELETE", endpoint, json=deletion(op)).status_code == 403
    assert client.request("DELETE", "/api/operations/99999999", json=deletion(op)).status_code == 404
    assert get_operation(client, op["code"])["id"] == op["id"]


def test_schedule_assignment_ids_are_not_catalog_references(system):
    client, engine = system
    op = unused_operation(client)
    source = get_operation(client, "PUMP-LD")
    project = sample(client)
    with Session(engine) as db:
        db.add(OptimizationRun(id=uuid4().hex, project_id=project["id"], source_revision=1,
                               source_hash="test", snapshot={"assignments": [{"id": op["id"], "operation_id": source["id"]}]},
                               settings={}, status="COMPLETED", modifier="test",
                               output={"candidates": [{"schedule": [{"operation_id": op["id"]}]}]}))
        db.commit()
    assert client.request("DELETE", f"/api/operations/{op['id']}", json=deletion(op)).status_code == 200


def test_delete_blocks_current_and_historical_project_references(system):
    client, _ = system
    op = get_operation(client, "PUMP-LD")
    project = sample(client)
    endpoint = f"/api/operations/{op['id']}"
    assert client.request("DELETE", endpoint, json=deletion(op)).status_code == 409
    path = f"/api/projects/{project['id']}"
    body = project_body(project)
    body["assignments"] = [row for row in body["assignments"] if row["operation_id"] != op["id"]]
    saved = client.put(path, json=body)
    assert saved.status_code == 200, saved.text
    versions = client.get(path + "/versions").json()
    assert client.request("DELETE", endpoint, json=deletion(op)).status_code == 409
    assert client.get(path).json() == saved.json()
    assert client.get(path + "/versions").json() == versions
    assert client.get(path + "/export").status_code == 200


@pytest.mark.parametrize("kind", ["version", "route", "optimization", "template", "template_parent", "plan"])
def test_delete_blocks_saved_json_references(system, kind):
    client, engine = system
    op = unused_operation(client)
    project = sample(client)
    reference = {"operation_id": op["id"]}
    with Session(engine) as db:
        if kind == "version":
            version = db.scalar(select(ProjectVersion).where(ProjectVersion.project_id == project["id"]))
            version.configuration = {**version.configuration, "process_route": {"inactive": {"new:1": reference}}}
        elif kind == "route":
            db.add(ProcessRouteDraft(id=uuid4().hex, project_id=project["id"], source_revision=1,
                                     definition={"additions": {"new:1": reference}}, preview={}, modifier="test"))
        elif kind == "optimization":
            db.add(OptimizationRun(id=uuid4().hex, project_id=project["id"], source_revision=1,
                                   source_hash="test", snapshot={"assignments": [reference]}, settings={},
                                   status="COMPLETED", modifier="test", output={}))
        elif kind in {"template", "template_parent"}:
            rules = {str(op["id"]): {}} if kind == "template" else {"1": {"predecessor_operation_ids": [op["id"]]}}
            db.add(BalanceTemplate(category_id=op["category_id"], rules=rules, modifier="test"))
        else:
            db.add(ConfigurationPlan(name="test", source_project_code="test", source_revision=1,
                                     snapshot={"assignments": [reference]}))
        db.commit()
    response = client.request("DELETE", f"/api/operations/{op['id']}", json=deletion(op))
    assert response.status_code == 409, response.text
    assert "引用" in response.json()["detail"]
    assert get_operation(client, op["code"])["id"] == op["id"]
