"""Resource-constrained periodic assembly scheduling, with exact millisecond times.

A physical point remains fixed when adjacent points are combined into a logical
station. Each station handles one product in a cycle. A downstream station handles
the preceding product, so resource conflicts are checked on repeating offsets.
"""

from collections import defaultdict
from itertools import combinations
from math import gcd
from threading import Event, Thread
from time import monotonic

from ortools.sat.python import cp_model

from .balance_schema import STAFF_TARGET_MODES, STATION_TARGET_MODES
from .cycle import WALK_SECONDS_PER_STEP, cyclic_pairs
from .station_numbering import station_code


MODES = {"MIN_STATIONS", "MIN_STAFF", "STATIONS_FIRST", "STAFF_FIRST", "PARETO", "BOTTLENECK", "VALIDATE"}
FULL_LABOR_BALANCE = 10_000
WALK_MS_PER_STEP = WALK_SECONDS_PER_STEP * 1000


def current_staff_count(operations, kinds):
    return len({code for row in operations for code in row["resources"] if kinds.get(code) == "OPERATOR"})


def _group_positions(groups, points):
    flattened = [point for members in groups.values() for point in members]
    if flattened != points or any(not members for members in groups.values()):
        raise ValueError("工作站必须按原点位顺序连续分组，每个点位恰好出现一次")
    return {point: index for index, members in enumerate(groups.values()) for point in members}


def _rpw_order(operations):
    """Topological order, prioritizing duration plus unique descendant work."""
    rows = {row["id"]: row for row in operations}
    children = defaultdict(set)
    parents = {key: set(row["predecessors"]) for key, row in rows.items()}
    for key, required in parents.items():
        for parent in required:
            if parent not in rows:
                raise ValueError("工序前置关系包含未知工序")
            children[parent].add(key)
    remaining = set(rows)
    topological = []
    while remaining:
        ready = sorted(key for key in remaining if not parents[key] & remaining)
        if not ready:
            raise ValueError("工序优先级存在循环")
        topological.extend(ready)
        remaining.difference_update(ready)
    descendants = defaultdict(set)
    for key in reversed(topological):
        for child in children[key]:
            descendants[key].add(child)
            descendants[key].update(descendants[child])
    weights = {key: sum(sum(rows[other]["durations"]) for other in descendants[key] | {key}) for key in rows}
    remaining = set(rows)
    result = []
    while remaining:
        ready = [key for key in remaining if not parents[key] & remaining]
        selected = min(ready, key=lambda key: (-weights[key], key))
        result.append(selected)
        remaining.remove(selected)
    return result


def verify_periodic(solution, *, points, operations, kinds, target, fixed_points=False,
                    target_stations=None, target_staff=None, max_labor_balance_bps=FULL_LABOR_BALANCE):
    """Independently verify eligibility, flow and resource capacity over repeated cycles."""
    errors = []
    try:
        cycle = solution["ct"]
        if type(cycle) is not int or not 0 < cycle <= target:
            return ["方案 CT 必须为正整数毫秒且不超过目标 CT"]
        ranks = _group_positions(solution["groups"], points)
        point_positions = {point: index for index, point in enumerate(points)}
        groups = {point: key for key, members in solution["groups"].items() for point in members}
        supplied = {int(key): value for key, value in solution["assignments"].items()}
        rows = {row["id"]: row for row in operations}
        if (len(rows) != len(operations) or len(supplied) != len(solution["assignments"])
                or set(supplied) != set(rows)):
            return ["方案的工序实例缺失或重复"]
        if target_stations is not None and (len(solution["groups"]) != target_stations or
                {entry["station"] for entry in supplied.values()} != solution["groups"].keys()):
            return ["候选的实际工作站数量与本次目标不一致"]
        _rpw_order(operations)
        resource_work = defaultdict(list)
        station_people = defaultdict(set)
        linked, chains = defaultdict(set), defaultdict(set)
        for key, row in rows.items():
            entry = supplied[key]
            point = entry["point"]
            phases = entry["phases"]
            options = row["options"].get(point)
            if fixed_points and point != row["point"]:
                errors.append(f"工序 {key} 移离了当前作业点 {row['point']}")
                continue
            if point not in groups or entry["station"] != groups[point] or not options:
                errors.append(f"工序 {key} 的点位或工作站分配无效")
                continue
            if len(phases) != len(row["durations"]) or len(options) != len(phases):
                errors.append(f"工序 {key} 的阶段缺失或重复")
                continue
            previous_end = 0
            for index, phase in enumerate(phases):
                resource, start, duration = phase["resource"], phase["start"], phase["duration"]
                if (resource not in options[index] or resource not in kinds
                        or kinds[resource] != kinds[row["resources"][index]]
                        or type(start) is not int or type(duration) is not int
                        or duration != row["durations"][index] or duration <= 0
                        or start < previous_end or start + duration > cycle):
                    errors.append(f"工序 {key} 的阶段时间或资源不合法")
                    continue
                previous_end = start + duration
                resource_work[resource].append((start, previous_end, point_positions[point]))
                if kinds[resource] == "OPERATOR":
                    station_people[groups[point]].add(resource)
            if row.get("group"):
                linked[row["group"]].add(groups[point])
            if row.get("station_chain") is not None:
                chains[row["station_chain"]].add(groups[point])
        if errors:
            return errors
        operators = [intervals for code, intervals in resource_work.items() if kinds[code] == "OPERATOR"]
        if target_staff is not None and len(operators) != target_staff:
            return ["候选的实际操作人数与本次目标不一致"]
        manual_work = sum(end - start for intervals in operators for start, end, _ in intervals)
        for intervals in operators:
            ordered = sorted(intervals)
            manual_work += sum(abs(right[2] - left[2]) * WALK_MS_PER_STEP for left, right in cyclic_pairs(ordered))
        if manual_work * FULL_LABOR_BALANCE > len(operators) * cycle * max_labor_balance_bps:
            return ["候选超过人工线平衡率上限"]
        for station, people in station_people.items():
            if len(people) > 2:
                errors.append(f"工作站 {station} 同时配置超过两名不同操作员")
        if any(len(stations) > 1 for stations in linked.values()):
            errors.append("联动组工序必须位于同一工作站")
        if any(len(stations) > 1 for stations in chains.values()):
            errors.append("同一完整工艺段必须位于同一工作站")
        for key, row in rows.items():
            child = supplied[key]
            if (previous := row.get("start_after")) is not None and (
                supplied[previous]["point"] != child["point"]
                or supplied[previous]["phases"][0]["start"] > child["phases"][0]["start"]
            ):
                errors.append(f"工序 {key} 未按人工试排顺序开始")
            for predecessor in row["predecessors"]:
                parent = supplied[predecessor]
                if ranks[parent["point"]] > ranks[child["point"]] or (
                    ranks[parent["point"]] == ranks[child["point"]]
                    and parent["phases"][-1]["start"] + parent["phases"][-1]["duration"] > child["phases"][0]["start"]
                ):
                    errors.append(f"工序 {key} 违反前置工序 {predecessor}")
        for left, right in combinations(supplied.values(), 2):
            if ranks[left["point"]] != ranks[right["point"]] or left["point"] == right["point"]:
                continue
            before, after = sorted((left, right), key=lambda entry: points.index(entry["point"]))
            if before["phases"][-1]["start"] + before["phases"][-1]["duration"] > after["phases"][0]["start"]:
                errors.append("合并工作站内同一产品的不同点位作业发生重叠")
        for resource, intervals in resource_work.items():
            ordered = sorted(intervals)
            step_time = WALK_MS_PER_STEP if kinds[resource] == "OPERATOR" else 0
            for index, (left, right) in enumerate(cyclic_pairs(ordered), 1):
                available = right[0] + (cycle if index == len(ordered) else 0) - left[1]
                if available < abs(right[2] - left[2]) * step_time:
                    errors.append(f"资源 {resource} 在连续生产中存在作业或走动时间冲突")
                    break
    except (KeyError, ValueError, TypeError, IndexError):
        errors.append("方案结构或工艺数据无效")
    return errors


class PeriodicModel:
    def __init__(self, points, groups, operations, kinds, target, mode, fixed_groups, focus,
                 target_stations, target_staff, max_labor_balance_bps):
        self.model = cp_model.CpModel()
        self.points = points
        self.rows = {row["id"]: row for row in operations}
        self.operations = operations
        self.kinds = kinds
        self.target = target
        self.current_groups = groups
        self.mode = mode
        self.target_staff = target_staff
        self.max_labor_balance_bps = max_labor_balance_bps
        self.order = _rpw_order(operations)
        self.position = {point: index for index, point in enumerate(points)}
        original_group = _group_positions(groups, points)
        if fixed_groups is not None:
            fixed_rank = _group_positions(fixed_groups, points)
        else:
            fixed_rank = None
        self.cycle = self.model.new_int_var(1, target, "cycle")
        cuts = [self.model.new_bool_var(f"cut_{index}") for index in range(1, len(points))]
        self.merge_position = sum(index * (1 - cut) for index, cut in enumerate(cuts, 1)
                                  if original_group[points[index - 1]] != original_group[points[index]])
        self.ranks = []
        for index, point in enumerate(points):
            rank = self.model.new_int_var(0, len(points) - 1, f"station_{point}")
            self.model.add(rank == sum(cuts[:index]))
            self.ranks.append(rank)
            if index:
                current_cut = original_group[point] != original_group[points[index - 1]]
                if not current_cut:
                    self.model.add(cuts[index - 1] == 0)
                if fixed_rank is not None:
                    self.model.add(cuts[index - 1] == (fixed_rank[point] != fixed_rank[points[index - 1]]))
                elif mode in {"MIN_STAFF", "BOTTLENECK", "VALIDATE"}:
                    self.model.add(cuts[index - 1] == current_cut)
                self.model.add_hint(cuts[index - 1], int(current_cut))
        self.station_count = self.model.new_int_var(1, len(points), "station_count")
        self.model.add(self.station_count == 1 + sum(cuts))
        if target_stations is not None:
            self.model.add(self.station_count == target_stations)
        self.point_vars = {}
        self.group_vars = {}
        self.starts = {}
        self.ends = {}
        self.choices = {}
        self.human_tasks = defaultdict(list)
        self.operator_arcs = {}
        self.machine_intervals = defaultdict(list)
        self.point_choices = {}
        self.point_distances = {}
        self.cuts = cuts
        focus_area = set(focus or [])
        if mode == "BOTTLENECK" and not focus_area:
            loads = defaultdict(int)
            for row in operations:
                loads[row["point"]] += sum(row["durations"])
            focus_area.add(max(loads, key=loads.get))
        neighborhood = {rank for point in focus_area
                        for rank in range(original_group[point] - 1, original_group[point] + 2)}
        for key in self.order:
            row = self.rows[key]
            choices = row["options"]
            if mode == "MIN_STAFF":
                point = row["point"]
                choices = {point: choices[point]} if point in choices else {}
            elif mode == "BOTTLENECK":
                source_rank = original_group[row["point"]]
                if source_rank in neighborhood:
                    choices = {point: resources for point, resources in choices.items()
                               if original_group[point] in neighborhood and abs(original_group[point] - source_rank) <= 1}
                else:
                    original_choices = choices.get(row["point"], [[] for _ in row["resources"]])
                    choices = {row["point"]: [[resource] if resource in original_choices[index] else []
                                               for index, resource in enumerate(row["resources"])]}
            point_choices = {}
            for point, resources in choices.items():
                selected = self.model.new_bool_var(f"point_{key}_{point}")
                point_choices[point] = selected
            self.model.add_exactly_one(point_choices.values())
            self.point_choices[key] = point_choices
            point_var = self.model.new_int_var(0, len(points) - 1, f"point_index_{key}")
            self.model.add(point_var == sum(self.position[point] * selected for point, selected in point_choices.items()))
            self.point_vars[key] = point_var
            group_var = self.model.new_int_var(0, len(points) - 1, f"group_{key}")
            self.model.add_element(point_var, self.ranks, group_var)
            self.group_vars[key] = group_var
            for phase, duration in enumerate(row["durations"]):
                start = self.model.new_int_var(0, target, f"start_{key}_{phase}")
                end = self.model.new_int_var(0, target, f"end_{key}_{phase}")
                self.model.add(end == start + duration)
                self.model.add(end <= self.cycle)
                self.starts[key, phase] = start
                self.ends[key, phase] = end
                if phase:
                    self.model.add(start >= self.ends[key, phase - 1])
                by_resource = defaultdict(list)
                for point, resource_options in choices.items():
                    eligible = []
                    for resource in resource_options[phase]:
                        selected = self.model.new_bool_var(f"assign_{key}_{phase}_{point}_{resource}")
                        eligible.append(selected)
                        self.choices[key, phase, point, resource] = selected
                        by_resource[resource].append(selected)
                    self.model.add(sum(eligible) == point_choices[point])
                for resource, indicators in by_resource.items():
                    present = self.model.new_bool_var(f"uses_{key}_{phase}_{resource}")
                    self.model.add(present == sum(indicators))
                    interval = self.model.new_optional_interval_var(start, duration, end, present,
                                                                   f"task_{key}_{phase}_{resource}")
                    if kinds[resource] == "OPERATOR":
                        self.human_tasks[resource].append((key, phase, present, duration, interval))
                    else:
                        self.machine_intervals[resource].append(interval)
        if target_stations is not None:
            for station in range(target_stations):
                self.model.add_bool_or(self._equal(group, station, f"uses_station_{key}_{station}")
                                       for key, group in self.group_vars.items())
        self._precedence()
        self._resources()
        self._hints()

    def _equal(self, left, right, name):
        same = self.model.new_bool_var(name)
        self.model.add(left == right).only_enforce_if(same)
        self.model.add(left != right).only_enforce_if(same.Not())
        return same

    def _precedence(self):
        linked = defaultdict(list)
        for key, row in self.rows.items():
            if (previous := row.get("start_after")) is not None:
                self.model.add(self.starts[previous, 0] <= self.starts[key, 0])
            if row.get("group"):
                linked["group", row["group"]].append(key)
            if row.get("station_chain") is not None:
                linked["station_chain", row["station_chain"]].append(key)
            for predecessor in row["predecessors"]:
                self.model.add(self.group_vars[predecessor] <= self.group_vars[key])
                same = self._equal(self.group_vars[predecessor], self.group_vars[key], f"same_parent_{predecessor}_{key}")
                self.model.add(self.ends[predecessor, len(self.rows[predecessor]["durations"]) - 1]
                               <= self.starts[key, 0]).only_enforce_if(same)
        for keys in linked.values():
            for key in keys[1:]:
                self.model.add(self.group_vars[key] == self.group_vars[keys[0]])
        for left, right in combinations(self.order, 2):
            same = self._equal(self.group_vars[left], self.group_vars[right], f"same_group_{left}_{right}")
            left_first = self.model.new_bool_var(f"point_before_{left}_{right}")
            right_first = self.model.new_bool_var(f"point_before_{right}_{left}")
            self.model.add(self.point_vars[left] < self.point_vars[right]).only_enforce_if(left_first)
            self.model.add(self.point_vars[left] >= self.point_vars[right]).only_enforce_if(left_first.Not())
            self.model.add(self.point_vars[right] < self.point_vars[left]).only_enforce_if(right_first)
            self.model.add(self.point_vars[right] >= self.point_vars[left]).only_enforce_if(right_first.Not())
            self.model.add(self.ends[left, len(self.rows[left]["durations"]) - 1] <= self.starts[right, 0]).only_enforce_if([same, left_first])
            self.model.add(self.ends[right, len(self.rows[right]["durations"]) - 1] <= self.starts[left, 0]).only_enforce_if([same, right_first])

    def _resources(self):
        active = {}
        per_group = defaultdict(list)
        walking = []
        for resource, tasks in self.human_tasks.items():
            used = self.model.new_bool_var(f"active_{resource}")
            self.model.add_max_equality(used, [present for _, _, present, _, _ in tasks])
            active[resource] = used
            steps = self._operator_route(resource, tasks, used)
            walking.append(steps)
            self.model.add(sum(duration * present for _, _, present, duration, _ in tasks) + WALK_MS_PER_STEP * steps <= self.cycle)
            self.model.add_no_overlap([interval for _, _, _, _, interval in tasks])
            for index, (key, _, present, _, _) in enumerate(tasks, 1):
                for group in range(len(self.points)):
                    at_group = self._equal(self.group_vars[key], group, f"at_{resource}_{index}_{group}")
                    occupies = self.model.new_bool_var(f"occupies_{resource}_{index}_{group}")
                    self.model.add_bool_and([at_group, present]).only_enforce_if(occupies)
                    self.model.add_bool_or([at_group.Not(), present.Not()]).only_enforce_if(occupies.Not())
                    per_group[resource, group].append(occupies)
        for group in range(len(self.points)):
            people = []
            for resource in self.human_tasks:
                uses_group = self.model.new_bool_var(f"station_person_{group}_{resource}")
                self.model.add_max_equality(uses_group, per_group[resource, group])
                people.append(uses_group)
            self.model.add(sum(people) <= 2)
        for intervals in self.machine_intervals.values():
            self.model.add_no_overlap(intervals)
        staff = current_staff_count(self.operations, self.kinds)
        self.staff_count = self.model.new_int_var(0, len(active), "staff_count")
        self.model.add(self.staff_count == sum(active.values()))
        self.model.add(self.staff_count <= staff)
        manual_work = sum(duration for row in self.operations for resource, duration
                          in zip(row["resources"], row["durations"]) if self.kinds[resource] == "OPERATOR")
        # work / (staff * cycle) <= cap, using integers for the exact percentage boundary.
        scaled_work = manual_work * FULL_LABOR_BALANCE
        work_per_person = self.target * self.max_labor_balance_bps
        minimum_staff = (scaled_work + work_per_person - 1) // work_per_person
        if minimum_staff > staff:
            self.model.add(False)
        else:
            self.model.add(self.staff_count >= minimum_staff)
        for count in range(max(1, minimum_staff), staff + 1):
            this_count = self._equal(self.staff_count, count, f"has_{count}_people")
            capacity_per_tick = count * self.max_labor_balance_bps
            minimum_cycle = (scaled_work + capacity_per_tick - 1) // capacity_per_tick
            self.model.add(self.cycle >= minimum_cycle).only_enforce_if(this_count)
            if self.max_labor_balance_bps < FULL_LABOR_BALANCE:
                scale = gcd(FULL_LABOR_BALANCE, capacity_per_tick)
                total_work = manual_work + WALK_MS_PER_STEP * sum(walking)
                self.model.add(total_work * (FULL_LABOR_BALANCE // scale) <=
                               self.cycle * (capacity_per_tick // scale)).only_enforce_if(this_count)
        if self.mode in {"MIN_STATIONS", "BOTTLENECK"}:
            self.model.add(self.staff_count == staff)
        if self.target_staff is not None:
            self.model.add(self.staff_count == self.target_staff)

    def _point_distance(self, left, right):
        if left == right:
            return 0
        pair = tuple(sorted((left, right)))
        if pair not in self.point_distances:
            if len(self.point_choices[left]) == len(self.point_choices[right]) == 1:
                first = self.position[next(iter(self.point_choices[left]))]
                second = self.position[next(iter(self.point_choices[right]))]
                self.point_distances[pair] = abs(first - second)
            else:
                distance = self.model.new_int_var(0, len(self.points) - 1, f"distance_{left}_{right}")
                self.model.add_abs_equality(distance, self.point_vars[left] - self.point_vars[right])
                self.point_distances[pair] = distance
        return self.point_distances[pair]

    def _operator_route(self, resource, tasks, used):
        possible_points = {point for key, _, _, _, _ in tasks for point in self.point_choices[key]}
        if len(tasks) < 2 or len(possible_points) < 2:
            return 0
        # Node zero divides one production cycle from the next.
        arcs = [(0, 0, used.Not())]
        max_steps = len(self.points) - 1
        first_point = self.model.new_int_var(0, max_steps, f"first_point_{resource}")
        last_point = self.model.new_int_var(0, max_steps, f"last_point_{resource}")
        first_start = self.model.new_int_var(0, self.target, f"first_start_{resource}")
        last_end = self.model.new_int_var(0, self.target, f"last_end_{resource}")
        close_steps = self.model.new_int_var(0, max_steps, f"return_steps_{resource}")
        self.model.add_abs_equality(close_steps, last_point - first_point)
        self.model.add(first_point == last_point).only_enforce_if(used.Not())
        self.model.add(first_start + self.cycle >= last_end + WALK_MS_PER_STEP * close_steps).only_enforce_if(used)
        legs = [close_steps]
        for index, (key, _, present, _, interval) in enumerate(tasks, 1):
            first = self.model.new_bool_var(f"route_first_{resource}_{index}")
            last = self.model.new_bool_var(f"route_last_{resource}_{index}")
            arcs.extend(((index, index, present.Not()), (0, index, first), (index, 0, last)))
            self.model.add(first_point == self.point_vars[key]).only_enforce_if(first)
            self.model.add(last_point == self.point_vars[key]).only_enforce_if(last)
            self.model.add(first_start == interval.start_expr()).only_enforce_if(first)
            self.model.add(last_end == interval.end_expr()).only_enforce_if(last)
            for next_index, (next_key, _, _, _, next_interval) in enumerate(tasks, 1):
                if next_index == index:
                    continue
                arc = self.model.new_bool_var(f"route_leg_{resource}_{index}_{next_index}")
                arcs.append((index, next_index, arc))
                distance = self._point_distance(key, next_key)
                self.model.add(next_interval.start_expr() >= interval.end_expr() + WALK_MS_PER_STEP * distance).only_enforce_if(arc)
                if isinstance(distance, int):
                    legs.append(distance * arc)
                else:
                    length = self.model.new_int_var(0, max_steps, f"route_steps_{resource}_{index}_{next_index}")
                    self.model.add(length == distance).only_enforce_if(arc)
                    self.model.add(length == 0).only_enforce_if(arc.Not())
                    legs.append(length)
        self.model.add_circuit(arcs)
        self.operator_arcs[resource] = arcs
        return sum(legs)

    def hint_solution(self, solution):
        self.model.clear_hints()
        self.model.add_hint(self.cycle, solution["ct"])
        groups = _group_positions(solution["groups"], self.points)
        for cut, left, right in zip(self.cuts, self.points, self.points[1:]):
            self.model.add_hint(cut, int(groups[left] != groups[right]))
        assignments = solution["assignments"]
        for key, row in assignments.items():
            self.model.add_hint(self.point_vars[key], self.position[row["point"]])
            for phase, stage in enumerate(row["phases"]):
                self.model.add_hint(self.starts[key, phase], stage["start"])
                self.model.add_hint(self.ends[key, phase], stage["start"] + stage["duration"])
        for (key, phase, point, resource), indicator in self.choices.items():
            stage = assignments[key]["phases"][phase]
            self.model.add_hint(indicator, int(assignments[key]["point"] == point and stage["resource"] == resource))
        for resource, arcs in self.operator_arcs.items():
            chosen = sorted((assignments[key]["phases"][phase]["start"], index)
                            for index, (key, phase, _, _, _) in enumerate(self.human_tasks[resource], 1)
                            if assignments[key]["phases"][phase]["resource"] == resource)
            path = [0, *(index for _, index in chosen)]
            used = set(path)
            expected = set(cyclic_pairs(path))
            for left, right, indicator in arcs:
                self.model.add_hint(indicator, int((left, right) in expected or left == right and left not in used))

    def _hints(self):
        resource_end = defaultdict(int)
        completion = {}
        for key in self.order:
            row = self.rows[key]
            selected = row["point"]
            if selected in self.point_choices[key]:
                self.model.add_hint(self.point_vars[key], self.position[selected])
            finish = max((completion[parent] for parent in row["predecessors"]), default=0)
            for index, (resource, duration) in enumerate(zip(row["resources"], row["durations"])):
                start = max(finish, resource_end[resource])
                finish = start + duration
                resource_end[resource] = finish
                if finish <= self.target:
                    self.model.add_hint(self.starts[key, index], start)
                indicator = self.choices.get((key, index, selected, resource))
                if indicator is not None:
                    self.model.add_hint(indicator, 1)
            completion[key] = finish

    def solution(self, solver, optimal):
        groups = {}
        point_group = {}
        for index, point in enumerate(self.points):
            station = station_code(solver.value(self.ranks[index]))
            groups.setdefault(station, []).append(point)
            point_group[point] = station
        assignments = {}
        for key, row in self.rows.items():
            point = self.points[solver.value(self.point_vars[key])]
            phases = []
            for phase, duration in enumerate(row["durations"]):
                resource = next(resource for (other, index, place, resource), indicator in self.choices.items()
                                if other == key and index == phase and place == point and solver.value(indicator))
                phases.append(dict(resource=resource, start=solver.value(self.starts[key, phase]), duration=duration))
            assignments[key] = dict(point=point, station=point_group[point], phases=phases)
        return dict(ct=solver.value(self.cycle), groups=groups, assignments=assignments, optimal=optimal)


def solve_periodic(*, points, current_groups, operations, kinds, target, mode,
                   time_limit=5, cancelled=lambda: False, focus=None, fixed_groups=None,
                   target_stations=None, target_staff=None, max_labor_balance_bps=FULL_LABOR_BALANCE):
    started = monotonic()
    diagnostics = []
    if mode not in MODES or type(target) is not int or target <= 0 or not points or not operations:
        return dict(status="INVALID", solutions=[], diagnostics=["优化方式、目标 CT 或工艺数据无效"])
    try:
        if type(max_labor_balance_bps) is not int or not 1 <= max_labor_balance_bps <= FULL_LABOR_BALANCE:
            raise ValueError("人工线平衡率上限须在 0.01% 至 100% 之间")
        if target_stations is not None and (mode not in STATION_TARGET_MODES or type(target_stations) is not int
                                            or not 1 <= target_stations <= len(current_groups)):
            raise ValueError("目标工作站数必须在 1 和当前工作站数之间")
        if target_staff is not None:
            staff = current_staff_count(operations, kinds)
            if mode not in STAFF_TARGET_MODES or type(target_staff) is not int or not min(1, staff) <= target_staff <= staff:
                raise ValueError("目标人员数量须在当前工艺可用范围内")
        if len(set(points)) != len(points) or len({row["id"] for row in operations}) != len(operations):
            raise ValueError("点位或工序编号重复")
        for row in operations:
            if (row["point"] not in points or not row["durations"]
                    or len(row["resources"]) != len(row["durations"])
                    or any(type(duration) is not int or duration <= 0 for duration in row["durations"])):
                raise ValueError("工序阶段及时间不完整")
            for point, alternatives in row["options"].items():
                if point not in points or len(alternatives) != len(row["durations"]):
                    raise ValueError("工序可执行点位或阶段资源不完整")
                for index, resources in enumerate(alternatives):
                    if not resources or len(set(resources)) != len(resources) or any(
                        resource not in kinds or kinds[resource] != kinds[row["resources"][index]] for resource in resources
                    ):
                        raise ValueError("工序阶段的人工或机器类型不匹配")
        problem = PeriodicModel(points, current_groups, operations, kinds, target, mode, fixed_groups, focus,
                                target_stations, target_staff, max_labor_balance_bps)
    except (KeyError, ValueError, TypeError, IndexError) as error:
        return dict(status="INVALID", solutions=[], diagnostics=[str(error)])
    if cancelled():
        return dict(status="CANCELLED", solutions=[], diagnostics=[])
    deadline = started + time_limit
    solutions = []
    all_optimal = True
    last_status = cp_model.UNKNOWN
    stage_statuses = []
    incumbent = None
    if mode not in {"VALIDATE", "BOTTLENECK"} and time_limit >= 1 and any(
        len(row["options"]) > 1 or any(len(eligible) > 1 for eligible in next(iter(row["options"].values()), ()))
        for row in operations
    ):
        pinned = [{**row, "options": {row["point"]: [[code] for code in row["resources"]]}} for row in operations]
        if all(row["point"] in row["options"] and all(code in options for code, options in
                   zip(row["resources"], row["options"][row["point"]])) for row in operations):
            seed = solve_periodic(points=points, current_groups=current_groups, operations=pinned, kinds=kinds,
                                  target=target, mode=mode, time_limit=min(0.8, time_limit / 5), cancelled=cancelled,
                                  fixed_groups=fixed_groups, target_stations=target_stations, target_staff=target_staff,
                                  max_labor_balance_bps=max_labor_balance_bps)
            if seed["solutions"]:
                incumbent = {**seed["solutions"][0], "optimal": False}
                problem.hint_solution(incumbent)

    def optimize(objectives):
        nonlocal all_optimal, last_status
        solution = None
        for objective in objectives:
            remaining = deadline - monotonic()
            if remaining <= 0 or cancelled():
                all_optimal = False
                break
            problem.model.minimize(objective)
            solver = cp_model.CpSolver()
            solver.parameters.max_time_in_seconds = remaining
            solver.parameters.num_search_workers = 1
            solver.parameters.random_seed = 37
            done = Event()

            def monitor():
                while not done.wait(.05):
                    if cancelled():
                        solver.stop_search()
                        return

            watcher = Thread(target=monitor, daemon=True)
            watcher.start()
            try:
                last_status = solver.solve(problem.model)
            finally:
                done.set()
                watcher.join(timeout=.1)
            stage_statuses.append(solver.status_name(last_status))
            if last_status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
                all_optimal = False
                break
            proved = last_status == cp_model.OPTIMAL
            all_optimal = all_optimal and proved
            solution = problem.solution(solver, proved and all_optimal and mode != "BOTTLENECK")
            if not proved:
                break
            problem.model.add(objective == solver.value(objective))
            problem.hint_solution(solution)
        if solution is not None:
            solution["optimal"] = all_optimal and len(stage_statuses) >= len(objectives) and mode != "BOTTLENECK"
        return solution

    if mode == "PARETO" and target_stations is None and target_staff is None:
        while len(solutions) < 5 and monotonic() < deadline and not cancelled():
            # Each iteration solves the same model but retains only the epsilon
            # bound between iterations. Lexicographic equalities are temporary.
            saved = problem.model.proto.__deepcopy__({})
            solution = optimize([problem.station_count, problem.staff_count, problem.cycle])
            problem.model.proto.copy_from(saved)
            if solution is None:
                break
            solutions.append(solution)
            staff = len({phase["resource"] for row in solution["assignments"].values() for phase in row["phases"]
                         if kinds[phase["resource"]] == "OPERATOR"})
            if staff == 0:
                break
            problem.model.add(problem.staff_count < staff)
    else:
        objectives = {
            "MIN_STATIONS": [problem.station_count, problem.cycle],
            "MIN_STAFF": [problem.staff_count, problem.cycle],
            "STATIONS_FIRST": [problem.station_count, problem.staff_count, problem.cycle],
            "STAFF_FIRST": [problem.staff_count, problem.station_count, problem.cycle],
            "PARETO": [problem.station_count, problem.staff_count, problem.cycle],
            "BOTTLENECK": [problem.cycle], "VALIDATE": [problem.cycle],
        }[mode]
        if target_stations is not None and mode == "MIN_STATIONS":
            moved = sum(1 - problem.point_choices[row["id"]].get(row["point"], 0) for row in operations)
            if target_stations == len(current_groups) - 1:
                # With one merge, prefer the first eligible adjacent pair after minimizing physical moves.
                moved = moved * len(points) + problem.merge_position
            objectives = [moved, problem.cycle]
        if target_stations is not None:
            objectives = [objective for objective in objectives if objective is not problem.station_count]
        if target_staff is not None:
            objectives = [objective for objective in objectives if objective is not problem.staff_count]
        solution = optimize(objectives)
        if solution is not None:
            solutions.append(solution)
    if not solutions and incumbent is not None:
        all_optimal = False
        solutions.append(incumbent)
    verified = []
    for solution in solutions:
        errors = verify_periodic(solution, points=points, operations=operations, kinds=kinds,
                                 target=target, fixed_points=mode == "MIN_STAFF",
                                 target_stations=target_stations, target_staff=target_staff,
                                 max_labor_balance_bps=max_labor_balance_bps)
        if errors:
            diagnostics.extend(errors)
        else:
            verified.append(solution)
    if cancelled():
        status = "CANCELLED"
    elif diagnostics:
        status = "INVALID"
    elif verified:
        status = "OPTIMAL" if all_optimal and mode != "BOTTLENECK" else "FEASIBLE"
    elif last_status == cp_model.INFEASIBLE:
        status = "INFEASIBLE"
        diagnostics.append("在当前工艺、资源和目标 CT 约束下无可行周期方案")
    elif last_status == cp_model.MODEL_INVALID:
        status = "INVALID"
        diagnostics.append("周期排程模型无效")
    else:
        status = "TIME_LIMIT"
        diagnostics.append("搜索达到时间上限，尚未找到可验证方案")
    return dict(status=status, solutions=verified if status != "CANCELLED" else [], diagnostics=diagnostics,
                elapsed_ms=round((monotonic() - started) * 1000), stages=stage_statuses,
                initial_method="topological_rpw", neighborhood="focus_and_adjacent" if mode == "BOTTLENECK" else "full_model")
