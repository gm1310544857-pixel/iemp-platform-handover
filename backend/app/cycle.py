from collections import Counter, defaultdict
from decimal import Decimal

ZERO = Decimal(0)
HOUR = Decimal(3600)
WALK_SECONDS_PER_STEP = 2
MODEL_VERSION = "resource_precedence_walk_v3"
WALKING_NOTE = "跨作业点单程每跨一站计 2 秒，并计入下一周期的返回。人工线平衡率包含人工操作和走动。"
MODEL_NOTE = "同工位不同资源默认并行。同一资源按表顺序执行，指定前序的工序等待前序完成。" + WALKING_NOTE


def cyclic_pairs(items):
    return zip(items, items[1:] + items[:1])


def walking_steps(point_order):
    return sum(abs(destination - source) for source, destination in cyclic_pairs(point_order))

def valid_seconds(value):
    return (isinstance(value, Decimal) and value.is_finite()
            and ZERO < value < Decimal("1000000000")
            and value == value.quantize(Decimal("0.001")))


def occupied_seconds(intervals):
    occupied = end = ZERO
    for start, stop in sorted(intervals):
        occupied += max(ZERO, stop - max(start, end))
        end = max(end, stop)
    return occupied


def station_balance_ratio(intervals, station_count, ct):
    return (sum(occupied_seconds(group) for group in intervals.values()) / (station_count * ct)
            if station_count and ct else None)


def scheduled_station_balance(schedule, station_count, ct):
    intervals = defaultdict(list)
    for phase in schedule:
        start = Decimal(str(phase["start"]))
        intervals[phase["station"]].append((start, start + Decimal(str(phase["seconds"]))))
    return station_balance_ratio(intervals, station_count, ct)


def calculate(stations, resources, rows, target_ct, errors=None, *, serial_stations=None):
    """Compute earliest completion in row order for each station, using Decimal seconds."""
    issues = {key: list(messages) for key, messages in (errors or {}).items()}
    station_codes = set(stations)
    serial = set(serial_stations or ())
    workload = defaultdict(Decimal)
    resource_stations = defaultdict(set)
    station_count = Counter()
    resource_count = Counter()
    last_finish = defaultdict(Decimal)
    completion = {}
    station_ct = defaultdict(Decimal)
    station_intervals = defaultdict(list)
    for sequence, row in enumerate(rows, 1):
        station, resource, seconds = row["station"], row["resource"], row["seconds"]
        row_errors = issues.setdefault(sequence, [])
        if station not in station_codes and not any("工位" in text for text in row_errors):
            row_errors.append("请选择有效工位")
        if resource not in resources and not any("资源" in text for text in row_errors):
            row_errors.append("请选择有效资源")
        if not valid_seconds(seconds) and not row_errors:
            row_errors.append("工时无效")
        predecessors = row.get("predecessors")
        if predecessors is not None and (
            len(set(predecessors)) != len(predecessors)
            or any(not 1 <= index < sequence or rows[index - 1]["station"] != station for index in predecessors)
        ):
            row_errors.append("前序工序须是同工位中排在本工序之前的工序，且不可重复")
        phases = [(resource, seconds)]
        if row.get("phases"):
            phases = [(phase["resource"], Decimal(str(phase["seconds"]))) for phase in row["phases"]]
            if (any(code not in resources or not valid_seconds(length) for code, length in phases)
                    or {resources.get(code) for code, _ in phases} != {"OPERATOR", "MACHINE"}
                    or sum(length for _, length in phases) != seconds):
                row_errors.append("组合时间须包含有效人工和设备阶段，且合计等于标准工时")
        if row_errors:
            continue
        del issues[sequence]
        station_count[station] += 1
        prior_finish = max((completion.get(index, ZERO) for index in predecessors or []), default=ZERO)
        finish = max(prior_finish, station_ct[station] if station in serial else ZERO)
        for code, length in phases:
            resource_stations[code].add(station)
            workload[code] += length
            start = max(last_finish[station, code], finish)
            finish = start + length
            station_intervals[station].append((start, finish))
            last_finish[station, code] = finish
        for code in {code for code, _ in phases}:
            resource_count[code] += 1
        completion[sequence] = finish
        station_ct[station] = max(station_ct[station], finish)

    target_valid = valid_seconds(target_ct)
    result = dict(ct=None, uph=None, line_balance=None, station_balance=None, operator_count=None, walking_seconds=None,
                  target_ct=target_ct if target_valid else None,
                  target_uph=HOUR / target_ct if target_valid else None,
                  target_met=None, target_delta=None, stations=[], operators=[], machines=[],
                  bottleneck_stations=[], bottleneck_operators=[], bottleneck_machines=[],
                  shared_constraint=False, shared_resources=[],
                  errors=issues, model_version=MODEL_VERSION, model_note=MODEL_NOTE, message=None)
    if serial_stations is not None:
        result["serial_stations"] = [station for station in stations if station in serial]
        result["model_note"] = "同站按前序排程，同资源顺序占用。需串行的工位按执行顺序完成各工序。" + WALKING_NOTE
    if not target_valid:
        result["message"] = "目标 CT 必须大于 0 且最多三位小数。"
    elif issues:
        result["message"] = "工序配置存在错误，请修正后再计算。"
    elif not rows:
        result["message"] = "尚未配置工序，请先添加工序及资源。"
    if result["message"]:
        return result

    max_station = max(station_ct.values())
    operators = [code for code, kind in resources.items() if kind == "OPERATOR" and code in workload]
    machines = [code for code, kind in resources.items() if kind == "MACHINE" and code in workload]
    point_order = {station: index for index, station in enumerate(stations)}
    # A configuration without a timed schedule uses the physical station order for the round trip.
    travel = {code: walking_steps(sorted(point_order[point] for point in resource_stations[code])) * WALK_SECONDS_PER_STEP
              for code in operators}
    for code, walking in travel.items():
        workload[code] += walking
    line_ct = max(max_station, max(workload.values()))

    def loads(codes):
        highest = max((workload[code] for code in codes), default=ZERO)
        return [dict(code=code, workload=workload[code], count=resource_count[code],
                     **({"walking_seconds": travel[code], "work_seconds": workload[code] - travel[code]} if code in travel else {}),
                     utilization=workload[code] / line_ct,
                     bottleneck=workload[code] == highest) for code in codes]

    stations_result = []
    for station in stations:
        ct = station_ct[station]
        stations_result.append(dict(code=station, ct=ct or None, uph=HOUR / ct if ct else None,
                                    count=station_count[station], bottleneck=ct == max_station))
    operator_loads = loads(operators)
    machine_loads = loads(machines)
    shared = [code for code in resources if workload.get(code) == line_ct and len(resource_stations[code]) > 1]
    result.update(
        operator_count=len(operators), walking_seconds=sum(travel.values()),
        stations=stations_result, operators=operator_loads, machines=machine_loads,
        ct=line_ct, uph=HOUR / line_ct, target_met=line_ct <= target_ct, target_delta=line_ct - target_ct,
        line_balance=sum(workload[code] for code in operators) / (len(operators) * line_ct) if operators else None,
        station_balance=station_balance_ratio(station_intervals, len(stations), line_ct),
        shared_constraint=bool(shared), shared_resources=shared,
        bottleneck_stations=[row["code"] for row in stations_result if row["bottleneck"]],
        bottleneck_operators=[row["code"] for row in operator_loads if row["bottleneck"]],
        bottleneck_machines=[row["code"] for row in machine_loads if row["bottleneck"]],
    )
    return result


def with_station_balance(result, config, *, assignments=None, schedule=None):
    """Use the saved inputs and schedule to fill the display value for earlier results."""
    if not result or "station_balance" in result:
        return result
    saved_ct = result.get("ct")
    if not saved_ct:
        return {**result, "station_balance": None}
    ct = Decimal(str(saved_ct))
    stations = [row["code"] for row in result.get("stations", ())]
    phases = schedule or result.get("schedule")
    ratio = None
    if phases:
        ratio = scheduled_station_balance(phases, len(stations), ct)
    elif not result.get("periodic_validated"):
        rows = config.get("assignments", ()) if assignments is None else assignments
        replay = calculate(stations, {row["code"]: row["resource_type"] for row in config.get("resources", ())},
                           [{**row, "seconds": Decimal(str(row["seconds"]))} for row in rows],
                           Decimal(str(result.get("target_ct") or ct)),
                           serial_stations=result.get("serial_stations", config.get("serial_stations")))
        if replay["ct"] == ct:
            ratio = replay["station_balance"]
    return {**result, "station_balance": str(ratio) if ratio is not None else None}


def with_current_walking_estimate(result, config):
    """Re-read an active older configuration without rewriting its recorded version."""
    if not result.get("ct") or result.get("model_version") == MODEL_VERSION:
        return result
    replay = calculate(config["stations"], {row["code"]: row["resource_type"] for row in config["resources"]},
                       [{**row, "seconds": Decimal(str(row["seconds"]))} for row in config["assignments"]],
                       Decimal(str(config["target_ct"])), serial_stations=config.get("serial_stations"))
    return replay if replay.get("walking_seconds") else result

