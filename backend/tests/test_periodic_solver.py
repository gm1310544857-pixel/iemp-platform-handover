from importlib import import_module


def task(key, point, resource, duration, *, predecessors=(), resources=None, group=None):
    return {"id": key, "point": point, "resources": [resource], "durations": [duration],
            "options": {point: [resources or [resource]]}, "predecessors": list(predecessors), "group": group}


def solve(operations, *, mode="MIN_STAFF", target=30, groups=None, **settings):
    module = import_module("app.periodic_solver")
    return module.solve_periodic(points=["A", "B"], current_groups=groups or {"A": ["A"], "B": ["B"]},
                                 operations=operations, kinds={"OP1": "OPERATOR", "OP2": "OPERATOR",
                                                               "OP3": "OPERATOR", "M1": "MACHINE"},
                                 target=target,
                                 mode=mode, time_limit=3, **settings)


def test_across_station_staffing_counts_work_and_round_trip():
    operations = [task(1, "A", "OP1", 7000), task(2, "B", "OP2", 7000, resources=["OP1", "OP2"])]
    at_limit = solve(operations, target=18000)["solutions"][0]
    assert at_limit["ct"] == 18000
    phases = [entry["phases"][0] for entry in at_limit["assignments"].values()]
    assert {phase["resource"] for phase in phases} == {"OP1"}
    assert {phase["start"] for phase in phases} == {0, 9000}
    faster = solve(operations, target=17999)["solutions"][0]
    assert {entry["phases"][0]["resource"] for entry in faster["assignments"].values()} == {"OP1", "OP2"}


def test_min_staff_cannot_reduce_headcount_by_moving_an_operation():
    second = task(2, "B", "OP2", 7)
    second["options"]["A"] = [["OP1"]]
    solution = solve([task(1, "A", "OP1", 7), second], target=14)["solutions"][0]
    assignments = solution["assignments"]
    assert assignments[1]["point"] == "A"
    assert assignments[2]["point"] == "B"
    assert {row["phases"][0]["resource"] for row in assignments.values()} == {"OP1", "OP2"}


def test_automatic_machine_releases_operator_for_work_at_another_point():
    operation = {"id": 1, "point": "A", "resources": ["OP1", "M1", "OP1"], "durations": [2000, 10000, 2000],
                 "options": {"A": [["OP1"], ["M1"], ["OP1"]]}, "predecessors": [], "group": None}
    operations = [operation, task(2, "B", "OP2", 6000, resources=["OP1", "OP2"])]
    solution = solve(operations, target=14000)["solutions"][0]
    schedule = solution["assignments"]
    assert schedule[1]["point"] == "A"
    assert schedule[1]["phases"][1]["resource"] == "M1"
    remote = schedule[2]["phases"][0]
    assert remote["resource"] == "OP1"
    assert remote["start"] == 4000
    assert remote["duration"] == 6000


def test_contiguous_merge_honors_product_flow_and_retains_fixed_device_position():
    operations = [task(1, "A", "OP1", 8), task(2, "B", "M1", 10, predecessors=[1])]
    result = solve(operations, mode="MIN_STATIONS", target=18)["solutions"][0]
    assert result["groups"] == {"ST1": ["A", "B"]}
    assert result["assignments"][2]["point"] == "B"
    assert result["assignments"][2]["phases"][0]["start"] == 8
    assert len(solve(operations, mode="MIN_STATIONS", target=17)["solutions"][0]["groups"]) == 2


def test_station_target_requires_the_complete_chain_in_one_logical_station():
    operations = [task(1, "A", "OP1", 7), task(2, "B", "OP2", 7, predecessors=[1])]
    for operation in operations:
        operation["station_chain"] = 1
    assert solve(operations, mode="MIN_STATIONS", target=20, target_stations=2)["status"] == "INFEASIBLE"
    result = solve(operations, mode="MIN_STATIONS", target=20, target_stations=1)
    assert result["solutions"][0]["groups"] == {"ST1": ["A", "B"]}


def test_same_machine_tasks_never_overlap():
    operations = [task(1, "A", "M1", 12), task(2, "A", "M1", 12)]
    limited = solve(operations, mode="VALIDATE", target=15)
    assert limited["status"] == "INFEASIBLE"
    assert solve(operations, mode="VALIDATE", target=24)["solutions"][0]["ct"] == 24


def test_group_cannot_staff_more_than_two_distinct_operators():
    operations = [task(1, "A", "OP1", 5), task(2, "B", "OP2", 5), task(3, "B", "OP3", 5)]
    result = solve(operations, mode="MIN_STATIONS", target=20)["solutions"][0]
    assert result["groups"] == {"ST1": ["A"], "ST2": ["B"]}


def test_pareto_front_has_both_tradeoffs_and_no_dominated_pair():
    operations = [task(1, "A", "OP1", 8), task(2, "A", "OP2", 8, resources=["OP1", "OP2"]),
                  task(3, "B", "M1", 7, predecessors=[1, 2])]
    result = solve(operations, mode="PARETO", target=18)
    assert [(len(solution["groups"]), len({phase["resource"] for row in solution["assignments"].values()
                                         for phase in row["phases"] if phase["resource"].startswith("OP")}))
            for solution in result["solutions"]] == [(1, 2), (2, 1)]


def test_periodic_verifier_rejects_overlapping_tasks_on_different_points():
    module = import_module("app.periodic_solver")
    operations = [task(1, "A", "OP1", 7), task(2, "B", "OP1", 7)]
    solution = {"ct": 20, "groups": {"A": ["A"], "B": ["B"]}, "assignments": {
        1: {"point": "A", "station": "A", "phases": [{"resource": "OP1", "start": 0, "duration": 7}]},
        2: {"point": "B", "station": "B", "phases": [{"resource": "OP1", "start": 5, "duration": 7}]},
    }}
    errors = module.verify_periodic(solution, points=["A", "B"], operations=operations,
                                    kinds={"OP1": "OPERATOR"},
                                    target=20)
    assert errors


def test_bottleneck_keeps_eligibility_for_pinned_outside_tasks():
    module = import_module("app.periodic_solver")
    operations = [task(1, "A", "OP1", 5), task(2, "D", "OP2", 5, resources=["OP1"])]
    result = module.solve_periodic(points=["A", "B", "C", "D"],
                                   current_groups={point: [point] for point in "ABCD"},
                                   operations=operations, kinds={"OP1": "OPERATOR", "OP2": "OPERATOR"},
                                   target=10, mode="BOTTLENECK", focus=["A"])
    assert result["status"] == "INFEASIBLE"
    assert not result["solutions"]


def test_bottleneck_cannot_transfer_tasks_past_the_adjacent_station():
    module = import_module("app.periodic_solver")
    movable = task(2, "A", "OP1", 5)
    movable["options"]["C"] = [["OP3"]]
    operations = [task(1, "A", "OP1", 9), movable, task(3, "B", "OP2", 8), task(4, "C", "OP3", 1)]
    result = module.solve_periodic(points=["A", "B", "C"], current_groups={point: [point] for point in "ABC"},
                                   operations=operations, kinds={f"OP{i}": "OPERATOR" for i in range(1, 4)},
                                   target=10, mode="BOTTLENECK", focus=["A"])
    assert result["status"] == "INFEASIBLE"


def test_periodic_verifier_rejects_duplicate_integer_and_text_assignment_ids():
    module = import_module("app.periodic_solver")
    row = {"point": "A", "station": "A", "phases": [{"resource": "OP1", "start": 0, "duration": 7}]}
    solution = {"ct": 10, "groups": {"A": ["A"], "B": ["B"]}, "assignments": {1: row, "1": row}}
    assert module.verify_periodic(solution, points=["A", "B"], operations=[task(1, "A", "OP1", 7)],
                                  kinds={"OP1": "OPERATOR"}, target=10)
