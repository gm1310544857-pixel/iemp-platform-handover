from decimal import Decimal as D

import pytest

from app.balance import BalanceProblem, solve
from app.balance_schema import BalancePolicy, SolveSettings

from test_system import project_body, sample, system


def fixture(times=("10", "20", "30", "40"), stations=("ST2", "ST10")):
    rows = [dict(id=i, operation_id=1, code="SAME", category="A", name="作业",
                 seconds=seconds, sequence=i, station=stations[0 if i <= 3 else -1],
                 resource="OP1" if i <= 3 else "OP2", predecessors=None)
            for i, seconds in enumerate(times, 1)]
    return dict(target_ct="60", stations=list(stations),
                resources=[dict(code="OP1", resource_type="OPERATOR"),
                           dict(code="OP2", resource_type="OPERATOR")], assignments=rows)


def policy_for(config):
    return {
        "operations": {str(row["id"]): {"mode": "ALL", "confirmed": True, "time_kind": "OPERATOR"}
                       for row in config["assignments"]},
        "resources": {"OP1": {"station": config["stations"][0], "qualified_categories": ["A"]},
                      "OP2": {"station": config["stations"][-1], "qualified_categories": ["A"]}},
    }


def problem(config, policy):
    return BalanceProblem(config, BalancePolicy.model_validate(policy))


def test_real_project_baseline_and_hlt(system):
    client, _ = system
    project = sample(client)
    view = client.get(f"/api/projects/{project['id']}/balance").json()
    baseline = view["baseline"]
    for key in ("ct", "uph", "line_balance", "operator_count", "bottleneck_stations", "bottleneck_operators"):
        assert baseline[key] == project["result"][key]
    assert (len(project["assignments"]), len(project["stations"]), len(project["resources"])) == (19, 5, 6)
    assert D(baseline["ct"]) == D("69.5")
    assert round(D(baseline["uph"]), 2) == D("51.80")
    assert round(D(baseline["line_balance"]) * 100, 2) == D("68.35")
    hlt = next(row for row in project["assignments"] if row["code"] == "HLT-ICV-1P")
    assert hlt["legacy_resource_type"] == "MACHINE"
    assert not any(i["code"] == "RESOURCE_TYPE" and i["operation_id"] == hlt["id"] for i in view["issues"])
    assert view["staff_ready"]


def test_small_case_improves_reproducibly_and_respects_move_limit():
    config = fixture()
    plan = problem(config, policy_for(config))
    settings = SolveSettings(max_moves=1, allow_reassign=True)
    result = solve(plan, settings)
    assert result["baseline"]["ct"] == D(60)
    assert result["baseline"]["line_balance"] == D(100) / D(120)
    assert result["candidates"][0]["result"]["ct"] == D(50)
    assert result["candidates"][0]["result"]["line_balance"] == D(1)
    assert len(result["candidates"][0]["diffs"]) == 1
    assert result["candidates"] == solve(plan, settings)["candidates"]
    assert solve(plan, SolveSettings(max_moves=0))["status"] == "NO_IMPROVEMENT"


def test_transitive_precedence_and_station_sort_order():
    config = fixture(stations=("ST1", "ST2", "ST3", "ST4", "ST10"))
    config["resources"] = [dict(code=f"OP{i}", resource_type="OPERATOR") for i in range(1, 6)]
    policy = policy_for(config)
    policy["resources"] = {f"OP{i}": {"station": station, "qualified_categories": ["A"]}
                           for i, station in enumerate(config["stations"], 1)}
    ops = policy["operations"]
    ops["1"].update(mode="FIXED", stations=["ST2"])
    ops["2"].update(predecessors=[1])
    ops["3"].update(mode="FIXED", stations=["ST4"], predecessors=[2])
    plan = problem(config, policy)
    assert plan.ancestors[3] == {1, 2}
    assert plan.eligibility[2]["stations"] == ["ST2", "ST3", "ST4"]
    assert "前置" in plan.eligibility[2]["excluded"]["ST1"]
    assert "后续" in plan.eligibility[2]["excluded"]["ST10"]
    ops["1"]["predecessors"] = [3]
    assert any(i["code"] == "CYCLE" for i in problem(config, policy).issues)


def test_equipment_capabilities_and_locks():
    config = fixture()
    config["resources"].append(dict(code="M1", resource_type="MACHINE"))
    config["assignments"][0]["resource"] = "M1"
    policy = policy_for(config)
    policy["operations"]["1"].update(time_kind="MACHINE", capabilities=["SWEDGE"])
    policy["resources"]["M1"] = {"station": "ST2", "capabilities": ["SWEDGE"]}
    assert problem(config, policy).eligibility[1]["stations"] == ["ST2"]
    config["resources"].append(dict(code="M2", resource_type="MACHINE"))
    policy["resources"]["M2"] = {"station": "ST10", "capabilities": ["SWEDGE"]}
    assert problem(config, policy).eligibility[1]["stations"] == ["ST2", "ST10"]
    policy["operations"]["1"]["locked"] = True
    assert problem(config, policy).eligibility[1]["stations"] == ["ST2"]
    policy["operations"]["1"]["capabilities"] = ["HLT"]
    assert solve(problem(config, policy), SolveSettings())["status"] == "INFEASIBLE"


def test_decimal_serial_schedule_and_verified_parallelism():
    config = fixture(("23.5", "0.001", "10", "1"))
    config["resources"].append(dict(code="M1", resource_type="MACHINE"))
    config["assignments"][1]["resource"] = "M1"
    policy = policy_for(config)
    policy["operations"]["2"].update(time_kind="MACHINE", capabilities=["TEST"])
    policy["resources"]["M1"] = {"station": "ST2", "capabilities": ["TEST"]}
    serial = problem(config, policy)
    result, rows, issues = serial.evaluate(serial.original, D(60))
    assert not issues and result["ct"] == D("33.501")
    assert result["operators"][0]["workload"] == D("33.5")
    assert result["machines"][0]["workload"] == D("0.001")
    assert rows[1]["predecessors"] == []
    assert result["serial_stations"] == ["ST2", "ST10"]
    policy["parallel_stations"] = ["ST2"]
    parallel = problem(config, policy)
    result, _, issues = parallel.evaluate(parallel.original, D(60))
    assert not issues and result["ct"] == D("33.5")
    assert solve(serial, SolveSettings(target_ct="1"))["status"] == "INFEASIBLE"


def test_staff_uses_existing_assignments_and_meets_target():
    config = fixture()
    policy = policy_for(config)
    assert problem(config, {}).staff_ready
    constrained = solve(problem(config, {}), SolveSettings(strategy="MIN_STAFF", allow_reassign=True))
    assert all("MIN_STAFF" not in candidate["strategies"] for candidate in constrained["candidates"])
    assert problem(config, policy).staff_ready
    result = solve(problem(config, policy), SolveSettings(strategy="MIN_STAFF", target_ct="100", allow_reassign=True))
    assert result["candidates"][0]["result"]["operator_count"] == 1
    assert result["candidates"][0]["result"]["ct"] == D(100)


def test_version_draft_application_rollback_and_clone(system):
    client, _ = system
    source = sample(client)
    op = source["assignments"][0]["operation_id"]
    payload = project_body(source, code="BALANCE-INTEGRATION", target_ct="60", revision=None,
                           stations=["ST2", "ST10"],
                           resources=[dict(code=code, resource_type="OPERATOR") for code in ("OP1", "OP2")],
                           assignments=[dict(station="ST2" if i < 3 else "ST10", resource="OP1" if i < 3 else "OP2",
                                             operation_id=op) for i in range(4)])
    create = client.post("/api/projects", json=payload)
    assert create.status_code == 201
    original = create.json()
    key = original["id"]
    base = f"/api/projects/{key}"
    config = f"{base}/balance"
    category = original["assignments"][0]["category"]
    policy = policy_for(original)
    for binding in policy["resources"].values():
        binding["qualified_categories"] = [category]
    op1, op2 = [str(row["id"]) for row in original["assignments"][:2]]
    invalid = {**policy, "operations": {**policy["operations"],
               op1: {**policy["operations"][op1], "predecessors": [int(op2)]},
               op2: {**policy["operations"][op2], "predecessors": [int(op1)]}}}
    assert client.put(config + "/policy", json={"revision": 1, "policy": invalid}).status_code == 422
    saved = client.put(config + "/policy", json={"revision": 1, "policy": policy})
    assert saved.status_code == 200, saved.text
    rev = saved.json()["revision"]
    cloned = client.post(base + "/clone", json={"code": "BALANCE-CLONE", "name": "复制"}).json()
    cloned_view = client.get(f'/api/projects/{cloned["id"]}/balance').json()
    assert set(cloned_view["policy"]["operations"]) == {str(row["id"]) for row in cloned["assignments"]}
    assert client.get(f'/api/projects/{cloned["id"]}/balance/runs').json() == []

    from time import sleep
    start = client.post(config + "/runs", json={"revision": rev, "settings": {"allow_reassign": True}})
    assert start.status_code == 202, start.text
    run_id = start.json()["id"]
    for _ in range(100):
        run = client.get(f"{config}/runs/{run_id}").json()
        if run["status"] != "RUNNING":
            break
        sleep(.03)
    assert run["status"] == "COMPLETED", run
    endpoint = f"{config}/runs/{run_id}/candidates/1/drafts"
    draft = client.post(endpoint, json={"name": "优化草稿"}).json()
    assert client.get(base).json()["revision"] == rev
    assert client.post(f"{config}/drafts/{draft['id']}/apply", json={"revision": rev}).status_code == 422
    applied = client.post(f"{config}/drafts/{draft['id']}/apply", json={"revision": rev, "confirmed": True})
    assert applied.status_code == 200, applied.text
    assert D(applied.json()["result"]["ct"]) < D(original["result"]["ct"])
    published = applied.json()
    assert {row["id"] for row in published["assignments"]} == {row["id"] for row in original["assignments"]}
    assert all(not row["predecessors"] for row in published["assignments"])
    manual = project_body(published)
    manual["assignments"].reverse()
    preview = client.post(base + "/preview", json={key: value for key, value in manual.items()
                          if key in {"revision", "stations", "resources", "assignments", "target_ct"}}).json()
    assert preview["ct"] == published["result"]["ct"] and not preview["errors"]
    assert client.post(f"{config}/drafts/{draft['id']}/apply",
                       json={"revision": rev + 1, "confirmed": True}).status_code == 409
    restored = client.post(config + "/restore", json={"revision": rev + 1, "source_revision": rev, "confirmed": True})
    assert restored.status_code == 200, restored.text
    assert restored.json()["assignments"] == original["assignments"]
    assert client.get(base + "/versions/1").json()["configuration"]["assignments"] == original["assignments"]


def test_only_locked_work_cannot_be_reassigned():
    config = fixture()
    policy = policy_for(config)
    policy["operations"]["1"]["locked"] = True
    policy["operations"]["2"]["confirmed"] = False
    assert problem(config, policy).options[1] == (("ST2", "OP1"),)
    assert problem(config, policy).options[2] == (("ST2", "OP1"), ("ST10", "OP2"))
    for rule in policy["operations"].values():
        rule["locked"] = True
    assert solve(problem(config, policy), SolveSettings(allow_reassign=True))["status"] == "NO_IMPROVEMENT"


def test_cross_station_resource_conflict_and_linked_group():
    config = fixture()
    config["assignments"][-1]["resource"] = "OP1"
    plan = problem(config, {})
    assert any(item["code"] == "SHARED_RESOURCE" for item in plan.issues)
    assert not solve(plan, SolveSettings())["candidates"]
    config["assignments"][-1]["resource"] = "OP2"
    policy = policy_for(config)
    policy["operations"]["1"]["group"] = "unit"
    policy["operations"]["2"]["group"] = "unit"
    plan = problem(config, policy)
    moved = (("ST10", "OP2"), *plan.original[1:])
    assert any(item["code"] == "GROUP" for item in plan.evaluate(moved, D(60))[2])
    assert all(key != (0, 1) for key, _ in plan.moves(SolveSettings()))
    assert any(key == (0, 1) for key, _ in plan.moves(SolveSettings(allow_reassign=True, allow_groups=True)))


def test_saved_predecessors_apply_directly_and_invalid_times_block_candidates():
    config = fixture()
    policy = policy_for(config)
    policy["operations"]["2"].update(confirmed=False, predecessors=[1])
    plan = problem(config, policy)
    assert plan.proposed[2] == {1}
    assert plan.predecessors[2] == {1}
    assert not plan.immovable(1) and not plan.immovable(2)
    bad_order = (("ST10", "OP2"), *plan.original[1:])
    assert any(item["code"] == "PRECEDENCE" for item in plan.evaluate(bad_order, D(60))[2])
    config["assignments"][0]["seconds"] = None
    assert any(item["code"] == "INVALID_TIME" for item in problem(config, {}).issues)
    config["assignments"][1]["id"] = config["assignments"][0]["id"]
    assert any(item["code"] == "INTEGRITY" for item in problem(config, {}).issues)


def test_search_cancellation_and_timeout():
    plan = problem(fixture(), policy_for(fixture()))
    assert solve(plan, SolveSettings(), cancelled=lambda: True)["status"] == "CANCELLED"
    assert solve(plan, SolveSettings(), time_limit=0)["solver_info"]["stop"] == "LIMIT"


@pytest.mark.parametrize("count", [19, 50, 100])
def test_bounded_performance_case(count):
    stations = [f"ST{i}" for i in range(1, 6)]
    config = fixture(tuple("1.125" for _ in range(count)), tuple(stations))
    config["resources"] = [dict(code=f"OP{i}", resource_type="OPERATOR") for i in range(1, 6)]
    for i, row in enumerate(config["assignments"]):
        station = 0 if i < count // 2 else (i % 4) + 1
        row.update(station=stations[station], resource=f"OP{station + 1}")
    policy = policy_for(config)
    policy["resources"] = {f"OP{i}": {"station": station, "qualified_categories": ["A"]}
                           for i, station in enumerate(stations, 1)}
    output = solve(problem(config, policy), SolveSettings(allow_reassign=True, max_moves=3))
    print(f'{count} operations: {output["solver_info"]}')
    assert output["status"] == "COMPLETED"
    assert output["candidates"][0]["result"]["ct"] < output["baseline"]["ct"]
    assert output["solver_info"]["elapsed_ms"] < 5000


def test_legacy_hlt_type_survives_ordinary_save_and_clone(system):
    from sqlalchemy import select
    from sqlalchemy.orm import Session
    from app.models import Assignment, ProjectVersion

    client, engine = system
    original = sample(client)
    key = original["id"]
    with Session(engine) as db, db.begin():
        hlt = next(row for row in original["assignments"] if row["code"] == "HLT-ICV-1P")
        db.get(Assignment, hlt["id"]).legacy_resource_type = "OPERATOR"
        version = db.scalar(select(ProjectVersion).filter_by(project_id=key, revision=original["revision"]))
        config = version.configuration
        version.configuration = {**config, "assignments": [
            {name: value for name, value in row.items() if name != "legacy_resource_type"}
            for row in config["assignments"]
        ]}
    copied = client.post(f"/api/projects/{key}/clone", json={"code": "OLD-CLONE", "name": "旧配置复制"}).json()
    assert client.put(f"/api/projects/{key}", json=project_body(original)).status_code == 200
    for project_id in (key, copied["id"]):
        issues = client.get(f"/api/projects/{project_id}/balance").json()["issues"]
        assert any(item["code"] == "RESOURCE_TYPE" and "HLT-ICV-1P" in item["message"] for item in issues)


def test_lock_keeps_current_station_and_group_is_enforced():
    config = fixture()
    policy = policy_for(config)
    policy["operations"]["1"].update(mode="FIXED", stations=["ST10"], locked=True, group="pending")
    policy["operations"]["4"].update(group="pending", confirmed=False)
    plan = problem(config, policy)
    assert plan.options[1] == (("ST2", "OP1"),)
    assert not plan.immovable(4)
    assert plan.groups["pending"] == [1, 4]
    assert plan.options[4] == (("ST2", "OP1"),)


def test_verified_parallel_is_limited_to_the_reviewed_workload():
    config = fixture()
    config["resources"].append(dict(code="M1", resource_type="MACHINE"))
    config["assignments"][1]["resource"] = "M1"
    policy = policy_for(config)
    policy["operations"]["2"].update(time_kind="MACHINE", capabilities=["TEST"])
    policy["resources"]["M1"] = {"station": "ST2", "capabilities": ["TEST"]}
    policy["parallel_stations"] = ["ST2"]
    plan = problem(config, policy)
    result, _, errors = plan.evaluate(plan.original, D(120))
    assert not errors and "ST2" not in result["serial_stations"]
    arrival = (*plan.original[:-1], ("ST2", "OP1"))
    result, _, errors = plan.evaluate(arrival, D(120))
    assert not errors and result["ct"] == D(100)
    assert "ST2" in result["serial_stations"]


@pytest.mark.parametrize("has_schedule_edge", [False, True])
def test_legacy_generated_predecessors_load_and_survive_version_writes(system, has_schedule_edge):
    from sqlalchemy import select
    from sqlalchemy.orm import Session

    from app.cycle import calculate
    from app.models import Assignment, ProjectVersion
    from app.projects import exact_json

    client, engine = system
    original = sample(client)
    key = original["id"]
    base = f"/api/projects/{key}"
    endpoint = base + "/balance"
    with Session(engine) as db, db.begin():
        version = db.scalar(select(ProjectVersion).filter_by(project_id=key, revision=original["revision"]))
        config = version.configuration
        machine = next(row for row in config["assignments"] if row["code"] == "HLT-ICV-1P")
        pad = next(row for row in config["assignments"] if row["code"] == "PAD-4PCS")
        generated = {str(pad["id"]): [machine["id"]]} if has_schedule_edge else {}
        rows = [{**row, "predecessors": [machine["sequence"]]} if has_schedule_edge and row["id"] == pad["id"] else row
                for row in config["assignments"]]
        if has_schedule_edge:
            db.get(Assignment, pad["id"]).predecessors = [machine["sequence"]]
        version.configuration = {**config, "assignments": rows, "balance": {
            "schema_version": 1, "operations": {}, "resources": {}, "parallel_stations": [],
            "generated_predecessors": generated,
        }}
        version.result = exact_json(calculate(config["stations"], {r["code"]: r["resource_type"] for r in config["resources"]},
                                   [{**row, "seconds": D(row["seconds"])} for row in rows], D(config["target_ct"])))

    historic = client.get(base + "/versions/1").json()

    def check_view(path, operation_id):
        response = client.get(path)
        assert response.status_code == 200, response.text
        view = response.json()
        assert view["baseline"]["stations"] == historic["result"]["stations"]
        assert view["baseline"]["ct"] == historic["result"]["ct"]
        assert view["eligibility"][str(operation_id)]["predecessors"] == []
        assert not any(issue["code"] == "RESOURCE_TYPE" and "HLT-ICV-1P" in issue["message"] for issue in view["issues"])
        assert "generated_predecessors" not in view["policy"]
        return view

    view = check_view(endpoint, pad["id"])
    forged = {**view["policy"], "generated_predecessors": generated}
    assert client.put(endpoint + "/policy", json={"revision": 1, "policy": forged}).status_code == 422
    saved = client.put(endpoint + "/policy", json={"revision": 1, "policy": view["policy"]})
    assert saved.status_code == 200, saved.text
    check_view(endpoint, pad["id"])
    assert client.get(base).json()["balance"].get("generated_predecessors", {}) == generated

    active = client.get(base).json()
    manual = client.put(base, json=project_body(active, remark="兼容性复测"))
    assert manual.status_code == 200, manual.text
    check_view(endpoint, pad["id"])

    clone = client.post(base + "/clone", json={"code": "LEGACY-BALANCE", "name": "旧版本兼容"})
    assert clone.status_code == 201, clone.text
    copy = clone.json()
    new_pad = next(row for row in copy["assignments"] if row["code"] == "PAD-4PCS")
    new_machine = next(row for row in copy["assignments"] if row["code"] == "HLT-ICV-1P")
    check_view(f'/api/projects/{copy["id"]}/balance', new_pad["id"])
    assert copy["balance"].get("generated_predecessors", {}) == (
        {str(new_pad["id"]): [new_machine["id"]]} if has_schedule_edge else {}
    )

    restored = client.post(endpoint + "/restore", json={"revision": 3, "source_revision": 1, "confirmed": True})
    assert restored.status_code == 200, restored.text
    check_view(endpoint, pad["id"])
    assert client.get(base + "/versions/1").json() == historic
