from collections import Counter, defaultdict
from itertools import combinations, product
from time import monotonic

from .balance import INPUT_ERRORS, BalanceProblem, issue, solve
from .balance_schema import SavedBalancePolicy

LIMIT_SECONDS = 4
LIMIT_STEPS = 18000


def problem_for(config, relocations=None):
    policy = SavedBalancePolicy.model_validate(config.get("balance", {}))
    return BalanceProblem(config, policy, generated_predecessors=policy.generated_predecessors,
                          project_predecessors=policy.project_predecessors, relocations=relocations)


def candidate(problem, pairs, result, rows, *, stations=None, relocations=None, label="人工调整"):
    active = problem.stations if stations is None else stations
    relocations = relocations or {}
    engineering = [f"{code}：{problem.policy.resources[code].station} → {dest}，需设备布局变更"
                   for code, dest in relocations.items() if problem.kinds[code] == "MACHINE"]
    pending = bool(problem.pending_ids or engineering or not result["target_met"])
    return dict(id=1, strategies=[], label=label, assignments=rows, result=result, diffs=problem.changes(pairs),
                station_codes=list(active), closed_stations=[code for code in problem.config.get("source_stations", problem.stations)
                                                           if code not in active],
                resource_stations=relocations, engineering=engineering,
                warnings=[item for item in problem.issues if item["severity"] == "WARNING" or item["operation_id"] in problem.pending_ids],
                validation_status="PENDING" if pending else "PASSED")


def layout_info(config):
    stations = {code: dict(name="", physical_location="", active=True, order=i * 10,
                          operators=[], machines=[], capabilities=[]) for i, code in enumerate(config["stations"])}
    for code, saved in config.get("station_layout", {}).items():
        stations[code] = {**stations.get(code, dict(name="", physical_location="", active=False, order=99999,
                                                   operators=[], machines=[], capabilities=[])), **saved}
    return stations


def expand_stations(config, settings):
    layout = layout_info(config)
    active = config["stations"]
    if not settings.allow_add:
        return config
    # Existing station order remains authoritative. A configured reserve can enter between them.
    order = sorted([*active, *(code for code, item in layout.items() if code not in active and item["physical_location"])],
                   key=lambda code: (active.index(code) * 10, 0) if code in active else (layout[code]["order"], 1, code))
    return {**config, "source_stations": active, "stations": order}


def station_counts(settings, current):
    if settings.mode == "EXACT":
        return [settings.count]
    if settings.mode == "KEEP" or settings.objective == "BALANCE":
        return [current]
    minimum = settings.minimum or min(settings.maximum or current, max(1, current - 1))
    maximum = settings.maximum or max(settings.minimum or 1, current)
    return sorted(range(minimum, maximum + 1), key=lambda n: (abs(n - current), -n))


def relocation_domains(problem, active, settings):
    layout = layout_info(problem.config)
    choices = []
    phase_resources = {phase["resource"] for row in problem.rows.values() for phase in row.get("phases", [])}
    for code in problem.kinds:
        home = problem.homes.get(code)
        kind = problem.kinds[code]
        if home and home not in active and kind == "MACHINE":
            if not settings.allow_machine_move or code not in problem.policy.resources or code in phase_resources:
                return [], f"{code} 的安装工位 {home} 需要保留"
            eligible = [station for station in active if code in layout[station]["machines"]
                        and layout[station]["physical_location"]
                        and set(problem.policy.resources[code].capabilities) <= set(layout[station]["capabilities"])]
            if not eligible:
                return [], f"{code} 未配置满足安装位置和能力要求的搬迁目标"
            choices.append([(code, station) for station in eligible])
        elif (kind == "OPERATOR" and settings.allow_reassign and settings.objective != "BALANCE"
              and code in problem.policy.resources and code not in phase_resources):
            eligible = [(code, station) for station in active if station != home and code in layout[station]["operators"]
                        and layout[station]["physical_location"]]
            if eligible:
                choices.append([(code, None), *eligible])
    return choices, None


def relocation_choices(problem, active, settings):
    choices, reason = relocation_domains(problem, active, settings)
    if reason:
        yield None, reason
        return
    for combination in product(*choices):
        yield {code: station for code, station in combination if station}, None


def valid_relocations(problem, active, settings, proposed):
    choices, reason = relocation_domains(problem, active, settings)
    targets = {items[0][0]: {station for _, station in items} for items in choices}
    return not reason and proposed.keys() <= targets.keys() and all(
        proposed.get(code) in stations for code, stations in targets.items())



def solve_layout(config, settings, cancelled=lambda: False):
    started = monotonic()
    steps = 0
    stop = None
    count_limited = False
    evaluation_limit = LIMIT_STEPS
    count_deadline = started + LIMIT_SECONDS
    base = problem_for(config)
    expanded = expand_stations(config, settings)
    found, diagnostics = [], []
    deadline = started + LIMIT_SECONDS
    current = config["stations"]
    baseline = base.baseline
    targets = station_counts(settings, len(current))

    def budget():
        nonlocal stop, steps, count_limited
        if stop or count_limited:
            return False
        if steps % 32 == 0 and cancelled():
            stop = "CANCELLED"
        elif steps >= LIMIT_STEPS or monotonic() >= deadline:
            stop = "LIMIT"
        elif steps >= evaluation_limit or monotonic() >= count_deadline:
            count_limited = True
        steps += 1
        return not stop and not count_limited

    limited_any = False
    for index, count in enumerate(targets):
        if stop:
            diagnostics.append(dict(count=count, reasons=["总搜索时限已到，此数量尚未搜索"]))
            continue
        remainder = len(targets) - index
        evaluation_limit = steps + (LIMIT_STEPS - steps) // remainder
        count_deadline = monotonic() + max(0, deadline - monotonic()) / remainder
        count_limited = False
        reasons = set()
        best = {}
        if count is None or count > len(expanded["stations"]) or count > len(current) and not settings.allow_add:
            reasons.add("缺少完成物理位置与资源配置的备用工作站")
        elif count < len(current) and not settings.allow_merge:
            reasons.add("当前设置禁止合并工作站")
        elif base.structural or baseline["ct"] is None:
            reasons.update(item["message"] for item in base.structural)
            reasons.add("源方案存在结构或工时错误")
        else:
            locked = {base.rows[key]["station"] for key in base.ids if base.immovable(key)}
            for subset in combinations(expanded["stations"], count):
                if not budget():
                    break
                active = list(subset)
                if settings.close in active or (set(current) - set(active) and not settings.allow_merge):
                    continue
                if count == len(current) and settings.objective == "BALANCE" and active != current:
                    continue
                excluded = [base.rows[key] for key in base.ids if base.immovable(key) and base.rows[key]["station"] not in active]
                if locked - set(active):
                    reasons.update(f'{row["station"]} 的 {row["code"]} 受固定分配、组合工时或不可用规则约束' for row in excluded)
                layouts = relocation_choices(base, active, settings)
                for rebind, location_error in layouts:
                    if not budget():
                        break
                    if location_error:
                        reasons.add(location_error)
                        continue
                    if excluded:
                        continue
                    plan = problem_for(expanded, rebind) if rebind or expanded is not config else base
                    options = {key: tuple(sorted((pair for pair in plan.options[key] if pair[0] in subset
                        and (settings.allow_reassign or plan.kinds[pair[1]] == "MACHINE" or pair[1] == plan.rows[key]["resource"])),
                        key=lambda pair: (pair != plan.original[plan.positions[key]], plan.station_order[pair[0]], pair[1])))
                        for key in plan.ids}
                    missing = [key for key in plan.ids if not options[key]]
                    if missing:
                        reasons.update(f'{plan.rows[key]["code"]} 在保留工作站中无合规工位或资源'
                                       + ("（" + "；".join(f"{station} {reason}" for station, reason in plan.eligibility[key]["excluded"].items() if station in subset) + "）"
                                          if any(station in subset for station in plan.eligibility[key]["excluded"]) else "")
                                       for key in missing)
                        continue
                    assigned = {}
                    occupied = Counter()
                    loads = defaultdict(int)
                    resource_loads = defaultdict(int)
                    group_stations = {}
                    groups = {key: group for group, members in plan.groups.items() for key in members}
                    original_count = baseline["operator_count"]
                    serial = set(subset) - set(plan.policy.parallel_stations)

                    def search(index):
                        if not budget() or len(occupied) + len(plan.order) - index < count:
                            return
                        if index == len(plan.order):
                            pairs = tuple(assigned[key] for key in plan.ids)
                            result, rows, errors = plan.evaluate(pairs, plan.target, active_stations=active)
                            if errors or not result["target_met"]:
                                return
                            people = result["operator_count"]
                            if settings.objective == "BALANCE" and (
                                {row["code"] for row in result["operators"]} != {row["code"] for row in baseline["operators"]}
                            ):
                                return
                            if people > original_count or people < original_count and (
                                    not settings.allow_reassign or not base.staff_ready or settings.objective == "BALANCE"):
                                return
                            # A retained station may host multiple operators. Compare staffing levels separately.
                            entry = candidate(plan, pairs, result, rows, stations=active, relocations=rebind,
                                              label=f"{count} 站 · {people} 人")
                            rank = (entry["validation_status"] != "PASSED", len(entry["engineering"]), result["ct"],
                                    -(result["line_balance"] or 0), len(entry["diffs"]))
                            if people not in best or rank < best[people][0]:
                                best[people] = rank, entry
                            return
                        key = plan.order[index]
                        row = plan.rows[key]
                        seconds = row["seconds"]
                        group = groups.get(key)
                        lower = max((plan.station_order[assigned[parent][0]] for parent in plan.predecessors[key]), default=0)
                        for station, resource in options[key]:
                            if stop or count_limited:
                                return
                            if plan.station_order[station] < lower or group in group_stations and group_stations[group] != station:
                                continue
                            if station in serial and loads[station] + seconds > plan.target:
                                continue
                            segments = [(phase["resource"], type(seconds)(phase["seconds"])) for phase in row["phases"]] if row.get("phases") else [(resource, seconds)]
                            demand = Counter()
                            for code, length in segments:
                                demand[code] += length
                            if any(resource_loads[code] + length > plan.target for code, length in demand.items()):
                                continue
                            new_group = group is not None and group not in group_stations
                            if new_group:
                                group_stations[group] = station
                            assigned[key] = (station, resource)
                            occupied[station] += 1
                            loads[station] += seconds
                            for code, length in demand.items():
                                resource_loads[code] += length
                            search(index + 1)
                            for code, length in demand.items():
                                resource_loads[code] -= length
                            loads[station] -= seconds
                            occupied[station] -= 1
                            if not occupied[station]:
                                del occupied[station]
                            if new_group:
                                del group_stations[group]
                            del assigned[key]

                    if plan.structural or any(item["code"] in INPUT_ERRORS - {"NO_RESOURCE", "RESOURCE_TYPE"} for item in plan.issues):
                        reasons.update(item["message"] for item in plan.structural)
                        continue
                    search(0)
        limited_any = limited_any or count_limited
        if best:
            staffings = list(dict.fromkeys([baseline["operator_count"], min(best)]))
            found.extend(best[count][1] for count in staffings if count in best)
        else:
            if stop == "LIMIT" or count_limited:
                reasons.add("达到此站数的搜索上限，尚未找到方案")
            if not reasons:
                reasons.add("在节拍、工序前置关系和人员或设备绑定限制下未找到分配")
            diagnostics.append(dict(count=count, reasons=sorted(reasons)))

    if not stop and limited_any:
        stop = "LIMIT"
    if settings.objective in {"STATIONS", "COMBINED"}:
        found.sort(key=lambda entry: (entry["validation_status"] != "PASSED", len(entry["station_codes"]),
                                     entry["result"]["operator_count"] if settings.objective == "COMBINED" else
                                     entry["result"]["operator_count"] != baseline["operator_count"], entry["result"]["ct"]))
    for index, entry in enumerate(found, 1):
        entry["id"] = index
    status = "CANCELLED" if stop == "CANCELLED" else "COMPLETED" if found else "INFEASIBLE"
    return dict(status=status, baseline=baseline, candidates=found if status != "CANCELLED" else [],
                issues=[item for item in base.issues if item["code"] not in {"UNCONFIRMED"}], station_attempts=diagnostics,
                pending_count=len(base.pending_ids), solver_info=dict(type="station_assignment_search", seed=0,
                    evaluations=steps, elapsed_ms=round((monotonic()-started)*1000), stop=stop, globally_optimal=False))


def evaluate_board(problem, assignments, *, station_order=None):
    order = [entry["id"] for entry in assignments]
    assigned = {entry["id"]: (entry["station"], entry["resource"]) for entry in assignments}
    if len(order) != len(problem.ids) or set(order) != problem.rows.keys():
        return None, [issue("INTEGRITY", "工序实例有重复或缺失")]
    positions = {key: index for index, key in enumerate(order)}
    pairs = tuple(assigned[key] for key in problem.ids)
    stations = problem.stations
    occupancy_changed = False
    if station_order is not None:
        if len(station_order) != len(stations) or set(station_order) != set(stations):
            return None, [issue("STATION_ORDER", "工作站顺序须包含当前已启用的每个工位且各出现一次")]
        occupied = {station for station, _ in pairs}
        used = [station for station in station_order if station in occupied]
        occupancy_changed = used != [station for station in stations if station in occupied]
        stations = used + [station for station in station_order if station not in occupied]
    for key in problem.ids:
        if not problem.immovable(key) or assigned[key] != problem.original[problem.positions[key]]:
            continue
        station = assigned[key][0]
        if any(peer != key and problem.rows[peer]["station"] == station == assigned[peer][0]
               and (positions[peer] < positions[key]) != (problem.positions[peer] < problem.positions[key])
               for peer in problem.ids):
            return None, [issue("ORDER_LOCK", f'{problem.rows[key]["code"]} 须保留同站相对顺序', key)]
    result, rows, errors = problem.evaluate(pairs, problem.target, order=order, active_stations=stations)
    if errors:
        return None, errors
    entry = candidate(problem, pairs, result, rows, stations=stations)
    if occupancy_changed:
        entry["warnings"].append(issue("BOARD_FLOW_ORDER", "已调整有工序的工作站顺序，请在应用前核对现场工艺流向。", severity="WARNING"))
    before = {station: [key for key in problem.ids if problem.rows[key]["station"] == station] for station in problem.stations}
    after = {station: [key for key in order if assigned[key][0] == station] for station in problem.stations}
    entry["reordered_stations"] = [station for station in problem.stations if before[station] != after[station]]
    return entry, []



def optimize_bottleneck(problem, settings, focus, cancelled):
    started = monotonic()
    output = solve(problem, settings, time_limit=3, cancelled=cancelled, focus=focus)
    if output["status"] in {"CANCELLED", "BLOCKED"} or not focus:
        return output
    evaluations = 0
    best = None
    baseline = problem.baseline

    def score(result):
        return (result["ct"], -(result["line_balance"] or 0))

    choices = list(output["candidates"])
    if baseline["ct"] is not None:
        choices.append({"assignments": [problem.rows[key] for key in problem.order]})
    for entry in choices:
        if not entry["assignments"] or monotonic() - started > 3.85:
            break
        rows = entry["assignments"]
        order = [{"id": row["id"], "station": row["station"], "resource": row["resource"]} for row in rows]
        for station in focus:
            indices = [index for index, row in enumerate(order) if row["station"] == station]
            for left, right in zip(indices, indices[1:]):
                if evaluations >= 160 or monotonic() - started > 3.85:
                    break
                if cancelled():
                    return {**output, "status": "CANCELLED", "candidates": []}
                if problem.immovable(order[left]["id"]) or problem.immovable(order[right]["id"]):
                    continue
                variant = list(order)
                variant[left], variant[right] = variant[right], variant[left]
                preview, errors = evaluate_board(problem, variant)
                evaluations += 1
                if errors:
                    continue
                result = preview["result"]
                if (not result["target_met"] or result["operator_count"] != baseline["operator_count"]
                        or score(result) >= score(entry.get("result", baseline))):
                    continue
                if best is None or score(result) < score(best["result"]):
                    best = preview
    if best:
        best.update(id=len(output["candidates"]) + 1, label="瓶颈工位顺序优化")
        output["candidates"].append(best)
        output["status"] = "COMPLETED"
    output["solver_info"]["evaluations"] += evaluations
    output["solver_info"]["elapsed_ms"] = round((monotonic() - started) * 1000)
    return output
