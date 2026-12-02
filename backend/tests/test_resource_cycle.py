from decimal import Decimal as D

import pytest

from app.cycle import calculate

def row(resource, seconds, predecessors=None, station="ST1"):
    return dict(station=station, resource=resource, seconds=D(seconds), predecessors=predecessors)

@pytest.mark.parametrize("after,expected", [([], 12), ([1], 20)])
def test_machine_and_operator_parallel_or_in_order(after, expected):
    result = calculate(["ST1"], {"OP1": "OPERATOR", "M1": "MACHINE"},
                       [row("OP1", 8, []), row("M1", 12, after)], D(30))
    assert result["ct"] == expected
    assert result["stations"][0]["ct"] == expected
    assert result["operators"][0]["workload"] == 8
    assert result["machines"][0]["workload"] == 12
    assert result["line_balance"] == D(8) / expected

def test_precedence_can_overlap_unrelated_work():
    result = calculate(["ST1"], {"OP1": "OPERATOR", "OP2": "OPERATOR", "M1": "MACHINE"},
                       [row("OP1", 5, []), row("OP2", 10, []), row("M1", 8, [1]),
                        row("OP1", 4, [1])], D(30))
    assert result["ct"] == 13
    assert result["line_balance"] == D(19) / 26

def test_station_balance_counts_parallel_occupancy_once():
    result = calculate(["ST1", "ST2"], {"OP1": "OPERATOR", "OP2": "OPERATOR", "M1": "MACHINE"},
                       [row("OP1", 8), row("M1", 12), row("OP2", 6, station="ST2")], D(30))
    assert result["ct"] == 12
    assert result["line_balance"] == D(14) / 24
    assert result["station_balance"] == D(18) / 24


def test_unset_predecessors_default_to_parallel():
    result = calculate(["ST1"], {"OP1": "OPERATOR", "M1": "MACHINE"},
                       [row("OP1", 8), row("M1", 12)], D(30))
    assert result["ct"] == 12 and result["uph"] == 300
    assert result["message"] is None
    assert not result["errors"]
    assert result["operators"][0]["workload"] == 8
    assert result["machines"][0]["workload"] == 12

def test_machine_only_shared_across_stations():
    result = calculate(["ST1", "ST2"], {"M1": "MACHINE"},
                       [row("M1", 12), row("M1", 20, station="ST2")], D(30))
    assert result["ct"] == 32 and result["uph"] == D(3600) / 32
    assert result["operator_count"] == 0 and result["line_balance"] is None
    assert result["shared_resources"] == ["M1"]

@pytest.mark.parametrize("after,station", [([2], "ST1"), ([3], "ST1"), ([1], "ST2"), ([1, 1], "ST1")])
def test_invalid_predecessor_is_rejected(after, station):
    result = calculate(["ST1", "ST2"], {"OP1": "OPERATOR", "M1": "MACHINE"},
                       [row("OP1", 8, []), row("M1", 12, after, station)], D(30))
    assert result["ct"] is None and result["errors"][2]
