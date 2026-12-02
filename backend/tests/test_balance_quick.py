from decimal import Decimal
from time import monotonic, sleep

from test_system import project_body, sample, system


def wait_run(client, path, run_id):
    end = monotonic() + 8
    while monotonic() < end:
        response = client.get(path + "/runs/" + run_id)
        assert response.status_code == 200, response.text
        data = response.json()
        if data["status"] != "RUNNING":
            return data
        sleep(.03)
    raise AssertionError("optimization did not finish")


def test_gly_one_click_optimizes_saved_baseline_without_review_flags(system):
    from sqlalchemy import select
    from sqlalchemy.orm import Session
    from app.models import OptimizationRun, ProjectVersion

    client, engine = system
    project = sample(client)
    path = f"/api/projects/{project['id']}/balance"
    with Session(engine) as db, db.begin():
        version = db.scalar(select(ProjectVersion).filter_by(project_id=project["id"], revision=project["revision"]))
        version.configuration = {**version.configuration, "balance": {"operations": {
            str(row["id"]): {"mode": "FIXED", "stations": [row["station"]], "confirmed": False}
            for row in project["assignments"]
        }}}
    preflight = client.get(path + "/quick")
    assert preflight.status_code == 200, preflight.text
    assert preflight.json()["pending_count"] == 0
    assert preflight.json()["movable_count"] > 0
    by_code = {row["code"]: row["id"] for row in project["assignments"]}
    required = [(by_code[parent], by_code[child]) for parent, child in (
        ("PUMP-LD", "PUMP-QC"), ("PUMP-QC", "PUMP-UL"),
        ("SWEDGE-LD", "SWEDGE-2P"), ("SWEDGE-2P", "SWEDGE-UL"),
        ("HLT-LD", "HLT-ICV-1P"), ("HLT-ICV-1P", "HLT-UL"),
        ("TURN-STRAP-Strap Boss", "TURN-UL"), ("Final inspection +10", "Loading FG to container(Rack)"),
    )]
    eligibility = preflight.json()["eligibility"]
    for parent, child in required:
        assert parent in eligibility[str(child)]["predecessors"]
    assert not eligibility[str(by_code["PAD-4PCS"])]["predecessors"]
    start = client.post(path + "/one-click", json={"revision": project["revision"]})
    assert start.status_code == 202, start.text
    run = wait_run(client, path, start.json()["id"])
    assert run["mode"] == "QUICK"
    assert not any(item["code"] in {"RESOURCE_TYPE", "UNCONFIRMED"} for item in run["output"]["issues"])
    assert any(item["validation_status"] == "PASSED" and Decimal(item["result"]["ct"]) < Decimal("69.5")
               for item in run["output"]["candidates"])
    for candidate in run["output"]["candidates"]:
        rank = {station: index for index, station in enumerate(project["stations"])}
        positions = {row["id"]: (rank[row["station"]], row["sequence"]) for row in candidate["assignments"]}
        assert all(positions[parent] < positions[child] for parent, child in required)
    for key in ("ct", "uph", "line_balance"):
        assert run["output"]["baseline"][key] == project["result"][key]
    assert run["output"]["solver_info"]["evaluations"] >= 1
    assert run["snapshot"]["standard_route_edges"]
    with Session(engine) as db, db.begin():
        old_run = db.get(OptimizationRun, run["id"])
        old_run.snapshot = {key: value for key, value in old_run.snapshot.items() if key != "standard_route_edges"}
    historic = client.get(path + "/runs/" + run["id"]).json()
    assert historic["template_stale"]
    rejected = client.post(path + f"/drafts/{run['drafts'][0]['id']}/apply",
                           json={"revision": project["revision"], "confirmed": True})
    assert rejected.status_code == 409
    after = client.get(f"/api/projects/{project['id']}").json()
    assert (after["revision"], after["assignments"], after["result"]) == (project["revision"], project["assignments"], project["result"])


def prepare_line(client, *, hlt=False, target_ct="60"):
    original = sample(client)
    pump = next(item for item in client.get("/api/categories").json() if item["code"] == "PUMP")
    ops = []
    for i, seconds in enumerate((10, 20, 30, 40), 1):
        response = client.post("/api/operations", json={"category_id": pump["id"], "code": f"V2-{i}",
                                                       "name": f"试验工序 {i}", "seconds": str(seconds)})
        assert response.status_code == 201, response.text
        ops.append(response.json())
    body = project_body(original, code="V2-LINE", name="一键优化验证", revision=None,
                        target_ct=target_ct, stations=["ST1", "ST2"], resources=[
                            dict(code="OP1", resource_type="OPERATOR"), dict(code="OP2", resource_type="OPERATOR"),
                        ], assignments=[dict(station="ST1" if i < 3 else "ST2", resource="OP1" if i < 3 else "OP2",
                                             operation_id=op["id"]) for i, op in enumerate(ops)])
    if hlt:
        body["stations"].append("ST3")
        body["resources"].append(dict(code="M1", resource_type="MACHINE"))
        hlt_id = next(row["operation_id"] for row in original["assignments"] if row["code"] == "HLT-ICV-1P")
        body["assignments"].append(dict(station="ST3", resource="M1", operation_id=hlt_id))
    created = client.post("/api/projects", json=body)
    assert created.status_code == 201, created.text
    project = created.json()
    path = f"/api/projects/{project['id']}/balance"
    saved = client.put(path + "/policy", json={"revision": 1, "policy": {"resources": {
        "OP1": {"station": "ST1", "qualified_categories": ["PUMP"]},
        "OP2": {"station": "ST2", "qualified_categories": ["PUMP"]},
    }}})
    assert saved.status_code == 200, saved.text
    rules = {str(op["id"]): {"operation_version": op["version"], "confirmed": True, "time_kind": "OPERATOR",
                            "mode": "ALL", "allow_move": True} for op in ops}
    return project, path, pump["id"], rules


def test_one_click_inherits_templates_saves_drafts_and_revalidates_template_version(system):
    client, _ = system
    project, path, category, rules = prepare_line(client)
    template = path + f"/templates/{category}"
    suggested = client.get(path + "/templates").json()
    assert len(suggested[0]["operations"]) == 4
    assert all(not entry["suggestion"]["confirmed"] for entry in suggested[0]["operations"])
    assert client.put(template, json={"revision": 0, "rules": rules}).status_code == 200
    view = client.get(path + "/quick").json()
    assert view["inherited_count"] == 4 and view["pending_count"] == 0
    assert all(len(item["stations"]) == 2 for item in view["eligibility"].values())
    started = client.post(path + "/one-click", json={"revision": 2})
    assert started.status_code == 202, started.text
    run = wait_run(client, path, started.json()["id"])
    assert run["status"] == "COMPLETED", run
    candidate = next(item for item in run["output"]["candidates"] if "MAX_BALANCE" in item["strategies"])
    assert candidate["validation_status"] == "PASSED"
    assert Decimal(candidate["result"]["ct"]) == Decimal(50)
    assert Decimal(candidate["result"]["line_balance"]) == Decimal(1)
    assert len(run["drafts"]) == len(run["output"]["candidates"])
    draft = next(item for item in run["drafts"] if item["candidate_id"] == candidate["id"])
    assert client.get(f"/api/projects/{project['id']}").json()["revision"] == 2
    assert client.put(template, json={"revision": 1, "rules": rules}).status_code == 200
    stale = client.post(path + f"/drafts/{draft['id']}/apply", json={"revision": 2, "confirmed": True})
    assert stale.status_code == 409
    started = client.post(path + "/one-click", json={"revision": 2})
    new = wait_run(client, path, started.json()["id"])
    applied = client.post(path + f"/drafts/{new['drafts'][0]['id']}/apply",
                          json={"revision": 2, "confirmed": True})
    assert applied.status_code == 200, applied.text
    assert applied.json()["revision"] == 3
    assert set((row["id"], row["seconds"]) for row in applied.json()["assignments"]) == set(
        (row["id"], row["seconds"]) for row in project["assignments"])
    assert client.get(path + "/quick").json()["inherited_count"] == 4


def test_one_click_keeps_a_real_type_mismatch_fixed(system):
    from sqlalchemy import select
    from sqlalchemy.orm import Session
    from app.models import ProjectVersion

    client, engine = system
    project, path, category, rules = prepare_line(client, hlt=True)
    hlt = next(row for row in project["assignments"] if row["code"] == "HLT-ICV-1P")
    with Session(engine) as db, db.begin():
        version = db.scalar(select(ProjectVersion).filter_by(project_id=project["id"], revision=2))
        version.configuration = {**version.configuration, "assignments": [
            {**row, "legacy_resource_type": "OPERATOR"} if row["id"] == hlt["id"] else row
            for row in version.configuration["assignments"]
        ]}
    assert client.put(path + f"/templates/{category}", json={"revision": 0, "rules": rules}).status_code == 200
    started = client.post(path + "/one-click", json={"revision": 2})
    assert started.status_code == 202, started.text
    run = wait_run(client, path, started.json()["id"])
    assert run["status"] == "COMPLETED", run
    assert run["drafts"]
    for candidate in run["output"]["candidates"]:
        assert candidate["validation_status"] == "PENDING"
        assert Decimal(candidate["result"]["ct"]) < Decimal(project["result"]["ct"])
        assert all(item["operation_id"] != hlt["id"] for item in candidate["diffs"])
        assert "MIN_STAFF" not in candidate["strategies"]
    response = client.post(path + f"/drafts/{run['drafts'][0]['id']}/apply", json={"revision": 2, "confirmed": True})
    assert response.status_code == 409 and "未通过应用校验" in response.json()["detail"]
    assert client.get(f"/api/projects/{project['id']}").json()["revision"] == 2


def test_project_override_and_reusable_template_are_isolated(system):
    client, _ = system
    project, path, category, rules = prepare_line(client)
    assert client.put(path + f"/templates/{category}", json={"revision": 0, "rules": rules}).status_code == 200
    copy = client.post(f"/api/projects/{project['id']}/clone", json={"code": "V2-COPY", "name": "模板复用"}).json()
    copy_path = f"/api/projects/{copy['id']}/balance"
    assert client.get(copy_path + "/quick").json()["inherited_count"] == 4
    row = copy["assignments"][0]
    active = client.get(copy_path).json()
    active["policy"]["operations"][str(row["id"])].update(template_override=True, mode="FIXED", stations=[row["station"]])
    response = client.put(copy_path + "/policy", json={"revision": 1, "policy": active["policy"]})
    assert response.status_code == 200, response.text
    view = client.get(copy_path + "/quick").json()
    assert view["inherited_count"] == 3 and view["pending_count"] == 0
    assert view["eligibility"][str(row["id"])]["stations"] == [row["station"]]
    assert client.get(path + "/quick").json()["inherited_count"] == 4


def test_template_edges_are_separate_from_project_dependencies_after_publication(system):
    from sqlalchemy.orm import Session
    from app.balance_routes import from_snapshot
    from app.balance_templates import optimization_snapshot, publication_policy
    from app.projects import exact_json

    client, engine = system
    project, path, category, rules = prepare_line(client)
    source = client.get(f"/api/projects/{project['id']}").json()
    first, second, third, fourth = source["assignments"]
    third["predecessors"] = [second["sequence"]]
    rules[str(second["operation_id"])]["predecessor_operation_ids"] = [first["operation_id"]]
    url = path + f"/templates/{category}"
    assert client.put(url, json={"revision": 0, "rules": rules}).status_code == 200
    with Session(engine) as db:
        effective = optimization_snapshot(db, source, one_click=True)
        plan = from_snapshot(effective)
        assert plan.predecessors[second["id"]] == {first["id"]}
        assert plan.predecessors[third["id"]] == {second["id"]}
        result, rows, errors = plan.evaluate((*plan.original[:2], ("ST2", "OP2"), plan.original[3]), Decimal(100))
        assert not errors and result["target_met"]
        policy = publication_policy(source, plan, rows, result, effective["quick"])
    assert policy["generated_predecessors"] == {str(second["id"]): [first["id"]]}
    assert policy["project_predecessors"] == {str(third["id"]): [second["id"]]}
    rules[str(second["operation_id"])]["predecessor_operation_ids"] = []
    assert client.put(url, json={"revision": 1, "rules": rules}).status_code == 200
    published = exact_json({**source, "assignments": rows, "balance": policy})
    with Session(engine) as db:
        next_plan = from_snapshot(optimization_snapshot(db, published, one_click=True))
    assert next_plan.predecessors[second["id"]] == set()
    assert next_plan.predecessors[third["id"]] == {second["id"]}
    assert all(row["seconds"] == plan.rows[row["id"]]["seconds"] for row in rows)


def test_incomplete_enabled_template_group_is_reported(system):
    client, _ = system
    project, path, category, rules = prepare_line(client)
    first, second, _, _ = project["assignments"]
    rules[str(first["operation_id"])]["group"] = "paired"
    rules[str(second["operation_id"])]["group"] = "paired"
    rules[str(second["operation_id"])]["confirmed"] = False
    assert client.put(path + f"/templates/{category}", json={"revision": 0, "rules": rules}).status_code == 200
    view = client.get(path + "/quick").json()
    assert not view["eligibility"][str(first["id"])]["movable"]
    assert any(item["code"] == "TEMPLATE_REVIEW" for item in view["issues"])
    raw = client.get(path).json()
    del raw["policy"]["resources"]["OP1"]
    assert client.put(path + "/policy", json={"revision": 2, "policy": raw["policy"]}).status_code == 200
    view = client.get(path + "/quick").json()
    assert not view["eligibility"][str(first["id"])]["movable"]
    assert any(item["code"] == "TEMPLATE_REVIEW" for item in view["issues"])



def test_one_click_searches_staff_candidate_only_with_verified_resources(system):
    client, _ = system
    project, path, category, rules = prepare_line(client, target_ct="100")
    assert client.put(path + f"/templates/{category}", json={"revision": 0, "rules": rules}).status_code == 200
    assert client.get(path + "/quick").json()["staff_ready"]
    started = client.post(path + "/one-click", json={"revision": 2})
    assert started.status_code == 202, started.text
    run = wait_run(client, path, started.json()["id"])
    staff = next(candidate for candidate in run["output"]["candidates"] if "MIN_STAFF" in candidate["strategies"])
    assert staff["validation_status"] == "PASSED"
    assert staff["result"]["operator_count"] == 1
    assert Decimal(staff["result"]["ct"]) == Decimal(100)
    assert staff["result"]["target_met"]
    assert client.get(f"/api/projects/{project['id']}").json()["revision"] == 2
