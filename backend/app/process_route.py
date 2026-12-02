from collections import defaultdict
from graphlib import CycleError, TopologicalSorter
from heapq import heappop, heappush

from .common import fail


# A string is a fixed operation. A tuple is a one-of group at that point in the chain.
STANDARD_CHAINS = {
    "TURN": (
        "TURN-LD",
        ("g:turn-plug", "TURN 堵头", ("TURN-PLUG", "TURN-PLUG-Vaccum")),
        ("g:turn-hs", "TURN 隔热板", ("TURN-HS-3BOSS", "TURN-HS-4BOSS", "TURN-HS-5BOSS")),
        ("g:turn-strap", "TURN 绑带", ("TURN-STRAP-Strap Boss", "TURN-STRAP-Bishop", "TURN-STRAP-MMA", "TURN-STRAP-MO1")),
        "TURN-UL",
    ),
    "Final": (
        ("g:final-label", "Final 标签", ("Print/Scan/stick P-label", "Print/stick Container-label")),
        ("g:final-plug", "Final ICV 堵头", ("ICV + 1 plug", "ICV + 2 plug", "ICV + 3 plug")),
        "Final inspection +10",
        ("g:final-pack", "Final 装箱", ("Loading FG to container(Rack)", "Loading FG to container(Boarding Box)")),
    ),
}
MIDDLE_CHOICE = ("PUMP", "HLT", "SWEDGE")


def unload_codes(category):
    return f"{category}-UL", f"{category}-UD"


def standard_chain(category, available, existing):
    if category not in MIDDLE_CHOICE:
        return STANDARD_CHAINS.get(category, ())
    load = f"{category}-LD"
    unloads = unload_codes(category)
    end = next((code for code in unloads if code in existing),
               next((code for code in unloads if code in available), unloads[0]))
    middle = tuple(code for code in available if code != load and code not in unloads)
    return load, (f"g:{category.lower()}", f"{category} 中间工序", middle), end


def standard_route_edges(snapshot):
    """Project the built-in stages onto the saved instances before a custom route is published."""
    if snapshot.get("process_route"):
        return []
    by_category = defaultdict(lambda: defaultdict(list))
    for row in snapshot["assignments"]:
        by_category[row["category"]][row["code"]].append(row["id"])
    edges = set()
    for category, existing in by_category.items():
        chain = standard_chain(category, existing, existing)
        previous = []
        for step in chain:
            if not isinstance(step, str):
                codes = step[2]
            elif category in MIDDLE_CHOICE and step == chain[-1]:
                codes = unload_codes(category)
            else:
                codes = (step,)
            current = [key for code in codes for key in existing.get(code, ())]
            if current:
                edges.update((parent, child) for parent in previous for child in current)
                previous = current
    return [list(edge) for edge in sorted(edges)]


def route_key(row):
    if row.get("route_key"):
        return row["route_key"]
    return f'o:{row["id"]}' if row.get("id") is not None else f'draft:{row["sequence"]}'


def route_parents(route, rows, *, route_only=False):
    rows = list(rows)
    keys = {route_key(row): row["id"] for row in rows}
    result = defaultdict(set)
    edges = all_edges(route, rows, route_only=route_only)
    for parent, child in edges:
        if parent in keys and child in keys:
            result[keys[child]].add(keys[parent])
    return result


def all_edges(route, rows, *, route_only=False):
    route = route or {}
    base = {tuple(edge) for edge in route.get("base_edges", ())}
    if route.get("definition", {}).get("configuration_only"):
        edges = configuration_route_edges(route["definition"], route["nodes"], rows)
        present = {route_key(row) for row in rows}
        base = bypass_nodes(base, {key for edge in base for key in edge} - present)
    else:
        edges = {tuple(edge) for edge in route.get("edges", ())}
    return edges - base if route_only else edges | base


def validate_positions(rows, stations, edges):
    positions = {route_key(row): (stations.index(row["station"]), index, row["code"])
                 for index, row in enumerate(rows)
                 if row["station"] in stations}
    return [f'{positions[a][2]} 必须先于 {positions[b][2]}，请调整工位顺序或站内顺序'
            for a, b in edges if a in positions and b in positions and positions[a][:2] >= positions[b][:2]]


def route_schedule(rows, stations, route, errors, *, edges=None):
    if not route:
        return
    present = [route_key(row) for row in rows]
    managed = () if route["definition"].get("configuration_only") else route.get("managed_active", ())
    if len(present) != len(set(present)) or set(managed) - set(present):
        errors.setdefault("configuration", []).append("路线工序缺失或重复，请通过工艺路线配置变更启用工序")
    positions = {route_key(row): i for i, row in enumerate(rows, 1)}
    edges = sorted(all_edges(route, rows) if edges is None else edges)
    faults = validate_positions(rows, stations, edges)
    if faults:
        errors.setdefault("configuration", []).extend(faults)
    if errors:
        return
    for parent, child in edges:
        if parent not in positions or child not in positions:
            continue
        before, after = positions[parent], positions[child]
        if rows[before - 1]["station"] == rows[after - 1]["station"]:
            row = rows[after - 1]
            row["predecessors"] = sorted(set(row.get("predecessors") or []) | {before})


def topology(keys, edges):
    parents = {key: set() for key in keys}
    for parent, child in edges:
        if parent not in parents or child not in parents:
            fail("工艺连线引用了不存在的工序或分支")
        parents[child].add(parent)
    sorter = TopologicalSorter(parents)
    try:
        sorter.prepare()
    except CycleError:
        fail("工艺路线存在循环，请检查前置关系")
    # Among eligible steps, keep the caller's original order (including free operations).
    priority = {key: index for index, key in enumerate(parents)}
    ready, ordered = [], []
    while sorter.is_active():
        for key in sorter.get_ready():
            heappush(ready, (priority[key], key))
        _, key = heappop(ready)
        ordered.append(key)
        sorter.done(key)
    return ordered


def bypass_nodes(edges, excluded):
    direct = set(edges)
    for node in excluded:
        inbound = [a for a, b in direct if b == node]
        outbound = [b for a, b in direct if a == node]
        direct = {(a, b) for a, b in direct if node not in (a, b)}
        direct.update((a, b) for a in inbound for b in outbound)
    return direct


def configuration_route_edges(definition, nodes, assignments):
    """Expand shared stages and keep precedence paths between configured assignments."""
    by_operation = defaultdict(list)
    excluded = set(definition.get("excluded", ()))
    edges = definition["edges"]
    linked = {key for edge in edges for key in edge}
    vertices = linked | {key for group in definition["groups"] for key in group["options"]}
    for key, node in nodes.items():
        if key in vertices and key not in excluded:
            by_operation[node["operation_id"]].append(key)
    matched = defaultdict(list)
    for row in assignments:
        key = route_key(row)
        if key in vertices:
            if key not in excluded:
                matched[key].append(key)
        elif key not in excluded:
            candidates = by_operation[row["operation_id"]]
            if len(candidates) == 1:
                matched[candidates[0]].append(key)
    stages = {group["id"]: [key for key in group["options"]
                            if key in matched and key not in linked and key not in definition["free"]]
              for group in definition["groups"]}
    expanded = {(a, b) for left, right in edges for a in (stages.get(left) or [left])
                for b in (stages.get(right) or [right])}
    effective = bypass_nodes(expanded, {key for edge in expanded for key in edge} - matched.keys())
    return {(parent, child) for a, b in effective for parent in matched[a] for child in matched[b]}


def configuration_route(route, assignments):
    if not route or route["definition"].get("configuration_only"):
        return route
    return {**route, "definition": {**route["definition"], "configuration_only": True},
            "nodes": {**route.get("inactive", {}), **{route_key(row): row for row in assignments}}}


def bind_configured_route_nodes(route, rows):
    keys_by_operation = defaultdict(list)
    excluded = set(route["definition"]["excluded"])
    for key, node in route["nodes"].items():
        if key not in excluded:
            keys_by_operation[node["operation_id"]].append(key)
    assigned = {row["route_key"] for row in rows if row.get("route_key")}
    for row in rows:
        candidates = keys_by_operation[row["operation_id"]]
        if not row.get("route_key") and len(candidates) == 1 and candidates[0] not in assigned:
            row["route_key"] = candidates[0]
            assigned.add(candidates[0])


def resolve_route(definition, nodes, retained_inactive=(), *, project_model='', configured_rows=None):
    groups = {group.id: group for group in definition.groups}
    profiles = {profile.id: profile for profile in definition.profiles}
    if len(groups) != len(definition.groups) or len(profiles) != len(definition.profiles):
        fail("分支组或产品路线编号重复")
    if set(groups) & nodes.keys():
        fail("分支组与工序编号冲突")
    options = {key for group in definition.groups for key in group.options}
    if len(options) != sum(len(group.options) for group in definition.groups) or options - nodes.keys():
        fail("互斥分支必须使用不同的真实工序，每道只能属于一个分支组")
    if set(definition.conditional) & options:
        fail("互斥分支工序不可同时作为条件工序")
    if (set(definition.free) | set(definition.conditional) | set(definition.optional)) - nodes.keys():
        fail("自由、条件或可选工序不存在")
    excluded = set(definition.excluded)
    execution_rules = options | definition.conditional.keys()
    classified = execution_rules | definition.free.keys() | definition.optional.keys()
    if excluded - nodes.keys() or excluded & classified:
        fail("已移除工序须存在，且须同时移出所在分支组或工序规则")
    edges = [tuple(edge) for edge in definition.edges]
    topology((*nodes, *groups), edges)
    if configured_rows is not None:
        active = {route_key(row) for row in configured_rows}
        return active, sorted(configuration_route_edges(definition.model_dump(mode="json"), nodes, configured_rows)), set(), None
    selected = profiles.get(definition.selected_profile)
    if definition.selected_profile and not selected or (groups or definition.conditional) and not selected:
        fail("请选择当前产品路线")
    if selected and not selected.model and project_model:
        selected = selected.model_copy(update={"model": project_model})
    for profile in profiles.values():
        if profile.choices.keys() != groups.keys() or any(
            profile.choices[key] not in group.options for key, group in groups.items()
        ):
            fail(f"{profile.name} 的每个互斥组必须且只能选择一条分支")
    chosen = selected.choices if selected else {}
    picked = set(chosen.values())
    active = set(nodes) - options | picked
    active.difference_update(excluded | (set(retained_inactive) - classified))
    active.difference_update(key for key, enabled in definition.optional.items() if not enabled)
    for key, condition in definition.conditional.items():
        if not ((not condition.models or selected.model in condition.models)
                and (not condition.boms or selected.bom in condition.boms)
                and set(condition.requires) <= set(selected.conditions)):
            active.discard(key)
    for key, item in definition.free.items():
        if key not in execution_rules and not item.required:
            active.discard(key)
    linked = {point for edge in edges for point in edge}
    # A relocated option keeps its group's selection, with its own priority or free placement.
    inline = {group: option for group, option in chosen.items() if option not in linked and option not in definition.free}
    # Bypass inactive steps and vacated group slots, preserving the surrounding sequence.
    direct = bypass_nodes(((inline.get(a, a), inline.get(b, b)) for a, b in edges),
                          (set(nodes) | (groups.keys() - inline.keys())) - active)
    topology(active, direct)
    managed = {point for edge in edges for point in edge if point in nodes} | classified | definition.additions.keys()
    return active, sorted(direct), managed, selected



def free_constraints(rows, previous, rules, resources):
    issues = []
    original = {route_key(row): row for row in previous["assignments"]}
    bindings = (previous.get("balance") or {}).get("resources", {})
    machine_capabilities = defaultdict(list)
    observed_machines = defaultdict(set)
    for row in previous["assignments"]:
        if resources.get(row["resource"]) == "MACHINE":
            observed_machines[row["resource"]].add(row["station"])
    for code, binding in bindings.items():
        if resources.get(code) == "MACHINE":
            machine_capabilities[binding["station"]].append(set(binding["capabilities"]))
    for row in rows:
        key = row.get("route_key")
        rule = rules.get(key)
        if not rule:
            continue
        station, resource = row["station"], row["resource"]
        before = original.get(key)
        if before and (before["station"], before["resource"]) != (station, resource):
            if not rule["movable"] or (not rule["allow_cross_station"] and station != before["station"]):
                issues.append(f'{row["code"]} 的路线规则锁定了当前分配或禁止跨站')
                continue
            if not rule["confirmed"]:
                issues.append(f'{row["code"]} 的自由工序规则仍待核实')
                continue
        if not rule["confirmed"]:
            continue
        if rule["stations"] and station not in rule["stations"]:
            issues.append(f'{row["code"]} 超出路线允许的工位范围')
        binding = bindings.get(resource)
        kind = resources.get(resource)
        required_kind = rule["time_kind"]
        if required_kind and required_kind != kind:
            issues.append(f'{row["code"]} 的路线时间类型与执行资源不一致')
        if kind == "MACHINE":
            positions = {binding["station"]} if binding else observed_machines[resource]
            if positions and positions != {station}:
                issues.append(f'{resource} 的设备绑定位置不支持 {station} 的工序 {row["code"]}')
        if rule["capabilities"]:
            capability_set = set(rule["capabilities"])
            if kind == "MACHINE":
                suitable = binding and binding["station"] == station and capability_set.issubset(binding["capabilities"])
            else:
                suitable = any(capability_set <= available for available in machine_capabilities[station])
            if not suitable:
                issues.append(f'{row["code"]} 在 {station} 缺少能够满足要求的设备')
        if kind == "OPERATOR" and (rule["qualifications"] or before and (
                before["station"], before["resource"]) != (station, resource)):
            required = {row["category"], *rule["qualifications"]}
            if not binding or binding["station"] != station or not required.issubset(binding["qualified_categories"]):
                issues.append(f'{row["code"]} 的目标人员在 {station} 缺少已核实资质')
    return issues
