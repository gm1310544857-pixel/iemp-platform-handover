from collections import defaultdict
from decimal import Decimal
import re

from .balance import issue
from .cycle import calculate
from .periodic_balance import PeriodicProblem, milliseconds, periodic_upper_bound
from .station_numbering import station_code


def board_operations(plan, rows):
    selected = plan.selected(rows) if board_machine_points(plan, rows) is not None else None
    if selected is None:
        return None
    by_id = {op["id"]: op for op in selected}
    previous = {}
    for row in rows:
        key, point = row["id"], row["station"]
        by_id[key]["resources"] = [choices[0] for choices in by_id[key]["options"][point]]
        if point in previous:
            by_id[key]["start_after"] = previous[point]
        previous[point] = key
    return selected


def board_machine_points(plan, rows):
    homes = {code: point for code, point in plan.plan.homes.items() if plan.kinds[code] == "MACHINE"}
    for row in rows:
        point = row["station"]
        for phase in row.get("phases") or [row]:
            code = phase["resource"]
            if plan.kinds.get(code) == "MACHINE" and homes.setdefault(code, point) != point:
                return None
    return homes


def reopenable_board_points(plan):
    occupied = set(board_machine_points(plan, []).values()) | {row["station"] for row in plan.plan.rows.values()}
    candidates = []
    for points in plan.groups.values():
        active = [index for index, point in enumerate(points) if point in occupied] or [0]
        candidates.extend(points[:active[0]])
        candidates.extend(reversed(points[active[-1] + 1:]))
    return candidates


def board_station_groups(plan, rows, closed_stations, added_stations=()):
    """Remove empty logical stations while keeping their physical points in the line layout."""
    if not closed_stations and not added_stations:
        return plan.groups
    closed = set(closed_stations)
    if len(closed) != len(closed_stations) or not closed <= plan.groups.keys() or len(closed) >= len(plan.groups):
        return None
    occupied = {row["station"] for row in rows}
    occupied.update(point for code, point in plan.plan.homes.items() if plan.kinds[code] == "MACHINE")
    groups, leading = [], []
    for station, points in plan.groups.items():
        if station in closed:
            if occupied.intersection(points):
                return None
            (groups[-1] if groups else leading).extend(points)
        else:
            groups.append([*leading, *points])
            leading.clear()
    added = set(added_stations)
    fresh = [point for point in added_stations if point not in plan.plan.station_order]
    if (len(added) != len(added_stations) or added.difference(fresh, reopenable_board_points(plan))
            or any(not re.fullmatch(r"ST[1-9][0-9]*", point) for point in fresh)):
        return None
    if added:
        expanded = []
        for points in groups:
            remaining = []
            for point in points:
                if point not in added:
                    remaining.append(point)
                    continue
                if remaining:
                    expanded.append(remaining)
                    remaining = []
                expanded.append([point])
            if remaining:
                expanded.append(remaining)
        expanded.extend([point] for point in fresh)
        if len(expanded) != len(groups) + len(added):
            return None
        groups = expanded
    return {station_code(index): points for index, points in enumerate(groups)}


def board_trial_problem(plan, groups):
    extra = [point for points in groups.values() for point in points if point not in plan.plan.station_order]
    if not extra:
        return plan
    source_groups = {**plan.groups, **{station_code(len(plan.groups) + index): [point]
                                       for index, point in enumerate(extra)}}
    return PeriodicProblem({**plan.snapshot, "stations": [*plan.points, *extra],
                            "periodic": {"station_groups": source_groups}}, manual_resources=True)


def board_warnings(plan, rows, station_groups):
    positions = {row["id"]: index for index, row in enumerate(rows)}
    assigned = {row["id"]: row for row in rows}
    groups = {point: station for station, points in station_groups.items() for point in points}
    op_names = {key: row["code"] for key, row in plan.plan.rows.items()}
    warnings = []
    for row in rows:
        key = row["id"]
        for parent in sorted(plan.route_predecessors[key]):
            if positions[parent] > positions[key]:
                prior = assigned[parent]
                warnings.append(issue("BOARD_PRECEDENCE",
                    f'{op_names[parent]}（{prior["station"]}）须排在 {op_names[key]}（{row["station"]}）之前。', key))
    for op in plan.operations:
        row = assigned[op["id"]]
        point = row["station"]
        resources = [phase["resource"] for phase in row.get("phases") or [row]]
        choices = op["options"].get(point, ())
        original_kind = plan.kinds.get(plan.plan.rows[op["id"]]["resource"])
        selected_kind = plan.kinds[row["resource"]]
        if original_kind is not None and original_kind != selected_kind:
            expected = "机器" if original_kind == "MACHINE" else "人工"
            actual = "机器" if selected_kind == "MACHINE" else "人工"
            warnings.append(issue("BOARD_RESOURCE_TYPE",
                f'{row["code"]} 的资源类型不匹配。该工序需要{expected}，所选 {row["resource"]} 为{actual}。', row["id"]))
        elif len(resources) != len(choices) or any(resource not in allowed for resource, allowed in zip(resources, choices)):
            warnings.append(issue("BOARD_ELIGIBILITY",
                f'{row["code"]} 的 {point} / {row["resource"]} 分配不符合工位或资源要求。', row["id"]))
    chains = {}
    linked = {}
    people = defaultdict(set)
    for row in rows:
        station = groups[row["station"]]
        key = row["id"]
        chain = plan.station_chains.get(key)
        if chain is not None and station != chains.setdefault(chain, station):
            warnings.append(issue("BOARD_CHAIN", f'{row["code"]} 须与 {op_names[chain]} 安排在同一工作站。', key))
        group = plan.plan.constraints[key].group
        if group and station != linked.setdefault(group, station):
            warnings.append(issue("BOARD_GROUP", f'{row["code"]} 须与联动组 {group} 的其他工序安排在同一工作站。', key))
        people[station].update(phase["resource"] for phase in row.get("phases") or [row]
                               if plan.kinds[phase["resource"]] == "OPERATOR")
    for station, resources in people.items():
        if len(resources) > 2:
            warnings.append(issue("BOARD_STAFF", f'{station} 试排使用了 {len(resources)} 人，每个工作站最多 2 人。'))
    return warnings


def pending_trial(plan, rows, target, warnings, station_groups):
    station_for = {point: station for station, points in station_groups.items() for point in points}
    loads = calculate(plan.points, plan.kinds, rows, target)
    counts = defaultdict(int)
    for row in rows:
        counts[station_for[row["station"]]] += 1
    loads["stations"] = [dict(code=code, points=points, count=counts[code], ct=None, uph=None, bottleneck=False)
                         for code, points in station_groups.items()]
    for row in loads["operators"] + loads["machines"]:
        row.update(utilization=None, bottleneck=False)
    loads.update(ct=None, uph=None, line_balance=None, station_balance=None, target_met=None, target_delta=None,
                 station_count=len(station_groups), bottleneck_stations=[], bottleneck_operators=[],
                 bottleneck_machines=[], shared_resources=[], shared_constraint=False, periodic_validated=False,
                 model_note="人工试排，仅汇总当前工作量。通过周期校验后显示节拍。")
    by_id = {row["id"]: (row["station"], row["resource"]) for row in rows}
    return dict(id=1, label="人工调整", strategies=[], assignments=rows, result=loads,
                diffs=plan.plan.changes([by_id[key] for key in plan.plan.ids]),
                station_groups=station_groups, station_codes=list(station_groups), periodic_validated=False,
                validation_status="PENDING", warnings=warnings)


def evaluate_periodic_board(plan, body):
    from .periodic_solver import solve_periodic

    if body.station_order is not None and body.station_order != plan.points:
        return None, [issue("PHYSICAL_ORDER", "设备安装点及物理顺序固定，请按原点位进行调整。")]
    original = plan.plan.rows
    if not original:
        return None, [issue("NO_OPERATIONS", "请先保存工艺配置中的工序。")]
    ids = [row.id for row in body.assignments]
    if len(ids) != len(original) or set(ids) != original.keys():
        return None, [issue("INTEGRITY", "工序实例有重复或缺失。")]
    rows = []
    for assignment in body.assignments:
        key, point, resource = assignment.id, assignment.station, assignment.resource
        old = original[key]
        if (point not in plan.plan.station_order and point not in body.added_stations) or resource not in plan.kinds:
            return None, [issue("ASSIGNMENT", f'{old["code"]} 的作业点或资源不存在。', key)]
        kind = plan.kinds.get(old["resource"])
        if (kind == "MACHINE" and point != old["station"]) or (
                (old.get("phases") or plan.plan.immovable(key))
                and (point, resource) != (old["station"], old["resource"])):
            return None, [issue("BOARD_FIXED", f'{old["code"]} 须保留原作业点和绑定资源。', key)]
        rows.append({**old, "station": point, "resource": resource})
    station_groups = board_station_groups(plan, rows, body.closed_stations, body.added_stations)
    if station_groups is None:
        return None, [issue("BOARD_STATION", "只能删除无工序和固定设备的空站，新增站须使用可恢复的作业点或新编号。")]
    plan = board_trial_problem(plan, station_groups)
    rows.sort(key=lambda row: plan.plan.station_order[row["station"]])
    for sequence, row in enumerate(rows, 1):
        row.update(sequence=sequence, predecessors=None)
    target = Decimal(plan.snapshot["target_ct"])
    warnings = board_warnings(plan, rows, station_groups)
    if board_machine_points(plan, rows) is None:
        warnings.append(issue("BOARD_MACHINE_POINT", "同一台设备只能分配到一个作业点，请核对设备安装位置。"))
    warnings.extend(item for item in plan.issues if item["severity"] == "ERROR")
    selected = board_operations(plan, rows)
    if not warnings and selected:
        search = dict(**plan.inputs(selected), current_groups=station_groups, fixed_groups=station_groups,
                      mode="VALIDATE", time_limit=2.0)
        limit = milliseconds(target)
        output = solve_periodic(**search, target=limit)
        upper = periodic_upper_bound(selected, plan.points, plan.kinds)
        if output["status"] == "INFEASIBLE" and upper > limit:
            output = solve_periodic(**search, target=upper)
        if output["solutions"]:
            entry = plan.candidate(output["solutions"][0], target, label="人工调整", board_order=ids)
            if not entry["result"]["target_met"]:
                entry.update(validation_status="PENDING", warnings=[issue("BOARD_TARGET",
                    f'试排整线 CT {entry["result"]["ct"]} 秒，超过目标 {target} 秒。')])
            return entry, entry["warnings"]
        if output["status"] == "TIME_LIMIT":
            warnings.append(issue("BOARD_TIME_LIMIT", "这次试排未能在时限内完成周期校验。"))
    if not warnings:
        warnings.append(issue("BOARD_SCHEDULE", "当前人员、设备和工序安排无法形成可行的周期排程。"))
    return pending_trial(plan, rows, target, warnings, station_groups), warnings
