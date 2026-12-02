from decimal import Decimal
import pytest

from test_system import get_operation, operation_body, project_body, sample, system


def pump_definition(editor):
    preset = editor["builtin_preset"]["definition"]
    group = next(item for item in preset["groups"] if item["id"] == "g:pump")
    profile = preset["profiles"][0]
    return {"groups": [group], "profiles": [{**profile, "choices": {group["id"]: profile["choices"][group["id"]]}}],
            "selected_profile": profile["id"], "edges": [edge for edge in preset["edges"] if group["id"] in edge],
            "additions": {key: value for key, value in preset["additions"].items() if key in group["options"]}}


def test_current_route_reloads_saved_operations_without_preset_additions(system):
    client, _ = system
    project = sample(client)
    path = f"/api/projects/{project['id']}/route"
    editor = client.get(path).json()
    definition = editor["definition"]
    assert not definition["additions"]
    pad = next(row["key"] for row in editor["nodes"] if row["code"] == "PAD-4PCS")
    assert definition["free"][pad]["stations"] == []
    assert all(pad not in edge for edge in definition["edges"])
    draft = client.post(path + "/drafts", json={"revision": project["revision"], "definition": definition})
    assert draft.status_code == 201, draft.text
    preview = draft.json()["preview"]
    assert [row["code"] for row in preview["assignments"]] == [row["code"] for row in project["assignments"]]
    assert Decimal(preview["result"]["ct"]) == Decimal(project["result"]["ct"])
    assert Decimal(preview["result"]["stations"][2]["ct"]) == Decimal(project["result"]["stations"][2]["ct"])


@pytest.mark.parametrize("configured", [False, True])
def test_standard_route_is_available_in_empty_and_partial_projects(system, configured):
    client, _ = system
    load, work, unload = [get_operation(client, code)["id"] for code in ("PUMP-LD", "PUMP-QC", "PUMP-UL")]
    original = sample(client)
    created = client.post("/api/projects", json={
        "code": "LOAD-STANDARD", "name": "标准路线测试", "target_ct": "90",
        "stations": ["ST1"] if configured else [],
        "resources": [{"code": "OP1", "resource_type": "OPERATOR"}] if configured else [],
        "assignments": [{"operation_id": load, "station": "ST1", "resource": "OP1"}] if configured else [],
    })
    assert created.status_code == 201, created.text
    project = created.json()
    root = f"/api/projects/{project['id']}"
    preset = client.get(root + "/route").json()["builtin_preset"]
    assert preset is not None
    assert preset["categories"][:5] == ["PUMP", "SWEDGE", "HLT", "TURN", "Final"]
    definition = {**preset["definition"], "configuration_only": True}
    assert {group["id"] for group in definition["groups"]} >= {"g:pump", "g:swedge", "g:hlt", "g:turn-plug", "g:final-label"}
    assert not any(row["station"] or row["resource"] for row in definition["additions"].values()
                   if row["operation_id"] in {work, unload} and not configured)
    draft = client.post(root + "/route/drafts", json={"revision": project["revision"], "definition": definition})
    assert draft.status_code == 201, draft.text
    assert [row["operation_id"] for row in draft.json()["preview"]["assignments"]] == ([load] if configured else [])
    applied = client.post(root + f"/route/drafts/{draft.json()['id']}/apply", json={
        "revision": project["revision"], "confirmed": True,
    })
    assert applied.status_code == 200, applied.text
    saved = applied.json()
    assert saved["stations"] == project["stations"]
    assert saved["resources"] == project["resources"]
    assert client.get(root + "/route").json()["has_published_route"]
    body = project_body(saved, stations=["ST1"], resources=[{"code": "OP1", "resource_type": "OPERATOR"}],
                        assignments=[{"operation_id": key, "station": "ST1", "resource": "OP1"}
                                     for key in (load, work, unload)])
    updated = client.put(root, json=body)
    assert updated.status_code == 200, updated.text
    route = client.get(root + "/route").json()
    codes = {node["key"]: node["code"] for node in route["nodes"]}
    assert {(codes[a], codes[b]) for a, b in route["active_edges"]} == {("PUMP-LD", "PUMP-QC"), ("PUMP-QC", "PUMP-UL")}
    assert client.get(f'/api/projects/{original["id"]}').json() == original


def test_balance_uses_published_route_instead_of_standard_sequence(system):
    client, _ = system
    project = sample(client)
    root = f"/api/projects/{project['id']}"
    steps = {row["code"]: row["id"] for row in project["assignments"]}
    route = root + "/route"
    load, unload = (f"o:{steps[code]}" for code in ("PUMP-LD", "PUMP-UL"))
    saved = client.post(route + "/drafts", json={"revision": project["revision"], "definition": {"edges": [[load, unload]]}})
    assert saved.status_code == 201, saved.text
    applied = client.post(route + f"/drafts/{saved.json()['id']}/apply",
                          json={"revision": project["revision"], "confirmed": True})
    assert applied.status_code == 200, applied.text
    assignment_ids = {row["code"]: row["id"] for row in applied.json()["assignments"]}
    eligibility = client.get(root + "/balance/quick").json()["eligibility"]
    assert eligibility[str(assignment_ids["PUMP-QC"])]["predecessors"] == []
    assert eligibility[str(assignment_ids["PUMP-UL"])]["predecessors"] == [assignment_ids["PUMP-LD"]]


def test_priority_routes_use_only_configured_operations(system):
    client, _ = system
    project = sample(client)
    root = f"/api/projects/{project['id']}"
    preset = client.get(root + "/route").json()["builtin_preset"]["definition"]
    preset["configuration_only"] = True
    group = next(group for group in preset["groups"] if group["id"] == "g:pump")
    profile = preset["profiles"][0]
    actual = profile["choices"][group["id"]]
    profile["choices"][group["id"]] = next(key for key in group["options"] if key != actual)
    draft = client.post(root + "/route/drafts", json={"revision": project["revision"], "definition": preset})
    assert draft.status_code == 201, draft.text
    preview = draft.json()["preview"]
    assert {row["id"] for row in preview["assignments"]} == {row["id"] for row in project["assignments"]}
    assert preview["pending_assignments"] == []
    applied = client.post(root + f"/route/drafts/{draft.json()['id']}/apply",
                          json={"revision": project["revision"], "confirmed": True})
    assert applied.status_code == 200, applied.text
    published = applied.json()
    assert {row["id"] for row in published["assignments"]} == {row["id"] for row in project["assignments"]}
    body = project_body(published)
    operation = get_operation(client, "PUMP-QC-WH")
    index = next(i for i, row in enumerate(published["assignments"]) if row["code"] == "PUMP-QC")
    body["assignments"][index] = {"operation_id": operation["id"], "station": "ST1", "resource": "OP1"}
    updated = client.put(root, json=body)
    assert updated.status_code == 200, updated.text
    rows = {row["code"]: row["id"] for row in updated.json()["assignments"]}
    assert "PUMP-QC" not in rows and "TURN-Over" not in rows
    dependencies = client.get(root + "/balance/periodic").json()["predecessors"]
    assert dependencies[str(rows["PUMP-QC-WH"])] == [rows["PUMP-LD"]]
    assert rows["PUMP-QC-WH"] in dependencies[str(rows["PUMP-UL"])]


def test_priority_draft_can_be_saved_before_station_and_resource_assignment(system):
    client, _ = system
    project = sample(client)
    url = f"/api/projects/{project['id']}/route"
    definition = pump_definition(client.get(url).json())
    operation = get_operation(client, "PAD-2PCS")
    key = f"new:{operation['id']}"
    definition["additions"][key] = {"operation_id": operation["id"]}
    definition["edges"].append([definition["edges"][1][1], key])
    definition["confirmed"] = True
    request = {"revision": project["revision"]}
    response = client.post(url + "/drafts", json={**request, "definition": definition})
    assert response.status_code == 201, response.text
    draft = response.json()
    assert draft["preview"]["result"] is None
    assert draft["preview"]["pending_assignments"] == [key]
    assert client.post(url + f"/drafts/{draft['id']}/apply", json={**request, "confirmed": True}).status_code == 422
    assert client.post(url + f"/drafts/{draft['id']}/assignments", json={**request, "assignments": {
        key: {"station": "ST1", "resource": "M1"},
    }}).status_code == 422
    saved = client.post(url + f"/drafts/{draft['id']}/assignments", json={**request, "assignments": {
        key: {"station": "ST1", "resource": "OP1"},
    }})
    assert saved.status_code == 201, saved.text
    configured = saved.json()
    assert configured["id"] != draft["id"]
    assert configured["preview"]["pending_assignments"] == []
    assert Decimal(configured["preview"]["result"]["ct"]) == Decimal("69.5")
    assert [row["code"] for row in configured["preview"]["assignments"] if row["station"] == "ST1"][-1] == "PAD-2PCS"
    assert client.get(f"/api/projects/{project['id']}").json() == project


def test_route_can_add_library_operation_and_remove_or_restore_existing_step(system):
    client, _ = system
    original = sample(client)
    project = f"/api/projects/{original['id']}"
    path = project + "/route"
    definition = pump_definition(client.get(path).json())
    library = get_operation(client, "PUMP-UL")
    new = client.post("/api/operations", json=operation_body(library, code="PUMP-EXTRA", seconds=11))
    assert new.status_code == 201, new.text
    operation_id = new.json()["id"]
    unload = definition["edges"][1][1]
    key = f"new:{operation_id}"
    definition["additions"][key] = {"operation_id": operation_id, "station": "ST1", "resource": "OP1"}
    definition["edges"].append([unload, key])
    definition["excluded"] = [unload]
    definition["confirmed"] = True

    def save(revision):
        result = client.post(path + "/drafts", json={"revision": revision, "definition": definition})
        assert result.status_code == 201, result.text
        return result.json()

    def pump_sequence(assignments):
        return [row["code"] for row in assignments if row["station"] == "ST1"]

    draft = save(original["revision"])
    assert pump_sequence(draft["preview"]["assignments"]) == ["PUMP-LD", "PUMP-QC", "PUMP-EXTRA"]
    assert client.get(project).json() == original
    applied = client.post(path + f"/drafts/{draft['id']}/apply", json={"revision": original["revision"], "confirmed": True})
    assert applied.status_code == 200, applied.text
    current = applied.json()
    assert unload in client.get(path).json()["definition"]["excluded"]
    assert get_operation(client, "PUMP-UL")["id"] == library["id"]
    definition = client.get(path).json()["definition"]
    definition["excluded"] = []
    restored = save(current["revision"])
    assert pump_sequence(restored["preview"]["assignments"]) == ["PUMP-LD", "PUMP-QC", "PUMP-UL", "PUMP-EXTRA"]


def test_independent_branch_position_applies_only_to_selected_alternative(system):
    client, _ = system
    project = sample(client)
    root = f"/api/projects/{project['id']}/route"
    definition = pump_definition(client.get(root).json())
    group = definition["groups"][0]
    current = definition["profiles"][0]["choices"][group["id"]]
    unload = definition["edges"][1][1]
    definition["edges"].append([unload, current])

    def preview():
        response = client.post(root + "/drafts", json={"revision": project["revision"], "definition": definition})
        assert response.status_code == 201, response.text
        return response.json()["preview"]

    selected = preview()
    assert [row["code"] for row in selected["assignments"] if row["station"] == "ST1"] == ["PUMP-LD", "PUMP-UL", "PUMP-QC"]
    assert [unload, current] in selected["edges"]
    definition["profiles"][0]["choices"][group["id"]] = group["options"][-1]
    alternative = preview()
    assert [row["code"] for row in alternative["assignments"] if row["station"] == "ST1"] == ["PUMP-LD", "PUMP-QC-WH", "PUMP-UL"]
    assert current in alternative["inactive"]
    assert not any(current in edge for edge in alternative["edges"])

    definition["profiles"][0]["choices"][group["id"]] = current
    definition["confirmed"] = True
    saved = client.post(root + "/drafts", json={"revision": project["revision"], "definition": definition})
    applied = client.post(root + f"/drafts/{saved.json()['id']}/apply", json={"revision": project["revision"], "confirmed": True})
    assert applied.status_code == 200, applied.text
    editor = client.get(root).json()
    assert [unload, current] in editor["definition"]["edges"]
    assert [unload, current] not in editor["builtin_preset"]["definition"]["edges"]


def test_moving_to_free_pool_preserves_branch_and_condition_selection(system):
    client, _ = system
    project = sample(client)
    root = f"/api/projects/{project['id']}/route"
    editor = client.get(root).json()
    definition = pump_definition(editor)
    group = definition["groups"][0]
    profile = definition["profiles"][0]
    chosen = profile["choices"][group["id"]]
    backup = group["options"][-1]
    inspection = next(row["key"] for row in editor["nodes"] if row["code"] == "Final inspection +10")
    start, end = definition["edges"][0][0], definition["edges"][1][1]
    definition["free"] = {chosen: {}, backup: {}, inspection: {}}
    definition["conditional"] = {inspection: {"boms": ["B"]}}

    def preview():
        response = client.post(root + "/drafts", json={"revision": project["revision"], "definition": definition})
        assert response.status_code == 201, response.text
        return response.json()["preview"]

    first = preview()
    assert [start, end] in first["edges"]
    assert all(chosen not in edge for edge in first["edges"])
    assert chosen not in first["inactive"]
    assert {backup, inspection} <= set(first["inactive"])
    assert sum(row["route_key"] == chosen for row in first["assignments"]) == 1

    profile["choices"][group["id"]] = backup
    profile["bom"] = "B"
    second = preview()
    assert chosen in second["inactive"]
    assert {backup, inspection} <= {row["route_key"] for row in second["assignments"]}


def test_removed_selected_branch_requires_explicit_choice_even_with_one_remaining(system):
    client, _ = system
    source = sample(client)
    path = f"/api/projects/{source['id']}/route"
    definition = pump_definition(client.get(path).json())
    group = definition["groups"][0]
    profile = definition["profiles"][0]
    first, current, remaining = group["options"]
    definition["additions"].pop(first)
    definition["excluded"] = [current]
    group["options"] = [remaining]

    def save():
        return client.post(path + "/drafts", json={"revision": source["revision"], "definition": definition})

    assert save().status_code == 422
    profile["choices"][group["id"]] = remaining
    response = save()
    assert response.status_code == 201, response.text
    preview = response.json()["preview"]
    assert [row["code"] for row in preview["assignments"] if row["station"] == "ST1"] == ["PUMP-LD", "PUMP-QC-WH", "PUMP-UL"]


def test_builtin_route_uses_saved_choices_and_keeps_pad_independent(system):
    client, _ = system
    project = sample(client)
    root = f"/api/projects/{project['id']}"
    preset = client.get(root + "/route").json()["builtin_preset"]["definition"]
    codes = {f'o:{row["id"]}': row["code"] for row in project["assignments"]}
    library = {op["id"]: op["code"] for op in client.get("/api/operations", params={"size": 200}).json()["items"]}
    codes.update({key: library[entry["operation_id"]] for key, entry in preset["additions"].items()})
    options = {group["id"]: [codes[key] for key in group["options"]] for group in preset["groups"]}
    assert options == {
        "g:pump": ["PUMP-NO-CONN", "PUMP-QC", "PUMP-QC-WH"],
        "g:hlt": ["HLT-ICV-0P", "HLT-ICV-1P", "HLT-ICV-2P"],
        "g:swedge": ["SWEDGE-1P", "SWEDGE-2P", "SWEDGE-3P", "SWEDGE-QC-TUG"],
        "g:turn-plug": ["TURN-PLUG", "TURN-PLUG-Vaccum"],
        "g:turn-hs": ["TURN-HS-3BOSS", "TURN-HS-4BOSS", "TURN-HS-5BOSS"],
        "g:turn-strap": ["TURN-STRAP-Strap Boss", "TURN-STRAP-Bishop", "TURN-STRAP-MMA", "TURN-STRAP-MO1"],
        "g:final-label": ["Print/Scan/stick P-label", "Print/stick Container-label"],
        "g:final-plug": ["ICV + 1 plug", "ICV + 2 plug", "ICV + 3 plug"],
        "g:final-pack": ["Loading FG to container(Rack)", "Loading FG to container(Boarding Box)"],
    }
    pad, = preset["free"]
    assert codes[pad] == "PAD-4PCS" and preset["free"][pad]["allow_cross_station"]
    assert preset["free"][pad]["confirmed"] and not preset["free"][pad]["stations"]
    assert all(pad not in edge for edge in preset["edges"])
    turn_over = next(key for key, code in codes.items() if code == "TURN-Over")
    assert preset["optional"][turn_over] is False
    assert ["g:turn-plug", turn_over] in preset["edges"]
    assert [turn_over, "g:turn-hs"] in preset["edges"]
    assert not preset["confirmed"]
    draft = client.post(root + "/route/drafts", json={"revision": project["revision"], "definition": preset})
    assert draft.status_code == 201, draft.text
    preview = draft.json()["preview"]
    rows = {row["route_key"]: row["code"] for row in preview["assignments"]}
    assert set(rows.values()) == {row["code"] for row in project["assignments"]}
    assert [row["code"] for row in preview["assignments"] if row["station"] == "ST3"] == [
        "HLT-LD", "HLT-ICV-1P", "HLT-UL", "PAD-4PCS",
    ]
    assert {(rows[a], rows[b]) for a, b in preview["edges"]} >= {
        ("TURN-PLUG", "TURN-HS-3BOSS"),
        ("TURN-HS-3BOSS", "TURN-STRAP-Strap Boss"), ("TURN-STRAP-Strap Boss", "TURN-UL"),
        ("Print/Scan/stick P-label", "ICV + 1 plug"), ("ICV + 1 plug", "Final inspection +10"),
        ("Final inspection +10", "Loading FG to container(Rack)"),
    }
    assert Decimal(preview["result"]["ct"]) == Decimal("69.5")
    assert client.get(root).json() == project
    apply_url = root + f"/route/drafts/{draft.json()['id']}/apply"
    assert client.post(apply_url, json={"revision": project["revision"], "confirmed": False}).status_code == 422
    applied = client.post(apply_url,
                          json={"revision": project["revision"], "confirmed": True})
    assert applied.status_code == 200, applied.text
    published = applied.json()
    pad_id = next(row["id"] for row in published["assignments"] if row["route_key"] == pad)
    policy = client.get(root + "/balance").json()["policy"]
    policy["resources"]["OP3"] = {"station": "ST3", "qualified_categories": ["PAD"]}
    policy["resources"]["OP4"] = {"station": "ST4", "qualified_categories": ["PAD"]}
    updated = client.put(root + "/balance/policy", json={"revision": published["revision"], "policy": policy})
    assert updated.status_code == 200, updated.text
    eligibility = client.get(root + "/balance/quick").json()["eligibility"][str(pad_id)]
    assert eligibility["stations"] == ["ST3", "ST4"], eligibility
    assert eligibility["confirmed_predecessors"] == []


def test_builtin_route_keeps_existing_turn_over_enabled(system):
    client, _ = system
    project = sample(client)
    root = f"/api/projects/{project['id']}"
    operation = get_operation(client, "TURN-Over")
    configuration = project_body(project)
    configuration["assignments"].append({
        "operation_id": operation["id"], "operation_version": operation["version"],
        "station": "ST4", "resource": "OP4",
    })
    updated = client.put(root, json=configuration)
    assert updated.status_code == 200, updated.text
    editor = client.get(root + "/route").json()
    turn_over = next(node["key"] for node in editor["nodes"] if node["code"] == "TURN-Over")
    preset = editor["builtin_preset"]["definition"]
    assert preset["optional"][turn_over] is True
    draft = client.post(root + "/route/drafts", json={"revision": editor["revision"], "definition": preset})
    assert draft.status_code == 201, draft.text
    preview = draft.json()["preview"]
    turn_codes = [row["code"] for row in preview["assignments"] if row["category"] == "TURN"]
    assert turn_codes[:4] == ["TURN-LD", "TURN-PLUG", "TURN-Over", "TURN-HS-3BOSS"]


def test_pump_branch_draft_applies_and_preserves_history(system):
    client, _ = system
    project = sample(client)
    root = f"/api/projects/{project['id']}"
    base = root + "/route"
    response = client.get(base)
    assert response.status_code == 200
    editor = response.json()
    suggested = pump_definition(editor)
    group = suggested["groups"][0]
    assert {node["code"] for node in editor["nodes"] if node["key"] in group["options"]} == {"PUMP-QC"}
    assert len(group["options"]) == 3
    draft = client.post(base + "/drafts", json={"revision": project["revision"], "definition": suggested})
    assert draft.status_code == 201, draft.text
    assert not draft.json()["definition"]["confirmed"]
    hlt_ct = Decimal(project["result"]["stations"][2]["ct"])
    assert Decimal(draft.json()["preview"]["result"]["stations"][2]["ct"]) == hlt_ct
    assert client.get(root).json() == project
    applied = client.post(base + f"/drafts/{draft.json()['id']}/apply", json={"revision": 1, "confirmed": True})
    assert applied.status_code == 200, applied.text
    first = applied.json()
    assert len(first["assignments"]) == 19
    assert [r["code"] for r in first["assignments"][:3]] == ["PUMP-LD", "PUMP-QC", "PUMP-UL"]
    assert first["assignments"][1]["predecessors"] == [1]
    assert first["assignments"][2]["predecessors"] == [2]
    assert Decimal(first["result"]["stations"][2]["ct"]) == hlt_ct
    next_def = client.get(base).json()["definition"]
    next_def["profiles"][0]["choices"][group["id"]] = group["options"][0]
    changed = client.post(base + "/drafts", json={"revision": 2, "definition": next_def})
    assert changed.status_code == 201, changed.text
    applied = client.post(base + f"/drafts/{changed.json()['id']}/apply", json={"revision": 2, "confirmed": True})
    assert applied.status_code == 200, applied.text
    second = applied.json()
    assert [r["code"] for r in second["assignments"][:3]] == ["PUMP-LD", "PUMP-NO-CONN", "PUMP-UL"]
    assert Decimal(second["result"]["stations"][0]["ct"]) != Decimal(first["result"]["stations"][0]["ct"])
    assert client.get(root + "/versions/2").json()["configuration"]["assignments"] == first["assignments"]
    view = client.get(base).json()
    assert view["definition"]["profiles"][0]["choices"][group["id"]] == group["options"][0]
    standard = pump_definition(view)
    assert standard["profiles"][0]["choices"][group["id"]] == group["options"][0]


def test_condition_profile_and_free_operation_integrate_with_balance(system):
    client, _ = system
    source = sample(client)
    base = f"/api/projects/{source['id']}"
    path = base + "/route"
    policy = client.get(base + "/balance").json()["policy"]
    policy["resources"]["OP4"] = {"station":"ST4","qualified_categories":["TURN"]}
    policy["resources"]["OP5"] = {"station":"ST5","qualified_categories":["TURN"]}
    assert client.put(base + "/balance/policy", json={"revision":1,"policy":policy}).status_code == 200
    editor = client.get(path).json()
    nodes = {row["code"]:row["key"] for row in editor["nodes"]}
    free, conditional = nodes["TURN-PLUG"], nodes["Final inspection +10"]
    definition = {"profiles":[{"id":"p:A","name":"型号 A","bom":"A"},{"id":"p:B","name":"型号 B","bom":"B"}],
                  "selected_profile":"p:A","confirmed":True,
                  "free":{free:{"stations":["ST4","ST5"],"confirmed":True,"time_kind":"OPERATOR"}},
                  "conditional":{conditional:{"boms":["B"]}}}
    saved = client.post(path + "/drafts",json={"revision":2,"definition":definition})
    assert saved.status_code == 201, saved.text
    published = client.post(path + f'/drafts/{saved.json()["id"]}/apply',json={"revision":2,"confirmed":True})
    assert published.status_code == 200, published.text
    result = published.json()
    assert len(result["assignments"]) == 18
    assert conditional not in {row["route_key"] for row in result["assignments"]}
    free_row = next(row for row in result["assignments"] if row["route_key"] == free)
    quick = client.get(base + "/balance/quick").json()
    assert quick["eligibility"][str(free_row["id"])]["stations"] == ["ST4","ST5"]
    definition["selected_profile"] = "p:B"
    updated = client.post(path + "/drafts",json={"revision":3,"definition":definition})
    reverted = client.post(path + f'/drafts/{updated.json()["id"]}/apply',json={"revision":3,"confirmed":True})
    assert reverted.status_code == 200, reverted.text
    assert conditional in {row["route_key"] for row in reverted.json()["assignments"]}


def test_route_rejects_cycle_and_unselected_branch(system):
    client, _ = system
    source = sample(client)
    path = f"/api/projects/{source['id']}/route"
    definition = pump_definition(client.get(path).json())
    invalid = {**definition, "edges":[*definition["edges"], [definition["edges"][1][1], definition["edges"][0][0]]]}
    response = client.post(path + "/drafts", json={"revision":1,"definition":invalid})
    assert response.status_code == 422 and "循环" in response.json()["detail"]
    definition["profiles"][0]["choices"] = {}
    response = client.post(path + "/drafts", json={"revision":1,"definition":definition})
    assert response.status_code == 422 and "选择一条" in response.json()["detail"]
