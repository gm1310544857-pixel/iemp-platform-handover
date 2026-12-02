from decimal import Decimal as D
from app.cycle import calculate

def test_combined_time_counts_each_phase_once():
    result = calculate(["ST1"], {"OP1":"OPERATOR", "M1":"MACHINE"}, [
        dict(station="ST1", resource="OP1", seconds=D(10), phases=[
            dict(resource="OP1", seconds="2.5"), dict(resource="M1", seconds="7.5")
        ]),
    ], D(30))
    assert result["ct"] == D(10)
    assert result["operators"][0]["workload"] == D("2.5")
    assert result["machines"][0]["workload"] == D("7.5")
    assert result["line_balance"] == D(".25")

def test_mixed_time_must_equal_snapshot():
    result = calculate(["ST1"], {"OP1":"OPERATOR", "M1":"MACHINE"}, [
        dict(station="ST1", resource="OP1", seconds=D(10), phases=[
            dict(resource="OP1", seconds="2"), dict(resource="M1", seconds="7")
        ]),
    ], D(30))
    assert result["errors"]

from test_balance_quick import wait_run
from test_system import project_body, sample, system


def setup_stations(client):
    original = sample(client)
    op = original["assignments"][0]
    stations = [f"ST{i}" for i in range(1, 6)]
    resources = [{"code": f"OP{i}", "resource_type": "OPERATOR"} for i in range(1, 6)]
    payload = project_body(original, code="LAYOUT-FIVE", revision=None, target_ct="10",
                           stations=stations, resources=resources,
                           assignments=[{"operation_id": op["operation_id"], "station": code, "resource": f"OP{i}"}
                                        for i, code in enumerate(stations, 1)])
    created = client.post("/api/projects", json=payload)
    assert created.status_code == 201, created.text
    project = created.json()
    base = f"/api/projects/{project['id']}/balance"
    policy = {"operations": {str(row["id"]): {"confirmed": True, "time_kind": "OPERATOR", "mode": "ALL"}
                             for row in project["assignments"]},
              "resources": {f"OP{i}": {"station": code, "qualified_categories": [op["category"]]}
                            for i, code in enumerate(stations, 1)}}
    assert client.put(base + "/policy", json={"revision": 1, "policy": policy}).status_code == 200
    saved = client.put(base + "/layout", json={"revision": 2, "stations": {
        "ST4": {"active": True, "name": "第四站", "physical_location": "P4", "order": 30, "operators": ["OP5"]},
    }})
    assert saved.status_code == 200, saved.text
    return saved.json(), base


def test_five_to_exactly_four_preserves_both_staffing_options_and_versions(system):
    client, _ = system
    source, path = setup_stations(client)
    start = client.post(path + "/station-search", json={"revision": 3, "mode": "EXACT", "count": 4})
    assert start.status_code == 202, start.text
    run = wait_run(client, path, start.json()["id"])
    assert run["status"] == "COMPLETED", run
    choices = {entry["result"]["operator_count"]: entry for entry in run["output"]["candidates"]}
    assert choices.keys() >= {4, 5}
    assert source["result"]["operator_count"] == 5 and len(source["stations"]) == 5
    for people in (4, 5):
        entry = choices[people]
        assert entry["validation_status"] == "PASSED"
        assert len(entry["station_codes"]) == 4
        assert set(entry["station_codes"]) == {row["station"] for row in entry["assignments"]}
        assert {row["id"]: row["seconds"] for row in entry["assignments"]} == {row["id"]: row["seconds"] for row in source["assignments"]}
        assert D(entry["result"]["ct"]) == D(10)
        assert D(entry["result"]["uph"]) == D(360)
        assert D(entry["result"]["line_balance"]) == D(25) / (people * 10)
    assert client.get(path.removesuffix("/balance")).json()["revision"] == 3
    draft = next(item for item in run["drafts"] if item["candidate_id"] == choices[5]["id"])
    response = client.post(path + f"/drafts/{draft['id']}/apply", json={"revision": 3, "confirmed": True})
    assert response.status_code == 200, response.text
    published = response.json()
    assert len(published["stations"]) == 4
    assert any(not data["active"] for data in published["station_layout"].values())
    restored = client.post(path + "/restore", json={"revision": 4, "source_revision": 3, "confirmed": True})
    assert restored.status_code == 200, restored.text
    assert restored.json()["stations"] == source["stations"]


def test_board_moves_and_saves_validated_draft(system):
    client, _ = system
    source, path = setup_stations(client)
    rows = [{key: row[key] for key in ("id", "station", "resource")} for row in source["assignments"]]
    rows[0].update(station="ST2", resource="OP2")
    response = client.post(path + "/board/preview", json={"revision": 3, "assignments": rows})
    assert response.status_code == 200, response.text
    assert D(response.json()["candidate"]["result"]["ct"]) == D(10)
    moved = client.post(path + "/board/draft", json={"revision": 3, "assignments": rows})
    assert moved.status_code == 201, moved.text
    assert client.get(path.removesuffix("/balance")).json()["revision"] == 3
    rows[0]["resource"] = "OP3"
    invalid = client.post(path + "/board/preview", json={"revision": 3, "assignments": rows}).json()
    assert invalid["candidate"] is None and invalid["issues"][0]["code"] == "ASSIGNMENT"

def test_mixed_phases_cannot_share_relocated_operator():
    from app.balance_layout import problem_for, relocation_domains
    from app.balance_schema import LayoutSearch
    cfg = {
        "stations": ["ST1", "ST2"], "target_ct": "40",
        "assignments": [
            dict(id=1, station="ST1", resource="M1", sequence=1, code="MIX", category="PUMP", seconds="10",
                 phases=[{"resource":"OP1", "seconds":"2"}, {"resource":"M1", "seconds":"8"}]),
            dict(id=2, station="ST2", resource="OP2", sequence=2, code="MAN", category="PUMP", seconds="10"),
        ],
        "resources": [dict(code=code, resource_type=kind) for code, kind in
                      [("OP1", "OPERATOR"), ("OP2", "OPERATOR"), ("M1", "MACHINE")]],
        "station_layout": {"ST2":{"physical_location":"P2","operators":["OP1"]}},
        "balance":{"operations":{"1":{"mode":"ALL","confirmed":True,"capabilities":["TEST"]},
                                 "2":{"mode":"ALL","confirmed":True,"time_kind":"OPERATOR"}},
                   "resources":{"OP1":{"station":"ST1","qualified_categories":["PUMP"]},
                                "OP2":{"station":"ST2","qualified_categories":["PUMP"]},
                                "M1":{"station":"ST1","capabilities":["TEST"]}}},
    }
    original = problem_for(cfg)
    choices, reason = relocation_domains(original, cfg["stations"], LayoutSearch(revision=1))
    assert not reason and all(group[0][0] != "OP1" for group in choices)
    moved = problem_for(cfg, {"OP1":"ST2"})
    _, _, errors = moved.evaluate((("ST1","M1"),("ST2","OP1")), D(40))
    assert any(item["code"] == "PHASE_LOCATION" for item in errors)


def test_station_search_checks_fixed_machine_and_orders_added_site():
    from app.balance_layout import expand_stations, solve_layout
    from app.balance_schema import LayoutSearch
    cfg = {
        "stations": ["Z", "A"], "target_ct": "30",
        "station_layout": {"Z":{"physical_location":"P1","order":98},
                           "A":{"physical_location":"P2","order":1},
                           "R":{"physical_location":"P3","order":5}},
        "assignments": [
            dict(id=1, station="Z", resource="M1", sequence=1, code="CUT", category="PUMP", seconds="10"),
            dict(id=2, station="A", resource="OP1", sequence=2, code="MAN", category="PUMP", seconds="10", predecessors=None)
        ],
        "resources": [{"code":"OP1","resource_type":"OPERATOR"}, {"code":"M1","resource_type":"MACHINE"}],
        "balance":{"operations":{"1":{"mode":"FIXED","stations":["Z"],"confirmed":True,"time_kind":"MACHINE","capabilities":["TEST"]},
                                 "2":{"mode":"FIXED","stations":["A"],"confirmed":True,"time_kind":"OPERATOR"}},
                   "resources":{"OP1":{"station":"A","qualified_categories":["PUMP"]},
                                "M1":{"station":"Z","capabilities":["TEST"]}}},
    }
    assert expand_stations(cfg, LayoutSearch(revision=1, allow_add=True))["stations"] == ["Z","R","A"]
    output = solve_layout(cfg, LayoutSearch(revision=1, mode="EXACT", count=1, close="Z"))
    assert output["status"] == "INFEASIBLE"
    assert any("M1" in memo for memo in output["station_attempts"][0]["reasons"])


def test_fixed_station_search_is_bounded_at_larger_scales():
    from app.balance_layout import solve_layout
    from app.balance_schema import LayoutSearch
    for size in (50, 100):
        cfg = {"stations": ["A", "B"], "target_ct":"200", "resources": [
            {"code":"OP1","resource_type":"OPERATOR"}, {"code":"OP2","resource_type":"OPERATOR"}],
            "balance":{"resources":{"OP1":{"station":"A","qualified_categories":["X"]},
                                    "OP2":{"station":"B","qualified_categories":["X"]}},
                       "operations":{str(i):{"mode":"ALL","confirmed":True,"time_kind":"OPERATOR"} for i in range(1,size+1)}}}
        cfg["assignments"] = [dict(id=i, sequence=i, station="A" if i % 2 else "B", resource="OP1" if i % 2 else "OP2",
                                   code=f"X{i}", category="X", seconds="1") for i in range(1, size+1)]
        result = solve_layout(cfg, LayoutSearch(revision=1))
        assert result["solver_info"]["elapsed_ms"] < 5500
        assert result["status"] == "COMPLETED"
        assert {len(c["station_codes"]) for c in result["candidates"]} == {1, 2}

def test_bottleneck_run_has_actual_migration_and_station_loads(system):
    from test_balance_quick import prepare_line
    client, _ = system
    project, path, category, rules = prepare_line(client)
    assert client.put(path + f"/templates/{category}", json={"revision": 0, "rules": rules}).status_code == 200
    data = client.get(path + "/workbench").json()
    assert data["bottlenecks"]["critical_stations"] == ["ST1"]
    assert D(data["bottlenecks"]["stations"][0]["human"]) == D(60)
    started = client.post(path + "/bottleneck", json={"revision": 2})
    run = wait_run(client, path, started.json()["id"])
    chosen = run["output"]["candidates"][0]
    assert D(chosen["result"]["ct"]) == D(50)
    assert chosen["diffs"][0]["from_station"] == "ST1"
    assert "瓶颈" in chosen["diffs"][0]["reason"]
    assert client.get(path.removesuffix("/balance")).json()["revision"] == 2


def test_layout_rollback_clears_later_reserve_configuration(system):
    client, _ = system
    source, path = setup_stations(client)
    added = client.put(path + "/layout", json={"revision": 3, "stations": {
        "R": {"name": "备用站", "order": 49, "physical_location": "P6", "operators": ["OP5"]},
    }})
    assert added.status_code == 200
    assert added.json()["station_layout"]["R"]["physical_location"] == "P6"
    reverted = client.post(path + "/restore", json={"revision": 4, "source_revision": 2, "confirmed": True})
    assert reverted.status_code == 200, reverted.text
    assert reverted.json()["stations"] == source["stations"]
    assert not reverted.json()["station_layout"]["R"]["physical_location"]
    assert "ST4" not in reverted.json()["station_layout"]

def test_station_reduction_with_device_relocation_is_engineering_only():
    from app.balance_layout import solve_layout
    from app.balance_schema import LayoutSearch
    cfg = {
        "stations": ["A", "B"], "target_ct": "40",
        "resources": [{"code":"M1","resource_type":"MACHINE"}, {"code":"OP1","resource_type":"OPERATOR"}],
        "station_layout": {"B":{"physical_location":"P2","machines":["M1"],"capabilities":["TEST"]}},
        "assignments":[dict(id=1, sequence=1, code="WELD", category="X", station="A", resource="M1", seconds="10"),
                       dict(id=2, sequence=2, code="CHECK", category="X", station="B", resource="OP1", seconds="10")],
        "balance":{"resources":{"M1":{"station":"A","capabilities":["TEST"]},
                                "OP1":{"station":"B","qualified_categories":["X"]}},
                   "operations":{"1":{"mode":"CAPABILITY","capabilities":["TEST"],"time_kind":"MACHINE","confirmed":True},
                                 "2":{"mode":"FIXED","stations":["B"],"time_kind":"OPERATOR","confirmed":True}}},
    }
    params = LayoutSearch(revision=1, mode="EXACT", count=1, close="A", allow_machine_move=True)
    outcome = solve_layout(cfg, params)
    entry = outcome["candidates"][0]
    assert entry["station_codes"] == ["B"] and entry["validation_status"] == "PENDING"
    assert entry["engineering"] == ["M1：A → B，需设备布局变更"]
    assert D(entry["result"]["ct"]) == D(20)
    assert solve_layout(cfg, params.model_copy(update={"allow_machine_move": False}))["status"] == "INFEASIBLE"


def test_board_respects_same_station_precedence_on_reorder(system):
    client, _ = system
    source, path = setup_stations(client)
    rows = [{key: row[key] for key in ("id", "station", "resource")} for row in source["assignments"]]
    policy = client.get(path).json()["policy"]
    policy["operations"][str(rows[1]["id"])]["predecessors"] = [rows[0]["id"]]
    assert client.put(path + "/policy", json={"revision": 3, "policy": policy}).status_code == 200
    rows[0].update(station="ST2", resource="OP2")
    preview = client.post(path + "/board/preview", json={"revision": 4, "assignments": rows}).json()
    assert preview["candidate"] is not None
    reversed_rows = [rows[1], rows[0], *rows[2:]]
    invalid = client.post(path + "/board/preview", json={"revision": 4, "assignments": reversed_rows}).json()
    assert invalid["candidate"] is None and invalid["issues"][0]["code"] == "PRECEDENCE"


def test_gly_board_can_apply_changes_using_existing_resources(system):
    client, _ = system
    source = sample(client)
    base = f"/api/projects/{source['id']}"
    path = base + "/balance"
    work = client.get(path + "/workbench").json()
    assert not work["locked"]
    row = next(row for row in source["assignments"] if row["code"] == "TURN-UL")
    plug = next(row for row in source["assignments"] if row["code"] == "TURN-PLUG")
    machine = next(row for row in source["assignments"] if row["code"] == "HLT-ICV-1P")
    assert {"station": "ST5", "resource": "OP5"} in work["options"][str(row["id"])]
    assert {item["station"] for item in work["options"][str(machine["id"])]} == {"ST3"}
    assignments = [{key: item[key] for key in ("id", "station", "resource")} for item in source["assignments"]]
    reversed_flow = [{**item, "station": "ST5", "resource": "OP5"} if item["id"] == plug["id"] else item for item in assignments]
    invalid = client.post(path + "/board/preview", json={"revision": source["revision"], "assignments": reversed_flow}).json()
    assert invalid["candidate"] is None and any(item["code"] == "PRECEDENCE" for item in invalid["issues"])
    swapped = [assignments[1], assignments[0], *assignments[2:]]
    invalid = client.post(path + "/board/preview", json={"revision": source["revision"], "assignments": swapped}).json()
    assert invalid["candidate"] is None and any(item["code"] == "PRECEDENCE" for item in invalid["issues"])
    changed = next(item for item in assignments if item["id"] == row["id"])
    changed.update(station="ST5", resource="OP5")
    payload = {"revision": source["revision"], "assignments": assignments}
    preview = client.post(path + "/board/preview", json=payload).json()
    assert not preview["issues"]
    assert preview["candidate"]["validation_status"] == "PASSED"
    assert D(preview["candidate"]["result"]["ct"]) == D("62.5")
    draft_run = client.post(path + "/board/draft", json=payload)
    assert draft_run.status_code == 201, draft_run.text
    run = wait_run(client, path, draft_run.json()["id"])
    result = client.post(path + f'/drafts/{run["drafts"][0]["id"]}/apply',
                         json={"revision": source["revision"], "confirmed": True})
    assert result.status_code == 200, result.text
    assert result.json()["revision"] == source["revision"] + 1
    assert D(result.json()["result"]["ct"]) == D("62.5")
    assert client.get(path + "/quick").json()["movable_count"] > 0


def test_board_packs_empty_columns_without_renaming_or_reassigning(system):
    client, _ = system
    source, endpoint = setup_stations(client)
    rows = [{key: row[key] for key in ("id", "station", "resource")} for row in source["assignments"]]
    rows[1].update(station="ST1", resource="OP1")
    payload = {"revision": 3, "assignments": rows, "station_order": source["stations"]}
    preview = client.post(endpoint + "/board/preview", json=payload)
    assert preview.status_code == 200, preview.text
    selected = preview.json()["candidate"]
    assert selected["station_codes"] == ["ST1", "ST3", "ST4", "ST5", "ST2"]
    assert [station["code"] for station in selected["result"]["stations"]] == selected["station_codes"]
    assert [(row["id"], row["station"], row["resource"]) for row in selected["assignments"]] == [
        (row["id"], row["station"], row["resource"]) for row in rows]
    draft = client.post(endpoint + "/board/draft", json=payload)
    assert draft.status_code == 201, draft.text
    run = wait_run(client, endpoint, draft.json()["id"])
    saved = client.post(endpoint + f'/drafts/{run["drafts"][0]["id"]}/apply', json={"revision": 3, "confirmed": True})
    assert saved.status_code == 200, saved.text
    assert saved.json()["stations"] == selected["station_codes"]
    old = client.get(endpoint.removesuffix("/balance") + "/versions/3").json()
    assert old["configuration"]["stations"] == source["stations"]


def test_whole_station_reorder_checks_order_and_keeps_resources(system):
    client, _ = system
    source, endpoint = setup_stations(client)
    rows = [{key: row[key] for key in ("id", "station", "resource")} for row in source["assignments"]]
    order = ["ST2", "ST1", "ST3", "ST4", "ST5"]
    payload = {"revision": 3, "assignments": rows, "station_order": order}
    preview = client.post(endpoint + "/board/preview", json=payload).json()
    assert preview["candidate"]["station_codes"] == order
    assert preview["candidate"]["validation_status"] == "PASSED"
    assert any(item["code"] == "BOARD_FLOW_ORDER" for item in preview["candidate"]["warnings"])
    assert not preview["candidate"]["diffs"]
    bad = client.post(endpoint + "/board/preview", json={**payload, "station_order": ["ST1"] * 5}).json()
    assert bad["issues"][0]["code"] == "STATION_ORDER"
    policy = client.get(endpoint).json()["policy"]
    policy["operations"][str(rows[1]["id"])]["predecessors"] = [rows[0]["id"]]
    assert client.put(endpoint + "/policy", json={"revision": 3, "policy": policy}).status_code == 200
    blocked = client.post(endpoint + "/board/preview", json={**payload, "revision": 4}).json()
    assert blocked["candidate"] is None and blocked["issues"][0]["code"] == "PRECEDENCE"
