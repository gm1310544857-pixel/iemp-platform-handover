from decimal import Decimal as D

import pytest

from app.cycle import calculate

def assignment(station, resource, seconds):
    return dict(station=station, resource=resource, seconds=D(seconds), predecessors=[])

def test_parallel_and_shared_personnel():
    result = calculate(
        ["ST1", "ST2"],
        {"OP1": "OPERATOR", "OP2": "OPERATOR", "M1": "MACHINE"},
        [assignment("ST1", "OP1", "12.001"), assignment("ST1", "OP2", "15"),
         assignment("ST2", "OP1", "12.001"), assignment("ST2", "M1", "18")],
        D(25),
    )
    assert [x["ct"] for x in result["stations"]] == [D(15), D(18)]
    assert result["ct"] == D("28.002")
    assert result["operators"][0]["walking_seconds"] == 4
    assert result["line_balance"] == D("43.002") / D("56.004")
    assert result["shared_constraint"] is True
    assert result["bottleneck_stations"] == ["ST2"]
    assert result["bottleneck_operators"] == ["OP1"]
    assert result["machines"][0]["workload"] == 18

@pytest.mark.parametrize(("distance", "round_trip"), [(1, 4), (2, 8), (3, 12)])
def test_initial_labor_balance_counts_round_trip_between_physical_points(distance, round_trip):
    stations = [f"ST{point + 1}" for point in range(distance + 1)]
    result = calculate(stations, {"OP1": "OPERATOR", "OP2": "OPERATOR"}, [
        assignment(stations[0], "OP1", "10"), assignment(stations[-1], "OP1", "10"),
        assignment(stations[-1], "OP2", "40"),
    ], D(60))
    assert result["ct"] == D(40)
    assert result["walking_seconds"] == round_trip
    assert result["line_balance"] == D(60 + round_trip) / D(80)

def test_tied_bottlenecks_and_dynamic_size():
    stations = [f"ST{i}" for i in range(1, 14)]
    people = {f"OP{i}": "OPERATOR" for i in range(1, 14)}
    rows = [assignment(station, person, "0.001")
            for station, person in zip(stations, people) for _ in range(10)]
    result = calculate(stations, people, rows, D("0.010"))
    assert result["ct"] == D("0.010")
    assert result["line_balance"] == 1
    assert result["operator_count"] == 13
    assert result["bottleneck_stations"] == stations
    assert result["bottleneck_operators"] == list(people)
    assert sum(row["count"] for row in result["stations"]) == 130

def test_shared_personnel_can_tie_the_station_constraint():
    result = calculate(
        ["ST1", "ST2"], {"OP1": "OPERATOR", "OP2": "OPERATOR"},
        [assignment("ST1", "OP1", "6"), assignment("ST2", "OP1", "4"), assignment("ST1", "OP2", "10")],
        D(10),
    )
    assert result["ct"] == 14
    assert result["bottleneck_stations"] == ["ST1"]
    assert result["bottleneck_operators"] == ["OP1"]
    assert result["shared_constraint"]

@pytest.mark.parametrize("rows, target, message", [
    ([], D(90), "尚未配置工序"),
    ([assignment("ST1", "OP1", "18")], D(0), "目标 CT"),
    ([assignment("ST1", "OP1", "NaN")], D(90), "配置存在错误"),
    ([assignment("ST1", "OP1", "1.0001")], D(90), "配置存在错误"),
])
def test_unavailable_results(rows, target, message):
    result = calculate(["ST1"], {"M1": "MACHINE", "OP1": "OPERATOR"}, rows, target)
    assert result["ct"] is None and result["uph"] is None
    assert message in result["message"]

