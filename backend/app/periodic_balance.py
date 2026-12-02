from collections import defaultdict
from decimal import Decimal

from .balance import BalanceProblem, issue
from .balance_schema import SavedBalancePolicy
from .cycle import HOUR, WALKING_NOTE, WALK_SECONDS_PER_STEP, scheduled_station_balance, valid_seconds, walking_steps
from .process_route import bypass_nodes, route_key, unload_codes
from .station_numbering import numbered_groups

MODEL_NOTE = "已按实际作业点校验连续生产周期、工序先后和资源占用。" + WALKING_NOTE


def route_components(keys, neighbors):
    visited = set()
    for key in keys:
        if key in visited:
            continue
        component, pending = {key}, [key]
        while pending:
            member = pending.pop()
            connected = neighbors[member] - component
            component.update(connected)
            pending.extend(connected)
        visited.update(component)
        yield key, component


def milliseconds(value):
    return int(Decimal(value) * 1000)


def seconds(value):
    return Decimal(value) / 1000


def periodic_upper_bound(operations, points, kinds):
    work = sum(sum(op["durations"]) for op in operations)
    human_phases = sum(kinds[code] == "OPERATOR" for op in operations for code in op["resources"])
    return work + milliseconds(WALK_SECONDS_PER_STEP) * (len(points) - 1) * human_phases


def periodic_configuration(snapshot):
    points = snapshot["stations"]
    saved = snapshot.get("periodic") or {}
    groups = saved.get("station_groups", {})
    if list(point for group in groups.values() for point in group) != points:
        groups = {point: [point] for point in points}
    return dict(station_groups=numbered_groups(groups))


def uses_legacy_parallel_capacity(snapshot):
    saved = snapshot.get("periodic") or {}
    return any(isinstance(count, int) and count > 1 for count in saved.get("machine_capacities", {}).values())


class PeriodicProblem:
    """Translate the saved project and confirmed constraints into a periodic scheduling problem."""

    def __init__(self, snapshot, *, manual_resources=False):
        self.snapshot = snapshot
        self.manual_resources = manual_resources
        policy = SavedBalancePolicy.model_validate(snapshot.get("balance", {}))
        self.plan = BalanceProblem(snapshot, policy, generated_predecessors=policy.generated_predecessors,
                                   project_predecessors=policy.project_predecessors)
        self.points = self.plan.stations
        self.kinds = self.plan.kinds
        self.config = periodic_configuration(snapshot)
        self.groups = self.config["station_groups"]
        self.issues = list(self.plan.structural)
        self.issues.extend(item for item in self.plan.issues if item["code"] in {"RESOURCE_TYPE", "INVALID_TIME"})
        self.issues.extend(item for item in self.plan.issues if item["code"].startswith("TEMPLATE_"))
        if not snapshot.get("process_route") and snapshot.get("standard_route_edges"):
            self.issues.append(issue("STANDARD_ROUTE", "当前沿用系统内置工序优先级。发布自定义工艺路线后，优化自动采用新路线。", severity="WARNING"))
        if not self.plan.ids:
            self.issues.append(issue("NO_OPERATIONS", "请先保存工序与资源配置。"))
        self.hlt_handling = self.hlt_handling_at_device()
        self.station_chains = {}
        self.route_predecessors = self.continuous_route_predecessors()
        self.operations = [self.operation(row) for row in self.plan.rows.values()]

    def continuous_route_predecessors(self):
        predecessors = {key: set(parents) for key, parents in self.plan.predecessors.items()}
        route = self.snapshot.get("process_route")
        free_rules = route["definition"]["free"] if route else {}
        free = {key for key, row in self.plan.rows.items()
                if route_key(row) in free_rules or not route and row["category"] == "PAD"}
        edges = bypass_nodes(((parent, child) for child, parents in predecessors.items() for parent in parents), free)
        if not edges:
            return predecessors

        parents, children = defaultdict(set), defaultdict(set)
        neighbors, station_neighbors = defaultdict(set), defaultdict(set)
        station_of = {point: station for station, points in self.groups.items() for point in points}
        source_segments = {key: (row["category"], station_of.get(row["station"])) for key, row in self.plan.rows.items()}
        for parent, child in edges:
            parents[child].add(parent)
            children[parent].add(child)
            neighbors[parent].add(child)
            neighbors[child].add(parent)
            if source_segments[parent] == source_segments[child]:
                station_neighbors[parent].add(child)
                station_neighbors[child].add(parent)

        # Keep a process segment already performed together in one logical station.
        fixed_work = [key for key in self.plan.ids if key not in free]
        for leader, component in route_components(fixed_work, station_neighbors):
            if len(component) > 1:
                self.station_chains.update(dict.fromkeys(component, leader))
        previous_ends = set()
        for _, component in route_components(fixed_work, neighbors):
            # Keep explicit peers within a component and connect independent chains in the saved order.
            for first in component:
                if not parents[first]:
                    predecessors[first].update(previous_ends)
            previous_ends = {last for last in component if not children[last]}
        return predecessors

    def operators_at(self, key, point):
        allowed = set(self.snapshot.get("station_layout", {}).get(point, {}).get("operators", ()))
        for code, kind in self.kinds.items():
            if kind != "OPERATOR" or allowed and code not in allowed:
                continue
            binding = self.plan.policy.resources.get(code)
            if self.plan.operator_qualified(key, binding):
                yield code

    def machine_at(self, code, point):
        return self.kinds.get(code) == "MACHINE" and self.plan.homes.get(code) == point

    def hlt_handling_at_device(self):
        rows = self.plan.rows
        tests = {key for key, row in rows.items() if row["category"] == "HLT" and any(
            self.machine_at(phase["resource"], row["station"]) for phase in row.get("phases") or [row])}
        handling = set()
        for child, parents in self.plan.predecessors.items():
            for parent in parents:
                if rows[parent]["station"] != rows[child]["station"]:
                    continue
                if child in tests and rows[parent]["category"] == "HLT" and rows[parent]["code"] == "HLT-LD":
                    handling.add(parent)
                if parent in tests and rows[child]["category"] == "HLT" and rows[child]["code"] in unload_codes("HLT"):
                    handling.add(child)
        return handling

    def operation(self, row):
        key, point, resource = row["id"], row["station"], row["resource"]
        rule = self.plan.constraints[key]
        phases = row.get("phases") or [{"resource": resource, "seconds": row["seconds"]}]
        resources = [phase["resource"] for phase in phases]
        durations = [Decimal(str(phase["seconds"])) for phase in phases]
        kinds = [self.kinds.get(code) for code in resources]
        options = {}
        if None in kinds or not all(valid_seconds(value) for value in durations) or sum(durations) != row["seconds"]:
            self.issues.append(issue("PHASE_DATA", f'{row["code"]} 的资源或阶段工时需要确认。', key))
        else:
            locked = rule.locked or key in self.plan.preview_locked
            points = [point] if locked or row.get("phases") else (
                rule.stations if rule.mode in {"FIXED", "SELECTED"} else self.points)
            if key in self.hlt_handling or self.manual_resources and kinds == ["MACHINE"]:
                points = [point] if point in points else []
            for candidate in points:
                if candidate not in self.plan.station_order:
                    continue
                machines = [code for code, kind in self.kinds.items() if kind == "MACHINE" and
                            (self.machine_at(code, candidate) or self.manual_resources and code not in self.plan.homes) and
                            (not rule.capabilities or set(rule.capabilities).issubset(
                                self.plan.policy.resources[code].capabilities if code in self.plan.policy.resources else ()))]
                if rule.capabilities and not machines:
                    continue
                eligible = []
                for code, kind in zip(resources, kinds):
                    if kind == "MACHINE":
                        alternatives = self.manual_resources and not locked and not row.get("phases")
                        eligible.append(machines if alternatives else [item for item in machines if item == code])
                    else:
                        people = list(self.operators_at(key, candidate))
                        eligible.append([person for person in people if person == code] if locked else people)
                if eligible and all(eligible):
                    options[candidate] = eligible
        if not options:
            self.issues.append(issue("NO_ELIGIBLE_RESOURCE", f'{row["code"]} 缺少符合工艺要求的工位或执行资源。', key))
        return dict(id=key, point=point, resources=resources, durations=[milliseconds(v) for v in durations],
                    options=options, predecessors=sorted(self.route_predecessors[key]), group=rule.group,
                    station_chain=self.station_chains.get(key))

    def inputs(self, operations=None):
        return dict(points=self.points, operations=self.operations if operations is None else operations, kinds=self.kinds)

    def has_errors(self):
        return any(item["severity"] == "ERROR" for item in self.issues)

    def selected(self, assignments):
        selected = {row["id"]: (row["station"], row["resource"]) for row in assignments}
        if len(selected) != len(assignments) or set(selected) != self.plan.rows.keys():
            return None
        result = []
        for operation in self.operations:
            key = operation["id"]
            point, resource = selected[key]
            original = self.plan.rows[key]
            if original.get("phases"):
                if (point, resource) != (original["station"], original["resource"]):
                    return None
                chosen = operation["resources"]
            else:
                chosen = [resource]
            available = operation["options"].get(point)
            if available is None or any(code not in choices for code, choices in zip(chosen, available)):
                return None
            result.append({**operation, "options": {point: [[code] for code in chosen]}})
        return result

    def rows_for(self, solution, board_order=None):
        assigned = solution["assignments"]
        physical = {key: item["point"] for key, item in assigned.items()}
        if board_order is None:
            rank = {key: i for i, key in enumerate(self.plan.order)}
            ordered = sorted(assigned, key=lambda key: (
                self.plan.station_order[physical[key]], assigned[key]["phases"][0]["start"], rank[key]))
        else:
            ordered = sorted(board_order, key=lambda key: self.plan.station_order[physical[key]])
        sequence = {key: i for i, key in enumerate(ordered, 1)}
        rows = []
        for key in ordered:
            old = self.plan.rows[key]
            phases = assigned[key]["phases"]
            resource = next((phase["resource"] for phase in phases
                             if self.kinds[phase["resource"]] == self.kinds[old["resource"]]), phases[0]["resource"])
            parents = [sequence[parent] for parent in self.plan.predecessors[key] if physical[key] == physical[parent]]
            changed = dict(station=physical[key], resource=resource, sequence=sequence[key], predecessors=sorted(parents))
            if old.get("phases"):
                changed["phases"] = [{"resource": phase["resource"], "seconds": seconds(phase["duration"])} for phase in phases]
            rows.append({**old, **changed})
        return rows

    def candidate(self, solution, target, index=1, label=None, *, board_order=None):
        rows = self.rows_for(solution, board_order)
        by_id = {row["id"]: row for row in rows}
        schedule = [
            dict(operation_id=key, code=by_id[key]["code"], point=item["point"], station=item["station"],
                 resource=phase["resource"], start=seconds(phase["start"]), seconds=seconds(phase["duration"]))
            for key, item in solution["assignments"].items() for phase in item["phases"]
        ]
        schedule.sort(key=lambda phase: (phase["start"], self.plan.station_order[phase["point"]], phase["operation_id"]))
        result = self.metrics(solution, schedule, target)
        pairs = [(by_id[key]["station"], by_id[key]["resource"]) for key in self.plan.ids]
        return dict(id=index, label=label or f'{len(solution["groups"])} 站 · {result["operator_count"]} 人',
                    strategies=[], assignments=rows, result=result, diffs=self.plan.changes(pairs),
                    station_codes=list(solution["groups"]), station_groups=solution["groups"], schedule=schedule,
                    proof="OPTIMAL" if solution["optimal"] else "FEASIBLE", periodic_validated=True,
                    validation_status="PASSED", warnings=[], periodic_solution=solution,
                    **({"manual_order": True} if board_order is not None else {}))

    def metrics(self, solution, schedule, target):
        ct = seconds(solution["ct"])
        phases_by_station, phases_by_resource = defaultdict(list), defaultdict(list)
        for phase in schedule:
            phases_by_station[phase["station"]].append(phase)
            phases_by_resource[phase["resource"]].append(phase)
        stations = []
        for station, points in solution["groups"].items():
            phases = phases_by_station[station]
            span = max(phase["start"] + phase["seconds"] for phase in phases) - min(phase["start"] for phase in phases) if phases else None
            stations.append(dict(code=station, points=points, ct=span, uph=HOUR / span if span else None,
                                 count=len({phase["operation_id"] for phase in phases}), bottleneck=False))
        worst = max((station["ct"] for station in stations if station["ct"]), default=None)
        for station in stations:
            station["bottleneck"] = worst is not None and station["ct"] == worst
        loads = defaultdict(list)
        shared = []
        for code, phases in phases_by_resource.items():
            kind = self.kinds[code]
            work = sum(phase["seconds"] for phase in phases)
            walking = (WALK_SECONDS_PER_STEP * walking_steps([self.plan.station_order[phase["point"]] for phase in phases])
                       if kind == "OPERATOR" else 0)
            workload = work + walking
            usage = workload / ct
            if usage == 1 and len({phase["point"] for phase in phases}) > 1:
                shared.append(code)
            loads[kind].append(dict(code=code, workload=workload, utilization=usage,
                                               **({"work_seconds": work, "walking_seconds": walking} if kind == "OPERATOR" else {}),
                                               count=len({phase["operation_id"] for phase in phases}), bottleneck=usage == 1))
        operators, machines = loads["OPERATOR"], loads["MACHINE"]
        return dict(
            ct=ct, uph=HOUR / ct, stations=stations, operators=operators, machines=machines,
            operator_count=len(operators), station_count=len(stations), target_ct=target, target_uph=HOUR / target,
            walking_seconds=sum(row["walking_seconds"] for row in operators),
            target_met=ct <= target, target_delta=ct - target, shared_resources=shared, shared_constraint=bool(shared),
            line_balance=sum(row["workload"] for row in operators) / (len(operators) * ct) if operators else None,
            station_balance=scheduled_station_balance(schedule, len(stations), ct),
            bottleneck_stations=[row["code"] for row in stations if row["bottleneck"]],
            bottleneck_operators=[row["code"] for row in operators if row["bottleneck"]],
            bottleneck_machines=[row["code"] for row in machines if row["bottleneck"]],
            periodic_validated=True, model_version=self.plan.baseline["model_version"], model_note=MODEL_NOTE,
            errors={}, message=None,
        )


def refresh_periodic_result(snapshot, fallback):
    """Recalculate the current assignment when a saved route or resource setting changes."""
    from .periodic_solver import solve_periodic

    problem = PeriodicProblem(snapshot)
    selected = problem.selected(snapshot["assignments"])
    if selected and not problem.has_errors():
        target = Decimal(snapshot["target_ct"])
        bound = max(milliseconds(target), periodic_upper_bound(selected, problem.points, problem.kinds))
        output = solve_periodic(**problem.inputs(selected), current_groups=problem.groups, fixed_groups=problem.groups,
                                target=bound, mode="VALIDATE", time_limit=1.5)
        if output["solutions"]:
            candidate = problem.candidate(output["solutions"][0], target)
            return {**candidate["result"], "schedule": candidate["schedule"]}
    return {**fallback, "periodic_validated": False,
            "model_note": f'{fallback.get("model_note", "")} 当前配置尚未通过连续生产排程校验。'}
