from decimal import Decimal
from io import BytesIO
from urllib.parse import unquote

import pytest
from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import OptimizationRun, ProjectVersion
from app.projects import upgrade_saved_results
from test_balance_quick import wait_run
from test_system import get_operation, project_body, system


def create_line(client, target, assignments, *, movable=()):
    stations = list(dict.fromkeys(point for _, point, _ in assignments))
    resources = list(dict.fromkeys(resource for _, _, resource in assignments))
    response = client.post("/api/projects", json={
        "code": "PERIODIC-TEST", "name": "Periodic optimization test", "target_ct": target,
        "stations": stations,
        "resources": [
            {"code": code, "resource_type": "OPERATOR" if code.startswith("OP") else "MACHINE"}
            for code in resources
        ],
        "assignments": [
            {"operation_id": get_operation(client, name)["id"], "station": point, "resource": resource}
            for name, point, resource in assignments
        ],
    })
    assert response.status_code == 201, response.text
    project = response.json()
    path = f"/api/projects/{project['id']}"
    categories = sorted({row["category"] for row in project["assignments"]})
    bindings = {
        resource: {"station": point, **({"qualified_categories": categories} if resource.startswith("OP") else {})}
        for _, point, resource in assignments
    }
    constraints = {
        str(row["id"]): {
            "mode": "ALL" if row["code"] in movable else "FIXED",
            "stations": [] if row["code"] in movable else [row["station"]],
            "confirmed": True,
        }
        for row in project["assignments"]
    }
    policy = client.put(path + "/balance/policy", json={
        "revision": project["revision"], "policy": {"resources": bindings, "operations": constraints},
    })
    assert policy.status_code == 200, policy.text
    return client.get(path).json(), path


def route_draft(client, path, project, edges):
    keys = {row["id"]: row.get("route_key") or f"o:{row['id']}" for row in project["assignments"]}
    response = client.post(path + "/route/drafts", json={
        "revision": project["revision"],
        "definition": {"confirmed": True, "edges": [[keys[parent], keys[child]] for parent, child in edges]},
    })
    assert response.status_code == 201, response.text
    return response.json()


def publish_route(client, path, project, draft):
    response = client.post(path + f"/route/drafts/{draft['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert response.status_code == 200, response.text
    return response.json()


def periodic_view(client, path):
    response = client.get(path + "/balance/periodic")
    assert response.status_code == 200, response.text
    return response.json()


def periodic_run(client, path, revision, mode, **settings):
    settings.setdefault("max_labor_balance_pct", "100")
    response = client.post(path + "/balance/periodic/runs", json={
        "revision": revision, "mode": mode, **settings,
    })
    assert response.status_code == 202, response.text
    assert response.json()["mode"] == "PERIODIC"
    return wait_run(client, path + "/balance", response.json()["id"])


def test_periodic_labor_balance_limit_applies_during_staff_search(system):
    client, _ = system
    project, path = create_line(client, "15", [("PUMP-LD", "ST1", "OP1"), ("SWEDGE-LD", "ST2", "OP2")])
    response = client.post(path + "/balance/periodic/runs", json={"revision": project["revision"], "mode": "MIN_STAFF"})
    assert response.status_code == 202, response.text
    assert Decimal(response.json()["settings"]["max_labor_balance_pct"]) == 85
    run = wait_run(client, path + "/balance", response.json()["id"])
    result = run["output"]["candidates"][0]["result"]
    assert result["operator_count"] == 2
    assert Decimal(result["line_balance"]) <= Decimal("0.85")
    assert Decimal(result["ct"]) <= 15
    rejected = periodic_run(client, path, project["revision"], "MIN_STAFF", target_staff=1, max_labor_balance_pct="85")
    assert rejected["status"] == "INFEASIBLE"
    assert any("85%" in issue["message"] for issue in rejected["output"]["issues"])
    uncapped = periodic_run(client, path, project["revision"], "MIN_STAFF", max_labor_balance_pct="100")
    assert uncapped["output"]["candidates"][0]["result"]["operator_count"] == 1


@pytest.mark.parametrize(("mode", "stations", "staff", "expected_stations", "expected_staff"), [
    ("MIN_STAFF", None, None, 2, 1),
    ("MIN_STAFF", None, 2, 2, 2),
    ("MIN_STATIONS", None, None, 1, 2),
    ("STAFF_FIRST", 1, None, 1, 1),
    ("STATIONS_FIRST", None, 2, 1, 2),
    ("PARETO", 1, 2, 1, 2),
])
def test_periodic_optimization_with_automatic_or_exact_count_targets(
        system, monkeypatch, mode, stations, staff, expected_stations, expected_staff):
    from app import periodic_solver

    client, _ = system
    project, path = create_line(client, "20", [
        ("PUMP-LD", "ST1", "OP1"), ("SWEDGE-LD", "ST2", "OP2"),
    ])
    solve = periodic_solver.solve_periodic
    budgets = []

    def observe_budget(**options):
        if options["mode"] == mode:
            budgets.append(options.get("time_limit", 5))
        return solve(**options)

    monkeypatch.setattr(periodic_solver, "solve_periodic", observe_budget)
    run = periodic_run(client, path, project["revision"], mode, target_stations=stations, target_staff=staff)
    assert run["status"] == "COMPLETED", run["output"]
    expected_budget = 30 if mode in {"STAFF_FIRST", "STATIONS_FIRST", "PARETO"} else 5
    assert budgets[0] == expected_budget
    assert run["output"]["solver_info"]["time_limit_seconds"] == expected_budget
    candidate, = run["output"]["candidates"]
    assert len(candidate["station_groups"]) == expected_stations
    assert candidate["result"]["operator_count"] == expected_staff
    assert Decimal(candidate["result"]["ct"]) <= Decimal(20)
    if stations is not None:
        assert run["settings"]["target_stations"] == stations
    if staff is not None:
        assert run["settings"]["target_staff"] == staff
        draft = save_candidate(client, path, run, candidate)
        applied = client.post(path + f"/balance/drafts/{draft['id']}/apply", json={
            "revision": project["revision"], "confirmed": True,
        })
        assert applied.status_code == 200, applied.text
        assert applied.json()["result"]["operator_count"] == staff


def test_periodic_optimization_does_not_relax_infeasible_manual_counts(system):
    client, _ = system
    project, path = create_line(client, "7", [
        ("PUMP-LD", "ST1", "OP1"), ("SWEDGE-LD", "ST2", "OP2"),
    ])
    run = periodic_run(client, path, project["revision"], "MIN_STAFF", target_staff=1)
    assert run["status"] == "INFEASIBLE"
    assert not run["output"]["candidates"]
    assert any("目标 1 人" in issue["message"] for issue in run["output"]["issues"])
    for settings in ({"mode": "MIN_STAFF", "target_staff": 0}, {"mode": "BOTTLENECK", "target_stations": 1}):
        response = client.post(path + "/balance/periodic/runs", json={"revision": project["revision"], **settings})
        assert response.status_code == 422, response.text


def save_candidate(client, path, run, candidate):
    response = client.post(path + f"/balance/runs/{run['id']}/candidates/{candidate['id']}/drafts",
                           json={"name": "周期排程候选"})
    assert response.status_code == 201, response.text
    return response.json()


def interval(segment):
    start = Decimal(segment["start"])
    return start, start + Decimal(segment["seconds"])


def inspection_line(client, target):
    project, path = create_line(client, target, [
        ("HLT-LD", "ST1", "OP1"), ("HLT-ICV-1P", "ST1", "M1"),
        ("HLT-UL", "ST1", "OP1"), ("PUMP-LD", "ST2", "OP2"),
    ])
    load, machine, unload, _ = [row["id"] for row in project["assignments"]]
    draft = route_draft(client, path, project, [(load, machine), (machine, unload)])
    return publish_route(client, path, project, draft), path


@pytest.mark.parametrize("legacy_projection", [False, True])
def test_route_publish_can_reverse_priority_with_saved_operation_rules(system, legacy_projection):
    client, engine = system
    project, path = create_line(client, "20", [
        ("PUMP-LD", "ST1", "OP1"), ("HLT-LD", "ST1", "OP2"),
    ])
    left, right = [row["id"] for row in project["assignments"]]
    project = publish_route(client, path, project, route_draft(client, path, project, [(left, right)]))
    if legacy_projection:
        # Older publication copied the route-derived local edge into an unconfirmed rule.
        with Session(engine) as db, db.begin():
            version = db.scalar(select(ProjectVersion).filter_by(project_id=project["id"], revision=project["revision"]))
            config = version.configuration
            rules = config["balance"]["operations"]
            version.configuration = {**config, "balance": {**config["balance"], "operations": {
                **rules, str(right): {**rules[str(right)], "predecessors": [left], "confirmed": False},
            }}}

    project = publish_route(client, path, project, route_draft(client, path, project, [(right, left)]))
    assert [row["id"] for row in project["assignments"]] == [right, left]
    problem = client.get(path + "/balance").json()
    assert problem["eligibility"][str(left)]["predecessors"] == [right]
    assert not problem["eligibility"][str(right)]["predecessors"]


def test_route_edit_preserves_separately_confirmed_policy_precedence(system):
    client, _ = system
    project, path = create_line(client, "20", [
        ("PUMP-LD", "ST1", "OP1"), ("HLT-LD", "ST1", "OP2"),
    ])
    left, right = [row["id"] for row in project["assignments"]]
    project = publish_route(client, path, project, route_draft(client, path, project, [(left, right)]))
    policy = client.get(path + "/balance").json()["policy"]
    policy["operations"][str(right)]["predecessors"] = [left]
    saved = client.put(path + "/balance/policy", json={"revision": project["revision"], "policy": policy})
    assert saved.status_code == 200, saved.text
    project = client.get(path).json()
    keys = {row["id"]: row["route_key"] for row in project["assignments"]}
    reversed_route = client.post(path + "/route/drafts", json={
        "revision": project["revision"], "definition": {"confirmed": True, "edges": [[keys[right], keys[left]]]},
    })
    assert reversed_route.status_code == 422
    assert client.get(path + "/balance").json()["eligibility"][str(right)]["predecessors"] == [left]


def test_export_saved_periodic_version_includes_groups_schedule_and_station_count(system):
    client, engine = system
    project, path = create_line(client, "36", [
        ("HLT-ICV-1P", "ST1", "M1"), ("HLT-ICV-1P", "ST2", "M2"),
    ])
    schedule = [
        {"operation_id": row["id"], "code": row["code"], "point": row["station"],
         "station": "ST1", "resource": row["resource"], "start": str(index * 18), "seconds": "18"}
        for index, row in enumerate(project["assignments"])
    ]
    with Session(engine) as db, db.begin():
        version = db.scalar(select(ProjectVersion).filter_by(project_id=project["id"], revision=project["revision"]))
        version.configuration = {**version.configuration, "periodic": {
            "station_groups": {"ST1": ["ST1", "ST2"]}, "machine_capacities": {"M1": 1, "M2": 1},
        }}
        version.result = {**version.result, "ct": "36", "uph": "100", "target_delta": "0",
                          "station_count": 1, "periodic_validated": True, "schedule": schedule}

    response = client.get(path + "/export")
    assert response.status_code == 200, response.text
    workbook = load_workbook(BytesIO(response.content), data_only=True)
    try:
        assert {"工作站与作业点", "周期作业排程"} <= set(workbook.sheetnames)
        summary = dict(workbook["项目汇总"].iter_rows(min_row=2, values_only=True))
        assert summary["工作站数量"] == 1
        assert summary["整体 CT（秒/件）"] == 36
        grouping = list(workbook["工作站与作业点"].iter_rows(min_row=2, values_only=True))
        assert {"ST1", "ST2"} <= {value for row in grouping for value in row if isinstance(value, str)}
        exported = list(workbook["周期作业排程"].iter_rows(min_row=2, values_only=True))
        assert len(exported) == 2
        assert {"M1", "M2", "ST1", "ST2"} <= {value for row in exported for value in row if isinstance(value, str)}
        assert "人员走动" not in workbook.sheetnames
    finally:
        workbook.close()


def test_machine_capacity_settings_endpoint_is_removed(system):
    client, _ = system
    project, path = create_line(client, "36", [
        ("HLT-ICV-1P", "ST1", "M1"), ("PUMP-LD", "ST2", "OP1"),
    ])
    response = client.put(path + "/balance/periodic", json={
        "revision": project["revision"], "machine_capacities": {"M1": 2},
    })
    assert response.status_code == 405, response.text
    assert "machine_capacities" not in periodic_view(client, path)
    assert client.get(path).json() == project


@pytest.mark.parametrize("move_machine", [False, True])
def test_periodic_board_preserves_fixed_physical_points(system, move_machine):
    client, _ = system
    project, path = create_line(client, "36", [
        ("HLT-ICV-1P", "ST1", "M1"), ("HLT-ICV-1P", "ST2", "M2"),
    ])
    project = publish_route(client, path, project, route_draft(client, path, project, []))
    assignments = [{key: row[key] for key in ("id", "station", "resource")} for row in project["assignments"]]
    body = {"revision": project["revision"], "periodic": True, "assignments": assignments}
    if move_machine:
        assignments[0]["station"] = "ST2"
    else:
        body["station_order"] = ["ST2", "ST1"]
    response = client.post(path + "/balance/board/preview", json=body)
    assert response.status_code == 200, response.text
    assert response.json()["candidate"] is None
    assert response.json()["issues"]
    assert client.get(path).json() == project


def test_manual_board_closes_empty_station_and_publishes_reduced_staff(system):
    client, _ = system
    project, path = create_line(client, "100", [("PUMP-LD", "ST1", "OP1"), ("SWEDGE-LD", "ST2", "OP2"),
                                                ("TURN-LD", "ST3", "OP2")], movable=("SWEDGE-LD", "TURN-LD"))
    project = publish_route(client, path, project, route_draft(client, path, project, []))
    rows = [{key: row[key] for key in ("id", "station", "resource")} for row in project["assignments"]]
    body = {"revision": project["revision"], "periodic": True, "assignments": rows, "closed_stations": ["ST2"]}
    invalid = client.post(path + "/balance/board/preview", json=body)
    assert invalid.status_code == 200, invalid.text
    assert invalid.json()["candidate"] is None
    rows[1].update(station="ST1", resource="OP2")
    rows[0]["resource"] = "OP2"
    expected = {"ST1": ["ST1", "ST2"], "ST2": ["ST3"]}
    preview = client.post(path + "/balance/board/preview", json=body)
    assert preview.status_code == 200, preview.text
    candidate = preview.json()["candidate"]
    assert candidate["validation_status"] == "PASSED", candidate["warnings"]
    assert candidate["station_groups"] == expected
    assert candidate["result"]["operator_count"] == 1
    assert client.get(path).json()["revision"] == project["revision"]
    saved = client.post(path + "/balance/board/draft", json=body)
    assert saved.status_code == 201, saved.text
    draft = client.get(path + f"/balance/runs/{saved.json()['id']}").json()["drafts"][0]
    applied = client.post(path + f"/balance/drafts/{draft['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert applied.status_code == 200, applied.text
    assert applied.json()["periodic"]["station_groups"] == expected
    assert applied.json()["stations"] == ["ST1", "ST2", "ST3"]
    current = applied.json()
    reopened = client.post(path + "/balance/board/preview", json={
        **body, "revision": current["revision"], "closed_stations": [], "added_stations": ["ST2"],
    })
    assert reopened.status_code == 200, reopened.text
    assert reopened.json()["candidate"]["station_groups"] == {"ST1": ["ST1"], "ST2": ["ST2"], "ST3": ["ST3"]}
    rows[-1]["station"] = "ST4"
    expanded = client.post(path + "/balance/board/preview", json={
        **body, "revision": current["revision"], "closed_stations": [], "added_stations": ["ST4"],
    })
    assert expanded.status_code == 200, expanded.text
    expanded_plan = expanded.json()["candidate"]
    assert expanded_plan["validation_status"] == "PASSED", expanded_plan["warnings"]
    assert expanded_plan["assignments"][-1]["station"] == "ST4"


def test_manual_board_can_replace_a_machine_at_its_installed_point(system):
    client, _ = system
    project, path = create_line(client, "90", [("HLT-ICV-1P", "ST1", "M1"), ("HLT-ICV-1P", "ST1", "M2"),
                                               ("HLT-ICV-1P", "ST2", "M3")])
    project = publish_route(client, path, project, route_draft(client, path, project, []))
    rows = [{key: row[key] for key in ("id", "station", "resource")} for row in project["assignments"]]
    options = client.get(path + "/balance/workbench?periodic=true").json()["options"]
    assert {item["resource"] for item in options[str(rows[0]["id"])]} == {"M1", "M2"}
    rows[0]["resource"] = "M2"
    body = {"revision": project["revision"], "periodic": True, "assignments": rows}
    saved = client.post(path + "/balance/board/draft", json=body)
    assert saved.status_code == 201, saved.text
    run = client.get(path + f"/balance/runs/{saved.json()['id']}").json()
    assert run["output"]["candidates"][0]["validation_status"] == "PASSED"
    applied = client.post(path + f"/balance/drafts/{run['drafts'][0]['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert applied.status_code == 200, applied.text
    rows = applied.json()["assignments"]
    assert rows[0]["resource"] == "M2" and rows[0]["station"] == "ST1"


def test_manual_board_adds_station_and_uses_unassigned_project_machine(system):
    client, _ = system
    path = "/api/projects/1"
    project = client.get(path).json()
    configured = client.put(path, json=project_body(project, resources=[*project["resources"], {"code": "M2", "resource_type": "MACHINE"}]))
    assert configured.status_code == 200, configured.text
    project = configured.json()
    rows = [{key: row[key] for key in ("id", "station", "resource")} for row in project["assignments"]]
    test_row = next(row for row in rows if row["resource"] == "M1")
    bench = client.get(path + "/balance/workbench?periodic=true").json()
    assert {"station": test_row["station"], "resource": "M2"} in bench["options"][str(test_row["id"])]
    test_row["resource"] = "M2"
    body = {"revision": project["revision"], "periodic": True, "assignments": rows, "added_stations": ["ST6"]}
    saved = client.post(path + "/balance/board/draft", json=body)
    assert saved.status_code == 201, saved.text
    run = client.get(path + f"/balance/runs/{saved.json()['id']}").json()
    candidate = run["output"]["candidates"][0]
    assert candidate["station_groups"]["ST6"] == ["ST6"]
    assert candidate["result"]["station_count"] == 6
    assert candidate["validation_status"] == "PASSED", candidate["warnings"]
    applied = client.post(path + f"/balance/drafts/{run['drafts'][0]['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert applied.status_code == 200, applied.text
    assert applied.json()["stations"][-1] == "ST6"
    assert applied.json()["balance"]["resources"]["M2"]["station"] == test_row["station"]


def test_periodic_board_keeps_out_of_order_trial_and_blocks_application(system):
    client, _ = system
    project, path = create_line(client, "36", [
        ("PUMP-LD", "ST1", "OP1"), ("SWEDGE-LD", "ST1", "OP1"), ("HLT-LD", "ST2", "OP2"),
    ], movable=("PUMP-LD",))
    first, second, third = [row["id"] for row in project["assignments"]]
    project = publish_route(client, path, project, route_draft(client, path, project, [(first, second), (second, third)]))
    rows = [{key: row[key] for key in ("id", "station", "resource")} for row in project["assignments"]]
    payload = {"revision": project["revision"], "periodic": True, "assignments": [
        rows[1], rows[2], {**rows[0], "station": "ST2"},
    ]}
    preview = client.post(path + "/balance/board/preview", json=payload)
    assert preview.status_code == 200, preview.text
    entry = preview.json()["candidate"]
    assert entry is not None
    assert entry["validation_status"] == "PENDING"
    assert entry["assignments"][-1]["station"] == "ST2"
    assert entry["result"]["ct"] is None
    assert any(warning["code"] == "BOARD_PRECEDENCE" and "PUMP-LD" in warning["message"]
               for warning in entry["warnings"])

    saved = client.post(path + "/balance/board/draft", json=payload)
    assert saved.status_code == 201, saved.text
    run = client.get(path + "/balance/runs/" + saved.json()["id"]).json()
    assert run["output"]["candidates"][0] == entry
    response = client.post(path + f"/balance/drafts/{run['drafts'][0]['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert response.status_code == 409
    assert client.get(path).json() == project

    payload["assignments"] = [rows[1], rows[0], rows[2]]
    reversed_order = client.post(path + "/balance/board/preview", json=payload).json()["candidate"]
    assert reversed_order["validation_status"] == "PENDING"
    assert [row["id"] for row in reversed_order["assignments"]] == [second, first, third]


def test_periodic_board_reports_actual_ct_for_over_target_trial(system):
    client, _ = system
    project, path = create_line(client, "6", [
        ("PUMP-LD", "ST1", "OP1"), ("SWEDGE-LD", "ST2", "OP2"),
    ], movable=("PUMP-LD",))
    rows = [{key: row[key] for key in ("id", "station", "resource")} for row in project["assignments"]]
    rows[0].update(station="ST2", resource="OP2")
    preview = client.post(path + "/balance/board/preview", json={
        "revision": project["revision"], "periodic": True, "assignments": rows,
    })
    assert preview.status_code == 200, preview.text
    entry = preview.json()["candidate"]
    assert entry["validation_status"] == "PENDING"
    assert Decimal(entry["result"]["ct"]) == Decimal(10)
    assert entry["warnings"][0]["code"] == "BOARD_TARGET"


def test_published_precedence_is_used_for_new_runs_and_invalidates_old_drafts(system):
    client, _ = system
    project, path = create_line(client, "20", [
        ("PUMP-LD", "ST1", "OP1"), ("HLT-LD", "ST1", "OP2"),
    ])
    left, right = [row["id"] for row in project["assignments"]]
    first_route = route_draft(client, path, project, [(left, right)])
    project = publish_route(client, path, project, first_route)
    left, right = [row["id"] for row in project["assignments"]]
    assert periodic_view(client, path)["predecessors"][str(right)] == [left]

    first = periodic_run(client, path, project["revision"], "MIN_STAFF")
    assert first["status"] == "COMPLETED", first["output"]
    candidate = first["output"]["candidates"][0]
    assert candidate["periodic_validated"] is True
    stages = {row["operation_id"]: interval(row) for row in candidate["schedule"]}
    assert stages[left][1] <= stages[right][0]
    old_draft = save_candidate(client, path, first, candidate)

    reverse_route = route_draft(client, path, project, [(right, left)])
    assert periodic_view(client, path)["predecessors"][str(right)] == [left]
    updated = publish_route(client, path, project, reverse_route)
    right, left = [row["id"] for row in updated["assignments"]]
    view = periodic_view(client, path)
    assert view["revision"] == updated["revision"]
    assert view["predecessors"][str(left)] == [right]
    assert not view["predecessors"].get(str(right))
    rejected = client.post(path + f"/balance/drafts/{old_draft['id']}/apply", json={
        "revision": updated["revision"], "confirmed": True,
    })
    assert rejected.status_code == 409, rejected.text

    second = periodic_run(client, path, updated["revision"], "MIN_STAFF")
    assert second["status"] == "COMPLETED", second["output"]
    stages = {row["operation_id"]: interval(row) for row in second["output"]["candidates"][0]["schedule"]}
    assert stages[right][1] <= stages[left][0]
    assert client.get(path + f"/balance/runs/{first['id']}").json()["output"] == first["output"]


def test_priority_publication_recalculates_an_already_applied_periodic_schedule(system):
    client, _ = system
    project, path = create_line(client, "20", [
        ("HLT-LD", "ST1", "OP1"), ("PUMP-LD", "ST1", "OP2"),
    ])
    project = publish_route(client, path, project, route_draft(client, path, project, []))
    run = periodic_run(client, path, project["revision"], "MIN_STATIONS")
    assert run["status"] == "COMPLETED", run["output"]
    candidate = run["output"]["candidates"][0]
    assert Decimal(candidate["result"]["ct"]) == Decimal(8)
    assert candidate["result"]["operator_count"] == 2
    draft = save_candidate(client, path, run, candidate)
    applied = client.post(path + f"/balance/drafts/{draft['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert applied.status_code == 200, applied.text
    project = applied.json()
    historic = client.get(path + f"/versions/{project['revision']}").json()
    by_code = {row["code"]: row["id"] for row in project["assignments"]}
    load, pump = by_code["HLT-LD"], by_code["PUMP-LD"]
    updated = publish_route(client, path, project, route_draft(client, path, project, [(load, pump)]))
    assert updated["revision"] == project["revision"] + 1
    assert Decimal(updated["result"]["ct"]) == Decimal(13)
    assert updated["result"]["periodic_validated"] is True
    phases = {row["operation_id"]: interval(row) for row in updated["result"]["schedule"]}
    assert phases[load][1] <= phases[pump][0]
    assert Decimal(periodic_view(client, path)["baseline"]["ct"]) == Decimal(13)
    assert client.get(path + f"/versions/{project['revision']}").json() == historic


def test_staff_reduction_includes_walking_during_the_automatic_window(system):
    client, _ = system
    project, path = inspection_line(client, "34")
    assert "walking_times" not in periodic_view(client, path)
    result = periodic_run(client, path, project["revision"], "MIN_STAFF")
    assert result["status"] == "COMPLETED", result["output"]
    candidate = next(row for row in result["output"]["candidates"] if row["result"]["operator_count"] == 1)
    assert candidate["periodic_validated"] is True
    stages = {row["code"]: row for row in candidate["schedule"]}
    load, machine, unload, remote = [stages[code] for code in ("HLT-LD", "HLT-ICV-1P", "HLT-UL", "PUMP-LD")]
    assert machine["point"] == "ST1" and machine["resource"] == "M1"
    assert remote["point"] == "ST2"
    assert load["resource"] == unload["resource"] == remote["resource"]
    assert interval(machine)[0] <= interval(remote)[0] < interval(remote)[1] <= interval(machine)[1]
    assert interval(load)[1] + 2 <= interval(remote)[0]
    assert interval(remote)[1] + 2 <= interval(unload)[0]
    assert Decimal(candidate["result"]["ct"]) <= Decimal(34)
    assert Decimal(candidate["result"]["station_balance"]) == Decimal(39) / 68
    operator, = candidate["result"]["operators"]
    assert Decimal(operator["walking_seconds"]) == 4
    assert Decimal(operator["workload"]) == 25
    assert Decimal(candidate["result"]["line_balance"]) == Decimal(25) / 34
    export = client.get(path + f"/balance/runs/{result['id']}/candidates/{candidate['id']}/export")
    assert export.status_code == 200, export.text
    with BytesIO(export.content) as stream:
        report = load_workbook(stream, data_only=True)
        assert report["优化前"]["L38"].value == 0
        assert report["优化后"]["L38"].value == 4
        assert report["优化后"]["I33"].value == pytest.approx(25 / 34)
        report.close()


def test_hlt_loading_and_unloading_share_the_configured_device_point(system):
    from app.periodic_balance import PeriodicProblem

    client, _ = system
    project, path = create_line(client, "90", [
        ("HLT-LD", "ST1", "OP1"), ("HLT-ICV-1P", "ST1", "M1"),
        ("HLT-UL", "ST1", "OP1"), ("PUMP-LD", "ST2", "OP2"),
    ], movable=("HLT-LD", "HLT-UL", "PUMP-LD"))
    load, machine, unload, _ = [row["id"] for row in project["assignments"]]
    project = publish_route(client, path, project, route_draft(client, path, project, [(load, machine), (machine, unload)]))
    options = {row["id"]: set(row["options"]) for row in PeriodicProblem(project).operations}
    for row in project["assignments"]:
        assert options[row["id"]] == ({"ST1", "ST2"} if row["code"] == "PUMP-LD" else {"ST1"})


def test_periodic_routes_keep_regular_chains_contiguous_and_allow_a_free_insertion(system):
    client, _ = system
    project, path = create_line(client, "90", [
        ("PUMP-LD", "ST1", "OP1"), ("PAD-4PCS", "ST1", "OP1"),
        ("PUMP-QC", "ST1", "OP1"), ("PUMP-UL", "ST1", "OP1"),
        ("TURN-LD", "ST1", "OP2"), ("TURN-PLUG", "ST1", "OP2"),
    ])
    load, pad, qc, unload, turn_load, plug = [f'o:{row["id"]}' for row in project["assignments"]]
    response = client.post(path + "/route/drafts", json={"revision": project["revision"], "definition": {
        "configuration_only": True, "free": {pad: {}},
        "edges": [[load, pad], [pad, qc], [qc, unload], [turn_load, plug]],
    }})
    assert response.status_code == 201, response.text
    project = publish_route(client, path, project, response.json())
    ids = {row["code"]: row["id"] for row in project["assignments"]}
    assert periodic_view(client, path)["predecessors"][str(ids["TURN-LD"])] == [ids["PUMP-UL"]]
    result = periodic_run(client, path, project["revision"], "MIN_STATIONS")
    assert result["status"] == "COMPLETED", result["output"]
    stages = {row["code"]: interval(row) for row in result["output"]["candidates"][0]["schedule"]}
    ordered = ("PUMP-LD", "PAD-4PCS", "PUMP-QC", "PUMP-UL", "TURN-LD", "TURN-PLUG")
    assert all(stages[left][1] <= stages[right][0] for left, right in zip(ordered, ordered[1:]))


def test_combined_priority_orders_choose_different_feasible_trade_offs(system):
    client, _ = system
    project, path = create_line(client, "28", [
        ("PUMP-LD", "ST1", "OP1"), ("HLT-LD", "ST1", "OP2"), ("HLT-ICV-1P", "ST2", "M1"),
    ])
    first, second, machine = [row["id"] for row in project["assignments"]]
    project = publish_route(client, path, project, route_draft(client, path, project, [(first, machine), (second, machine)]))

    def configurations(mode):
        run = periodic_run(client, path, project["revision"], mode)
        assert run["status"] == "COMPLETED", run["output"]
        return [
            (len(candidate["station_groups"]), candidate["result"]["operator_count"])
            for candidate in run["output"]["candidates"]
        ]

    # Within one station both manual tasks must finish before the machine starts.
    # Separate stations let their phases run concurrently on different products.
    assert configurations("STAFF_FIRST")[0] == (2, 1)
    assert configurations("STATIONS_FIRST")[0] == (1, 2)
    assert set(configurations("PARETO")) == {(1, 2), (2, 1)}


def test_bottleneck_search_improves_ct_without_reducing_staff_or_stations(system):
    client, _ = system
    project, path = create_line(client, "13", [
        ("HLT-LD", "ST1", "OP1"), ("PUMP-LD", "ST1", "OP1"), ("PUMP-UL", "ST2", "OP2"),
    ], movable=("PUMP-LD",))
    project = publish_route(client, path, project, route_draft(client, path, project, []))
    assert Decimal(project["result"]["ct"]) == Decimal(13)
    run = periodic_run(client, path, project["revision"], "BOTTLENECK")
    assert run["status"] == "COMPLETED", run["output"]
    candidate = run["output"]["candidates"][0]
    assert candidate["periodic_validated"] is True
    assert Decimal(candidate["result"]["ct"]) == Decimal(8)
    assert candidate["result"]["operator_count"] == 2
    assert candidate["station_groups"] == {"ST1": ["ST1"], "ST2": ["ST2"]}
    relocated = next(row for row in candidate["assignments"] if row["code"] == "PUMP-LD")
    assert (relocated["station"], relocated["resource"]) == ("ST2", "OP2")


def test_adjacent_fixed_machine_points_survive_merge_apply_and_restore(system):
    client, _ = system
    project, path = create_line(client, "36", [
        ("HLT-ICV-1P", "ST1", "M1"), ("HLT-ICV-1P", "ST2", "M2"),
    ])
    first, second = [row["id"] for row in project["assignments"]]
    project = publish_route(client, path, project, route_draft(client, path, project, [(first, second)]))
    baseline = periodic_view(client, path)
    assert baseline["station_groups"] == {"ST1": ["ST1"], "ST2": ["ST2"]}
    original = client.get(path + f"/versions/{project['revision']}").json()
    run = periodic_run(client, path, project["revision"], "MIN_STATIONS")
    assert run["status"] == "COMPLETED", run["output"]
    candidate = next(row for row in run["output"]["candidates"] if len(row["station_groups"]) == 1)
    assert candidate["station_groups"] == {"ST1": ["ST1", "ST2"]}
    assert {row["resource"]: row["station"] for row in candidate["assignments"]} == {"M1": "ST1", "M2": "ST2"}
    assert Decimal(candidate["result"]["ct"]) == Decimal(36)
    exports = [
        (path + f"/cycle-time/export?revision={project['revision']}",
         {"Cycle Time Calculation": (project["result"], "ST2")}),
        (path + f"/balance/runs/{run['id']}/candidates/{candidate['id']}/export",
         {"优化前": (run["output"]["baseline"], "ST2"), "优化后": (candidate["result"], "ST1")}),
    ]
    for url, tabs in exports:
        response = client.get(url)
        assert response.status_code == 200, response.text
        assert response.headers["content-disposition"].endswith(".xlsx")
        with BytesIO(response.content) as stream:
            report = load_workbook(stream, data_only=True)
            if "优化前" in tabs:
                assert report.sheetnames == list(tabs)
                assert unquote(response.headers["content-disposition"].split("''", 1)[1]) == f'{project["name"]}-线平衡优化方案.xlsx'
            for name, (result, second_station) in tabs.items():
                sheet = report[name]
                assert sheet["A1"].value == "Fuel Tank Workstation Process Selection"
                assert sheet["G1"].value == project["name"]
                assert [sheet[cell].value for cell in ("A3", "A4", "F3", "F4")] == ["ST1", second_station, "M1", "M2"]
                assert sheet["J33"].value == float(result["ct"])
                assert sheet["M14"].value == result["operator_count"]
                assert sheet["K36"].value == len(result["stations"])
                assert sheet["I37"].value == "Workstation Balance Rate"
                assert sheet["L37"].value == float(result["station_balance"])
                assert sheet["L37"].number_format == "0.00%"
                assert len(sheet._charts) == 2
                assert sheet["A5"].value is None
                if name in ("优化前", "优化后"):
                    for chart in sheet._charts:
                        assert all(series.val.numRef.f.startswith(f"'{name}'!") for series in chart.series)
                if second_station == "ST1":
                    assert sheet["A4"].comment.text == "Original work point: ST2"
            report.close()
    draft = save_candidate(client, path, run, candidate)
    applied = client.post(path + f"/balance/drafts/{draft['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert applied.status_code == 200, applied.text
    active = periodic_view(client, path)
    assert active["station_groups"] == candidate["station_groups"]
    assert active["physical_points"] == baseline["physical_points"]
    assert {row["resource"]: row["station"] for row in applied.json()["assignments"]} == {"M1": "ST1", "M2": "ST2"}
    assert client.get(path + f"/versions/{project['revision']}").json() == original
    exported = client.get(path + "/export")
    assert exported.status_code == 200
    report = load_workbook(BytesIO(exported.content), data_only=True)
    try:
        assert {"工作站与作业点", "周期作业排程"} <= set(report.sheetnames)
        summary = dict(report["项目汇总"].iter_rows(min_row=2, values_only=True))
        assert summary["工作站数量"] == 1
        assert report["周期作业排程"].max_row == 3
    finally:
        report.close()

    restored = client.post(path + "/balance/restore", json={
        "revision": applied.json()["revision"], "source_revision": project["revision"], "confirmed": True,
    })
    assert restored.status_code == 200, restored.text
    assert periodic_view(client, path)["station_groups"] == baseline["station_groups"]
    assert restored.json()["assignments"] == project["assignments"]


def test_merged_stations_are_numbered_continuously_without_renaming_points(system):
    client, _ = system
    project, path = create_line(client, "40", [
        ("PUMP-LD", "ST1", "OP1"), ("SWEDGE-LD", "ST2", "OP2"), ("PUMP-QC", "ST3", "OP3"),
    ])
    first, second, third = [row["id"] for row in project["assignments"]]
    draft = route_draft(client, path, project, [(first, second), (second, third)])
    project = publish_route(client, path, project, draft)
    run = periodic_run(client, path, project["revision"], "MIN_STATIONS", target_stations=2)
    assert run["status"] == "COMPLETED", run["output"]
    candidate = run["output"]["candidates"][0]
    expected = {"ST1": ["ST1", "ST2"], "ST2": ["ST3"]}
    assert candidate["station_groups"] == expected
    assert candidate["station_codes"] == ["ST1", "ST2"]
    assert [row["code"] for row in candidate["result"]["stations"]] == ["ST1", "ST2"]
    assert {row["point"]: row["station"] for row in candidate["schedule"]} == {"ST1": "ST1", "ST2": "ST1", "ST3": "ST2"}
    assert [row["station"] for row in candidate["assignments"]] == ["ST1", "ST2", "ST3"]
    draft = save_candidate(client, path, run, candidate)
    applied = client.post(path + f"/balance/drafts/{draft['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert applied.status_code == 200, applied.text
    assert applied.json()["periodic"]["station_groups"] == expected
    assert periodic_view(client, path)["station_groups"] == expected
    export = client.get(path + f"/balance/runs/{run['id']}/candidates/{candidate['id']}/export")
    assert export.status_code == 200, export.text
    report = load_workbook(BytesIO(export.content))
    assert [report["优化前"][f"A{i}"].value for i in (3, 4, 5)] == ["ST1", "ST2", "ST3"]
    sheet = report["优化后"]
    assert [sheet[f"A{i}"].value for i in (3, 4, 5)] == ["ST1", "ST1", "ST2"]
    assert sheet["A5"].comment.text == "Original work point: ST3"
    report.close()


def test_legacy_parallel_capacity_cannot_overlap_tasks_on_the_same_machine(system):
    client, engine = system
    project, path = create_line(client, "36", [
        ("HLT-ICV-1P", "ST1", "M1"), ("HLT-ICV-1P", "ST1", "M1"),
        ("HLT-ICV-1P", "ST2", "M2"),
    ])
    project = publish_route(client, path, project, route_draft(client, path, project, []))
    with Session(engine) as db, db.begin():
        version = db.scalar(select(ProjectVersion).filter_by(project_id=project["id"], revision=project["revision"]))
        version.configuration = {**version.configuration, "periodic": {"machine_capacities": {"M1": 2}}}

    run = periodic_run(client, path, project["revision"], "MIN_STATIONS")
    assert run["status"] == "COMPLETED", run["output"]
    candidate, = run["output"]["candidates"]
    assert len(candidate["station_groups"]) == 2
    first, second = sorted(interval(stage) for stage in candidate["schedule"] if stage["resource"] == "M1")
    assert first[1] <= second[0]
    assert Decimal(candidate["result"]["ct"]) == Decimal(36)
    preview = client.post(path + "/balance/board/preview", json={
        "revision": project["revision"], "periodic": True,
        "assignments": [{key: row[key] for key in ("id", "station", "resource")} for row in project["assignments"]],
    })
    assert preview.status_code == 200, preview.text
    trial = preview.json()["candidate"]
    assert trial["validation_status"] == "PASSED"
    assert Decimal(trial["result"]["ct"]) == Decimal(36)
    first, second = sorted(interval(stage) for stage in trial["schedule"] if stage["resource"] == "M1")
    assert first[1] <= second[0]

    with Session(engine) as db, db.begin():
        legacy_run = db.get(OptimizationRun, run["id"])
        legacy_run.settings = {**legacy_run.settings, "periodic_engine_version": 5}
        old_version = db.scalar(select(ProjectVersion).filter_by(project_id=project["id"], revision=project["revision"]))
        old_version.result = {**old_version.result, "ct": "18", "periodic_validated": True}
    assert client.get(path + "/balance/runs/" + run["id"]).json()["template_stale"]
    upgrade_saved_results(engine)
    current = client.get(path).json()
    assert current["revision"] == project["revision"] + 1
    assert current["result"]["periodic_validated"]
    assert Decimal(current["result"]["ct"]) == Decimal(36)
    assert "machine_capacities" not in current["periodic"]
    previous = client.get(path + f"/versions/{project['revision']}").json()
    assert previous["result"]["ct"] == "18"


def test_relaxed_trial_target_keeps_candidate_viewable_but_blocks_formal_target_violation(system):
    client, _ = system
    project, path = create_line(client, "20", [
        ("HLT-ICV-1P", "ST1", "M1"), ("HLT-ICV-1P", "ST2", "M2"),
    ])
    first, second = [row["id"] for row in project["assignments"]]
    project = publish_route(client, path, project, route_draft(client, path, project, [(first, second)]))
    run = periodic_run(client, path, project["revision"], "MIN_STATIONS", target_ct="36")
    assert run["status"] == "COMPLETED", run["output"]
    candidate = next(row for row in run["output"]["candidates"] if len(row["station_groups"]) == 1)
    assert Decimal(candidate["result"]["ct"]) == Decimal(36)
    assert Decimal(candidate["result"]["target_ct"]) == Decimal(36)
    draft = save_candidate(client, path, run, candidate)
    assert client.get(path + f"/balance/runs/{run['id']}").status_code == 200
    response = client.post(path + f"/balance/drafts/{draft['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert response.status_code == 409, response.text
    assert client.get(path).json() == project
