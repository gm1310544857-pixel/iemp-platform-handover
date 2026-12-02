from collections import defaultdict
from decimal import Decimal, InvalidOperation
from heapq import heapify, heappop, heappush
from itertools import islice, product
from random import Random
from time import monotonic

from .balance_schema import OperationConstraint
from .cycle import calculate, valid_seconds
from .process_route import route_parents, standard_route_edges

KINDS = {"OPERATOR": "人工", "MACHINE": "机器"}
SEARCH_SECONDS = 4
SEARCH_EVALUATIONS = 6000
UNIT_ALTERNATIVES_PER_STATION = 24
INPUT_ERRORS = {"RESOURCE_TYPE", "INVALID_TIME", "NO_RESOURCE"}


def issue(code, message, operation_id=None, severity="ERROR"):
    return dict(code=code, message=message, operation_id=operation_id, severity=severity)


def decimal_seconds(value):
    try:
        return Decimal(str(value))
    except InvalidOperation:
        return None


def local_predecessors(rows):
    ids = {row["sequence"]: row["id"] for row in rows}
    return {row["id"]: [ids[index] for index in row.get("predecessors") or [] if index in ids]
            for row in rows}


def project_dependencies(rows, generated, cross_station):
    return {key: (set(parents) - set(generated.get(key, ()))) | set(cross_station.get(key, ()))
            for key, parents in local_predecessors(rows).items()}


def default_constraint(predecessors):
    return OperationConstraint(mode="ALL", predecessors=sorted(predecessors))


def is_legacy_default(rule, station, predecessors):
    return rule == OperationConstraint(stations=[station], predecessors=sorted(predecessors))


class BalanceProblem:
    def __init__(self, config, policy, *, generated_predecessors=None, project_predecessors=None, relocations=None, board_preview=False):
        self.config = config
        self.board_preview = board_preview
        self.policy = policy
        self.generated_predecessors = generated_predecessors or {}
        self.project_predecessors = project_predecessors or {}
        self.stations = config["stations"]
        self.station_order = {station: index for index, station in enumerate(self.stations)}
        self.kinds = {item["code"]: item["resource_type"] for item in config["resources"]}
        self.qualified_categories = {category for binding in policy.resources.values()
                                     for category in binding.qualified_categories}
        self.rows = {row["id"]: {**row, "seconds": decimal_seconds(row.get("seconds"))}
                     for row in config["assignments"]}
        self.ids = tuple(self.rows)
        self.original = tuple((row["station"], row["resource"]) for row in self.rows.values())
        self.positions = {key: i for i, key in enumerate(self.ids)}
        self.original_work = defaultdict(set)
        for key, (station, resource) in zip(self.ids, self.original):
            self.original_work[station].add((key, resource))
        self.target = decimal_seconds(config["target_ct"])
        self.structural = []
        if len(self.ids) != len(config["assignments"]):
            self.structural.append(issue("INTEGRITY", "原方案包含重复的项目工序实例"))
        self.predecessors, self.proposed, self.constraints = self.constraints_from_snapshot()
        self.order, self.ancestors, self.descendants = self.dependency_graph(self.predecessors)
        self.display_ancestors = self.ancestors
        if self.proposed != self.predecessors:
            _, self.display_ancestors, _ = self.dependency_graph(self.proposed)
        self.homes, self.resource_issues = self.resource_locations()
        self.relocations = {}

        groups = defaultdict(list)
        for key, constraint in self.constraints.items():
            if constraint.group:
                groups[constraint.group].append(key)
        context = config.get("quick") or config.get("template_context")
        self.preview_locked = set(context["frozen"]) if context else set()
        self.preview_type_issues = {key for key in self.ids if "quick" in config and self.resource_type_mismatch(key)}
        self.preview_locked.update(self.preview_type_issues)
        self.relocations = relocations or {}
        self.homes.update(self.relocations)
        self.groups = dict(groups)
        self.options, self.eligibility = self.build_options()
        self.baseline = calculate(self.stations, self.kinds, list(self.rows.values()), self.target,
                                  serial_stations=config.get("serial_stations"))
        self.issues = self.structural + self.resource_issues + self.audit()
        self.pending_ids = set(self.preview_locked)
        if context:
            self.issues.extend(context["issues"])
        self.staff_ready = bool(self.ids) and not self.pending_ids and not any(item["severity"] == "ERROR" for item in self.issues) and all(
            self.verified(key, pair) for key, pair in zip(self.ids, self.original)
        )

    def constraints_from_snapshot(self):
        predecessors = project_dependencies(self.config["assignments"], self.generated_predecessors,
                                            self.project_predecessors)
        route = self.config.get("process_route", {})
        required_parents = route_parents(route, self.rows.values())
        route_only_parents = route_parents(route, self.rows.values(), route_only=True)
        if not route:
            standard = self.config.get("standard_route_edges")
            if standard is None:
                standard = standard_route_edges(self.config)
            for parent, child in standard:
                required_parents[child].add(parent)
        self.base_constraints = {}
        freedom = route.get("definition", {}).get("free", {})
        proposed, constraints = {}, {}
        for key, row in self.rows.items():
            legacy = predecessors[key] - route_only_parents[key]
            if any(parent not in self.rows for parent in legacy):
                self.structural.append(issue("DEPENDENCY", f'{row["code"]} 的项目工艺前置工序不存在', key))
                legacy = legacy & self.rows.keys()
            default = default_constraint(legacy)
            constraint = self.policy.operations.get(key)
            if constraint is None or is_legacy_default(constraint, row["station"], legacy):
                constraint = default
            self.base_constraints[key] = constraint
            if row.get("route_key") in freedom:
                free = freedom[row["route_key"]]
                allowed = [station for station in free["stations"] if station in self.station_order]
                if free["stations"] and not allowed:
                    self.structural.append(issue("STATION_RULE", f'{row["code"]} 的路线范围中没有启用的工位', key))
                project_sites = constraint.stations if constraint.mode in {"FIXED", "SELECTED"} else None
                if project_sites is not None:
                    allowed = [station for station in project_sites if not free["stations"] or station in allowed]
                    if not allowed:
                        self.structural.append(issue("STATION_RULE", f'{row["code"]} 的路线和项目工位范围冲突', key))
                fixed = not free["allow_cross_station"]
                kind = free["time_kind"] or constraint.time_kind
                constraint = constraint.model_copy(update={
                    "locked": constraint.locked or not free["movable"],
                    "mode": "FIXED" if fixed else "SELECTED" if allowed else "ALL",
                    "stations": [row["station"]] if fixed else allowed,
                    "time_kind": kind if kind in KINDS else None,
                    "capabilities": sorted(set(constraint.capabilities) | set(free["capabilities"])),
                    "required_qualifications": sorted(set(constraint.required_qualifications) | set(free["qualifications"])),
                })
            constraints[key] = constraint
            direct = constraint.predecessors
            required = required_parents[key]
            proposed[key] = (set(direct) & self.rows.keys()) | required
            if len(direct) != len(set(direct)) or any(parent not in self.rows for parent in direct):
                self.structural.append(issue("DEPENDENCY", f'{row["code"]} 的前置工序重复或不存在', key))
            predecessors[key] = proposed[key]
            if (constraint.mode == "FIXED" and len(constraint.stations) != 1
                    or constraint.mode == "SELECTED" and not constraint.stations
                    or any(station not in self.station_order for station in constraint.stations)
                    or constraint.mode == "CAPABILITY" and not constraint.capabilities):
                self.structural.append(issue("STATION_RULE", f'{row["code"]} 的工位范围或能力要求不完整', key))
        if set(self.policy.operations) - self.rows.keys():
            self.structural.append(issue("UNKNOWN_OPERATION", "约束包含已不存在的项目工序"))
        if set(self.policy.parallel_stations) - self.station_order.keys():
            self.structural.append(issue("UNKNOWN_STATION", "并行配置包含已不存在的工位"))
        return predecessors, proposed, constraints

    def dependency_graph(self, edges):
        successors = defaultdict(list)
        remaining = {}
        for key, predecessors in edges.items():
            remaining[key] = len(predecessors)
            for parent in predecessors:
                successors[parent].append(key)
        ready = [(self.positions[key], key) for key, count in remaining.items() if count == 0]
        heapify(ready)
        order, ancestors = [], defaultdict(set)
        while ready:
            _, key = heappop(ready)
            order.append(key)
            for child in successors[key]:
                ancestors[child].add(key)
                ancestors[child].update(ancestors[key])
                remaining[child] -= 1
                if not remaining[child]:
                    heappush(ready, (self.positions[child], child))
        if len(order) != len(self.rows):
            remaining_rows = "、".join(f'{self.rows[key]["sequence"]} · {self.rows[key]["code"]}'
                                      for key in self.ids if remaining[key])
            self.structural.append(issue("CYCLE", f"存在循环依赖，涉及工序或其后继：{remaining_rows}"))
        descendants = defaultdict(set)
        for key, parents in ancestors.items():
            for parent in parents:
                descendants[parent].add(key)
        return order, ancestors, descendants

    def resource_locations(self):
        observed = defaultdict(set)
        for row in self.rows.values():
            observed[row["resource"]].add(row["station"])
            for phase in row.get("phases", []):
                observed[phase["resource"]].add(row["station"])
        homes, issues = {}, []
        for code, binding in self.policy.resources.items():
            if code not in self.kinds or binding.station not in self.station_order:
                self.structural.append(issue("BINDING", f"资源 {code} 或其绑定工位不存在"))
            elif self.kinds[code] == "MACHINE" and observed[code] - {binding.station}:
                self.structural.append(issue("MACHINE_LOCATION", f"机器 {code} 的绑定工位与已保存的设备位置冲突"))
            else:
                homes[code] = binding.station
        for code in self.kinds:
            if len(observed[code]) > 1:
                issues.append(issue("SHARED_RESOURCE", f"资源 {code} 当前跨工位共用，V1 仅支持单工位资源"))
            elif observed[code] and code not in homes:
                homes[code] = next(iter(observed[code]))
        return homes, issues

    def immovable(self, key):
        rule = self.constraints[key]
        return rule.locked or key in self.preview_locked or bool(self.rows[key].get("phases"))

    def time_kind(self, key):
        rule = self.constraints[key]
        row = self.rows[key]
        if rule.time_kind:
            return rule.time_kind
        legacy = row.get("legacy_resource_type")
        return legacy if legacy in KINDS else self.kinds.get(row["resource"])

    def resource_type_mismatch(self, key):
        row, rule = self.rows[key], self.constraints[key]
        actual, expected = self.kinds.get(row["resource"]), self.time_kind(key)
        legacy = row.get("legacy_resource_type")
        return not row.get("phases") and bool(expected and actual != expected or (
            rule.time_kind and legacy in KINDS and legacy != rule.time_kind and not rule.notes.strip()
        ))

    def operator_qualified(self, key, binding):
        categories = binding.qualified_categories if binding else []
        category = self.rows[key]["category"]
        return ((category in categories if categories or category in self.qualified_categories else True)
                and set(self.constraints[key].required_qualifications).issubset(categories))

    def verified(self, key, pair):
        station, code = pair
        rule = self.constraints[key]
        binding = self.policy.resources.get(code)
        if phases := self.rows[key].get("phases"):
            return all(
                (home := self.policy.resources.get(phase["resource"])) and self.relocations.get(phase["resource"], home.station) == station
                and (self.operator_qualified(key, home) if self.kinds.get(phase["resource"]) == "OPERATOR"
                     else bool(rule.capabilities) and set(rule.capabilities).issubset(home.capabilities))
                for phase in phases
            )
        if key in self.preview_type_issues or self.time_kind(key) != self.kinds.get(code) or self.homes.get(code) != station:
            return False
        if self.kinds[code] == "OPERATOR":
            return self.operator_qualified(key, binding)
        if rule.capabilities:
            return bool(binding and set(rule.capabilities).issubset(binding.capabilities))
        return code == self.rows[key]["resource"]

    def fixed_station(self, key):
        constraint = self.constraints[key]
        if self.immovable(key):
            return self.rows[key]["station"]
        if constraint.mode in {"FIXED", "SELECTED"} and len(constraint.stations) == 1:
            return constraint.stations[0]
        return None

    def build_options(self):
        options, eligibility = {}, {}
        machine_tags = defaultdict(list)
        for code, binding in self.policy.resources.items():
            if self.kinds.get(code) == "MACHINE" and code in self.homes:
                machine_tags[self.homes[code]].append(set(binding.capabilities))
        for key, row in self.rows.items():
            rule = self.constraints[key]
            source = (row["station"], row["resource"])
            kind = self.kinds.get(row["resource"])
            if key not in self.preview_type_issues and not row.get("phases"):
                kind = self.time_kind(key) or kind
            left = max((self.station_order.get(self.fixed_station(parent), -1)
                        for parent in self.ancestors[key]), default=-1)
            right = min((self.station_order.get(self.fixed_station(child), len(self.stations))
                         for child in self.descendants[key]), default=len(self.stations))
            excluded, choices = {}, []
            for station in self.stations:
                if self.immovable(key) and station != source[0]:
                    excluded[station] = ("工序已锁定" if rule.locked else "组合工时绑定当前人员及设备"
                                         if row.get("phases") else "该工序的类型或模板条件需要修正")
                    continue
                if not self.immovable(key) and rule.mode in {"FIXED", "SELECTED"} and station not in rule.stations:
                    excluded[station] = "超出指定工位范围"
                    continue
                if not self.board_preview and self.station_order[station] < left:
                    excluded[station] = f"早于固定前置工序所在的 {self.stations[left]}"
                    continue
                if not self.board_preview and self.station_order[station] > right:
                    excluded[station] = f"晚于固定后续工序所在的 {self.stations[right]}"
                    continue
                required = set(rule.capabilities)
                if required and not any(required <= tags for tags in machine_tags[station]):
                    excluded[station] = "该工位缺少具备所需能力的机器"
                    continue
                available = []
                for code, candidate_kind in self.kinds.items():
                    pair = (station, code)
                    if candidate_kind != kind or self.homes.get(code) != station:
                        continue
                    if pair != source and self.immovable(key):
                        continue
                    if self.verified(key, pair) or pair == source and (row.get("phases") or key in self.preview_type_issues):
                        available.append(pair)
                if available:
                    choices.extend(available)
                else:
                    excluded[station] = "缺少匹配且可用的执行资源"
            options[key] = tuple(choices)
            eligibility[key] = dict(stations=list(dict.fromkeys(station for station, _ in choices)), excluded=excluded,
                                    predecessors=sorted(self.proposed[key]), ancestors=sorted(self.display_ancestors[key]),
                                    confirmed_predecessors=sorted(self.predecessors[key]),
                                    movable=any(pair != source for pair in choices))
        self.restrict_linked_stations(options, eligibility)
        return options, eligibility

    def restrict_linked_stations(self, options, eligibility):
        for group, keys in self.groups.items():
            common = set.intersection(*(set(eligibility[key]["stations"]) for key in keys))
            for key in keys:
                entry = eligibility[key]
                for station in set(entry["stations"]) - common:
                    entry["excluded"][station] = f"联动作业单元 {group} 的其他工序无法在该工位执行"
                entry["stations"] = [station for station in entry["stations"] if station in common]
                options[key] = tuple(pair for pair in options[key] if pair[0] in common)
                entry["movable"] = any(pair != self.original[self.positions[key]] for pair in options[key])

    def audit(self):
        issues = []
        for key, row in self.rows.items():
            rule = self.constraints[key]
            actual, expected = self.kinds.get(row["resource"]), self.time_kind(key)
            legacy = row.get("legacy_resource_type")
            if self.resource_type_mismatch(key):
                issues.append(issue("RESOURCE_TYPE", f'{row["code"]}：历史标准类型 {KINDS.get(legacy, "未记录")}，'
                                    f'要求 {KINDS.get(expected, "待确认")}，当前分配 {row["resource"]} '
                                    f'（{KINDS.get(actual, "无效")}）。若核实历史类型需更正，请填写确认依据。', key))
            if not valid_seconds(row["seconds"]):
                issues.append(issue("INVALID_TIME", f'{row["code"]} 的标准工时无效', key))
            if not self.options[key]:
                issues.append(issue("NO_RESOURCE", f'{row["code"]} 无符合要求的工位或资源', key))
            elif (row["station"], row["resource"]) not in self.options[key]:
                issues.append(issue("SOURCE_ASSIGNMENT", f'{row["code"]} 的当前工位或资源违反约束', key, "WARNING"))
        for child, parents in self.predecessors.items():
            for parent in parents:
                if self.station_order.get(self.rows[parent]["station"], -1) > self.station_order.get(self.rows[child]["station"], -1):
                    issues.append(issue("SOURCE_ORDER", f'{self.rows[parent]["code"]} 必须先于 {self.rows[child]["code"]} 所在工位',
                                        child, "WARNING"))
        return issues

    def evaluate(self, pairs, target, *, active_stations=None, order=None):
        if len(pairs) != len(self.ids):
            return None, [], [issue("INTEGRITY", "工序实例缺失或重复")]
        selected = dict(zip(self.ids, pairs))
        stations = self.stations if active_stations is None else active_stations
        station_rank = {station: index for index, station in enumerate(stations)}
        ordered = self.order if order is None else order
        if len(ordered) != len(self.ids) or set(ordered) != self.rows.keys():
            return None, [], [issue("INTEGRITY", "工序顺序存在重复或缺失")]
        positions = {key: position for position, key in enumerate(ordered, 1)}
        errors = list(self.structural)
        for key, pair in selected.items():
            if pair not in self.options[key] or pair[0] not in stations:
                reason = self.eligibility[key]["excluded"].get(pair[0], "工位未启用或所选资源未获该工序资格")
                errors.append(issue("ASSIGNMENT", f'{self.rows[key]["code"]}：{reason}', key))
        if errors:
            return None, [], errors
        for child, parents in self.predecessors.items():
            for parent in parents:
                before, after = selected[parent][0], selected[child][0]
                if (station_rank[before] > station_rank[after]
                        or before == after and positions[parent] >= positions[child]):
                    errors.append(issue("PRECEDENCE", f'{self.rows[parent]["code"]} 必须先于 {self.rows[child]["code"]}', child))
        for group, keys in self.groups.items():
            if len({selected[key][0] for key in keys}) > 1:
                errors.append(issue("GROUP", f"联动作业单元 {group} 必须位于同一工位", keys[0]))
        resource_stations = defaultdict(set)
        for key, (station, resource) in selected.items():
            resource_stations[resource].add(station)
            for phase in self.rows[key].get("phases", []):
                resource_stations[phase["resource"]].add(station)
                if self.homes.get(phase["resource"]) != station:
                    errors.append(issue("PHASE_LOCATION", f'{phase["resource"]} 的组合工时阶段与执行工位不一致', key))
        for code, occupied in resource_stations.items():
            if len(occupied) > 1:
                errors.append(issue("SHARED_RESOURCE", f'{code} 同时分配到多个工作站：{"、".join(sorted(occupied))}'))
        if errors:
            return None, [], errors

        by_station = defaultdict(list)
        for key in ordered:
            by_station[selected[key][0]].append(key)
        parallel = {
            station for station in self.policy.parallel_stations
            if {(key, selected[key][1]) for key in by_station[station]} == self.original_work[station]
            and all(self.verified(key, selected[key])
                    and not self.rows[key].get("phases")
                    and not (self.time_kind(key) == "OPERATOR" and self.constraints[key].capabilities)
                    for key in by_station[station])
        }
        rows = []
        for key in ordered:
            station, resource = selected[key]
            dependencies = {parent for parent in self.predecessors[key] if selected[parent][0] == station}
            rows.append({**self.rows[key], "station": station, "resource": resource,
                         "sequence": positions[key], "predecessors": sorted(positions[parent] for parent in dependencies)})
        result = calculate(stations, self.kinds, rows, target,
                           serial_stations=[station for station in stations if station not in parallel])
        if result["message"]:
            return None, [], [issue("CALCULATION", result["message"])]
        return result, rows, []

    def changes(self, pairs):
        return [dict(operation_id=key, from_station=old[0], to_station=new[0], from_resource=old[1],
                     to_resource=new[1], reason="迁至满足工艺与资源约束的工位" if new[0] != old[0] else "重新分配兼容资源",
                     group=self.constraints[key].group)
                for key, old, new in zip(self.ids, self.original, pairs) if old != new]

    def moves(self, settings):
        grouped = {key for keys in self.groups.values() for key in keys}
        units = [tuple(keys) for keys in self.groups.values()
                 if settings.allow_groups and all(not self.immovable(key) for key in keys)]
        units.extend((key,) for key in self.ids if key not in grouped and not self.immovable(key))
        choices = []
        for keys in units:
            allowed = []
            for key in keys:
                row = self.rows[key]
                allowed.append([pair for pair in self.options[key]
                                if (settings.allow_cross_station or pair[0] == row["station"])
                                and (settings.allow_reassign or self.kinds[pair[1]] == "MACHINE"
                                     or pair[1] == row["resource"])])
            options = []
            for station in self.stations:
                station_options = [[pair for pair in pairs if pair[0] == station] for pairs in allowed]
                if all(station_options):
                    options.append(station_options)
            if options:
                choices.append((tuple(self.positions[key] for key in keys), options))
        return choices


def solve(problem, settings, cancelled=lambda: False, time_limit=SEARCH_SECONDS, focus=()):
    started = monotonic()
    deadline = started + time_limit
    target = settings.target_ct or problem.target
    baseline = problem.baseline
    issues = list(problem.issues)
    candidates = []
    evaluations = 0
    stopped = None
    best = {}
    rng = Random(settings.seed)
    staffing = settings.strategy == "MIN_STAFF"

    def output(status):
        return dict(status=status, baseline=baseline, candidates=candidates, issues=issues,
                    solver_info=dict(type="bounded_local_search", seed=settings.seed,
                                     evaluations=evaluations, elapsed_ms=round((monotonic() - started) * 1000),
                                     stop=stopped, globally_optimal=False))

    if staffing and not problem.staff_ready:
        issues.append(issue("STAFF_UNVERIFIED", "人员精简需要有效的工序类型、工位资源和人员资质"))
        return output("BLOCKED")
    if not problem.ids or baseline["ct"] is None or any(
        entry["code"] in INPUT_ERRORS and not (
            entry["code"] == "RESOURCE_TYPE" and entry["operation_id"] in problem.preview_type_issues
        ) for entry in issues
    ) or problem.structural:
        return output("INFEASIBLE")

    units = problem.moves(settings)
    rng.shuffle(units)
    if focus:
        units.sort(key=lambda unit: not any(problem.original[index][0] in focus for index in unit[0]))
    visited = set()
    feasible = False
    sample_errors = []
    frontier = [problem.original]
    retained = []
    can_reduce = problem.staff_ready and settings.allow_reassign and not focus

    def test(pairs):
        nonlocal evaluations, feasible, stopped, sample_errors
        if pairs in visited or stopped:
            return
        if cancelled():
            stopped = "CANCELLED"
            return
        if monotonic() >= deadline or evaluations >= SEARCH_EVALUATIONS:
            stopped = "LIMIT"
            return
        visited.add(pairs)
        evaluations += 1
        diffs = problem.changes(pairs)
        moved = sum(item["from_station"] != item["to_station"] for item in diffs)
        if settings.max_moves is not None and moved > settings.max_moves:
            return
        result, rows, errors = problem.evaluate(pairs, target)
        if errors:
            if not sample_errors:
                sample_errors = errors[:3]
            return
        count, ct = result["operator_count"], result["ct"]
        if count > baseline["operator_count"] or (not can_reduce and count != baseline["operator_count"]):
            return
        if staffing and any(not problem.verified(key, pair) for key, pair in zip(problem.ids, pairs)):
            return
        balance = result["line_balance"] or Decimal(0)
        score = (count, ct, -balance, moved, len(diffs)) if staffing else (ct, -balance, moved, len(diffs))
        retained.append((score, pairs))
        if not result["target_met"]:
            return
        feasible = True
        if focus and not any(change["from_station"] in focus or change["to_station"] in focus for change in diffs):
            return
        improved = ct < baseline["ct"] or (ct == baseline["ct"] and balance > (baseline["line_balance"] or 0))
        repaired = bool(diffs) and (baseline["ct"] > target or any(
            i["code"] in {"SOURCE_ORDER", "SOURCE_ASSIGNMENT", "SHARED_RESOURCE"} for i in problem.issues))
        strategies = {}
        if count == baseline["operator_count"] and (improved or repaired):
            strategies["MIN_CHANGE"] = (ct, -balance, moved, len(diffs))
            station_spread = sum((station["ct"] or Decimal(0)) ** 2 for station in result["stations"])
            strategies["MAX_BALANCE"] = (ct, -balance, station_spread, moved, len(diffs))
        if can_reduce and count < baseline["operator_count"] and all(
            problem.verified(key, pair) for key, pair in zip(problem.ids, pairs)
        ):
            strategies["MIN_STAFF"] = (count, ct, moved, len(diffs))
        for strategy, ranking in strategies.items():
            if strategy not in best or ranking < best[strategy][0]:
                best[strategy] = ranking, pairs, result, rows, diffs

    def changed(pairs, indexes, replacements):
        updated = list(pairs)
        for index, pair in zip(indexes, replacements):
            updated[index] = pair
        return tuple(updated)

    test(problem.original)
    for depth in range(min(len(problem.ids), 8)):
        retained.clear()
        for anchor in frontier:
            if stopped:
                break
            alternatives = []
            for indexes, station_options in units:
                if stopped:
                    break
                swaps = defaultdict(list)
                for choices in station_options:
                    if stopped:
                        break
                    for replacements in islice(product(*choices), UNIT_ALTERNATIVES_PER_STATION):
                        if stopped:
                            break
                        test(changed(anchor, indexes, replacements))
                        if replacements[0][0] != anchor[indexes[0]][0]:
                            swaps[replacements[0][0]].append(replacements)
                alternatives.append((indexes, swaps))
            for i, (left, left_options) in enumerate(alternatives):
                if stopped:
                    break
                for right, right_options in alternatives[i + 1:]:
                    if stopped:
                        break
                    incoming = left_options.get(anchor[right[0]][0], ())
                    outgoing = right_options.get(anchor[left[0]][0], ())
                    for a, b in product(incoming, outgoing):
                        if stopped:
                            break
                        test(changed(changed(anchor, left, a), right, b))
        if stopped or not retained:
            break
        retained.sort()
        frontier = [pairs for _, pairs in retained[:4]]
        if len(retained) > 4 and depth < 3:
            frontier.append(rng.choice(retained[4:])[1])

    if stopped == "CANCELLED":
        return output("CANCELLED")
    if staffing and "MIN_STAFF" not in best:
        issues.append(issue("NO_STAFF_IMPROVEMENT", "在当前限制和搜索范围内未找到满足目标 CT 的减员方案",
                            severity="WARNING"))
    for strategy in dict.fromkeys([settings.strategy, "MIN_CHANGE", "MAX_BALANCE", "MIN_STAFF"]):
        if strategy not in best:
            continue
        _, pairs, result, rows, diffs = best[strategy]
        same = next((candidate for candidate in candidates if candidate["assignments"] == rows), None)
        if same:
            same["strategies"].append(strategy)
        else:
            candidates.append(dict(id=len(candidates) + 1, strategies=[strategy], assignments=rows,
                                   result=result, diffs=diffs,
                                   validation_status="PENDING" if problem.pending_ids else "PASSED",
                                   warnings=[entry for entry in issues if entry["severity"] == "WARNING"
                                             or entry["operation_id"] in problem.pending_ids]))
    if candidates:
        return output("COMPLETED")
    if stopped == "LIMIT":
        issues.append(issue("SEARCH_LIMIT", "已达搜索上限，尚未找到更优可行方案", severity="WARNING"))
    if not feasible:
        issues.extend(sample_errors)
        issues.append(issue("TARGET_OR_CONSTRAINTS", f"未找到满足硬约束与目标 CT {target} 秒的方案"))
    return output("NO_IMPROVEMENT" if feasible else "INFEASIBLE")

