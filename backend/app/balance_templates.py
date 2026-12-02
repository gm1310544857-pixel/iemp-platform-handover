from collections import defaultdict
from graphlib import CycleError, TopologicalSorter

from sqlalchemy import select

from .balance import KINDS, default_constraint, is_legacy_default, issue, local_predecessors, project_dependencies
from .balance_schema import OperationConstraint, SavedBalancePolicy, TemplateRule
from .common import fail
from .models import BalanceTemplate, Category, Operation
from .process_route import route_parents, standard_route_edges
from .projects import catalog_for


def project_templates(db, snapshot, *, lock=False):
    categories = {row["category"] for row in snapshot["assignments"]}
    query = select(Category).where(Category.code.in_(categories)).order_by(Category.sort_order, Category.id)
    if lock:
        query = select(Category).where(Category.code.in_(categories)).order_by(Category.id).with_for_update()
    matching = list(db.scalars(query))
    templates = select(BalanceTemplate).where(BalanceTemplate.category_id.in_([item.id for item in matching]))
    if lock:
        templates = templates.order_by(BalanceTemplate.category_id).with_for_update()
    return matching, {item.category_id: item for item in db.scalars(templates)}


def source_constraints(snapshot):
    policy = SavedBalancePolicy.model_validate(snapshot.get("balance", {}))
    local = project_dependencies(snapshot["assignments"], policy.generated_predecessors, policy.project_predecessors)
    route_only = route_parents(snapshot.get("process_route"), snapshot["assignments"], route_only=True)
    defaults = {
        row["id"]: default_constraint(local[row["id"]] - route_only[row["id"]])
        for row in snapshot["assignments"]
    }
    operations = dict(policy.operations)
    for row in snapshot["assignments"]:
        key = row["id"]
        if key in operations and is_legacy_default(operations[key], row["station"], defaults[key].predecessors):
            del operations[key]
    policy = policy.model_copy(update={"operations": operations})
    return policy, defaults


def template_suggestions(db, snapshot):
    categories, templates = project_templates(db, snapshot)
    policy, defaults = source_constraints(snapshot)
    rows = snapshot["assignments"]
    by_id = {row["id"]: row for row in rows}
    resources = {item["code"]: item["resource_type"] for item in snapshot["resources"]}
    catalog = catalog_for(db, {row["operation_id"] for row in rows} | {
        int(key) for template in templates.values() for key in template.rules
    })
    result = []
    for category in categories:
        template = templates.get(category.id)
        local = defaultdict(list)
        for row in rows:
            if row["category"] == category.code:
                local[row["operation_id"]].append(row)
        rules = template.rules if template else {}
        entries = []
        for op_id in dict.fromkeys([*local, *map(int, rules)]):
            pair = catalog.get(op_id)
            if not pair or pair[1].id != category.id:
                continue
            op = pair[0]
            matching = local.get(op_id, [])
            row = matching[0] if len(matching) == 1 and matching[0]["operation_version"] == op.version else None
            suggestion = TemplateRule(operation_version=op.version)
            if row:
                rule = policy.operations.get(row["id"], defaults[row["id"]])
                parents = [by_id[key] for key in rule.predecessors if key in by_id]
                can_copy = all(parent["category"] == category.code and parent["operation_id"] != op.id
                               and len(local[parent["operation_id"]]) == 1 for parent in parents)
                kind = rule.time_kind or row.get("legacy_resource_type") or op.legacy_resource_type
                suggestion = TemplateRule(
                    operation_version=op.version,
                    predecessor_operation_ids=list(dict.fromkeys(parent["operation_id"] for parent in parents)) if can_copy else [],
                    mode=rule.mode if can_copy else "FIXED",
                    stations=rule.stations if rule.mode == "SELECTED" and can_copy else [],
                    capabilities=rule.capabilities,
                    required_qualifications=rule.required_qualifications,
                    time_kind=kind if kind in KINDS and kind == resources.get(row["resource"]) else None,
                    allow_move=can_copy and not rule.locked,
                    group=rule.group if can_copy and rule.group and len(rule.group) <= 60 else None,
                    parallel_allowed=True if row["station"] in policy.parallel_stations else None,
                    notes=rule.notes,
                )
            entries.append(dict(id=op.id, code=op.code, name=op.name, operation_version=op.version,
                                rule=rules.get(str(op.id)), suggestion=suggestion.model_dump(mode="json")))
        result.append(dict(id=category.id, code=category.code, name=category.name,
                           revision=template.revision if template else 0, operations=entries))
    return result


def validate_template(db, category, rules):
    ids = set(rules) | {parent for rule in rules.values() for parent in rule.predecessor_operation_ids}
    operations = {row.id: row for row in db.scalars(select(Operation).where(
        Operation.category_id == category.id, Operation.id.in_(ids)))}
    if ids - operations.keys():
        fail("模板工序和前置工序须属于同一个工艺类别")
    for key, rule in rules.items():
        if rule.confirmed and rule.operation_version != operations[key].version:
            fail(f"{operations[key].code} 的标准工序版本已更新，请核实后重新确认", 409)
        if len(rule.predecessor_operation_ids) != len(set(rule.predecessor_operation_ids)):
            fail(f"{operations[key].code} 的直接前置工序重复")
        if rule.confirmed and (not rule.time_kind or rule.mode == "SELECTED" and not rule.stations
                               or rule.mode == "CAPABILITY" and not rule.capabilities):
            fail(f"{operations[key].code} 的时间类型、指定工位或设备能力设置不完整")
    try:
        TopologicalSorter({key: rule.predecessor_operation_ids for key, rule in rules.items()}).prepare()
    except CycleError:
        fail("模板包含循环前置关系，请检查工序顺序")


def optimization_snapshot(db, snapshot, *, one_click=False, lock_templates=False):
    """Resolve project overrides and confirmed, version-matched templates for this run."""
    standard = standard_route_edges(snapshot)
    if standard:
        snapshot = {**snapshot, "standard_route_edges": standard}
    categories, templates = project_templates(db, snapshot, lock=lock_templates)
    by_code = {category.code: templates[category.id] for category in categories if category.id in templates}
    saved, defaults = source_constraints(snapshot)
    effective = dict(saved.operations)
    inherited, notes, frozen, restrict_parallel = {}, [], set(), set()
    inherited_groups = defaultdict(list)
    by_operation = defaultdict(list)
    for row in snapshot["assignments"]:
        by_operation[row["operation_id"]].append(row)
    catalog = catalog_for(db, by_operation.keys())
    rows = []
    for source in snapshot["assignments"]:
        row = source
        pair = catalog.get(source["operation_id"])
        if (source.get("legacy_resource_type") not in KINDS and pair
                and pair[0].version == source["operation_version"] and pair[0].legacy_resource_type in KINDS):
            row = {**source, "legacy_resource_type": pair[0].legacy_resource_type}
        rows.append(row)
        key = row["id"]
        explicit = saved.operations.get(key, defaults[key])
        if explicit != defaults[key]:
            continue
        template = by_code.get(row["category"])
        raw = template.rules.get(str(row["operation_id"])) if template else None
        if not raw:
            continue
        rule = TemplateRule.model_validate(raw)
        if not rule.confirmed:
            continue
        candidates = [by_operation[parent] for parent in rule.predecessor_operation_ids]
        cause = None
        if rule.operation_version != row["operation_version"]:
            cause = "模板与项目引用的标准工序版本不同"
        elif len(by_operation[row["operation_id"]]) != 1 or any(len(matches) != 1 for matches in candidates):
            cause = "模板前置工序或当前工序存在缺失、重复实例"
        elif rule.mode == "SELECTED" and not set(rule.stations).intersection(snapshot["stations"]):
            cause = "项目没有模板指定的工位"
        if cause:
            frozen.add(key)
            frozen.update(parent["id"] for matches in candidates for parent in matches)
            notes.append(issue("TEMPLATE_REVIEW", f'{row["code"]}：{cause}，请核实项目约束。', key, "WARNING"))
            continue
        stations = [row["station"]] if rule.mode == "FIXED" else [
            station for station in rule.stations if station in snapshot["stations"]]
        predecessors = sorted(set(defaults[key].predecessors) | {matches[0]["id"] for matches in candidates})
        effective[key] = OperationConstraint(
            predecessors=predecessors, mode=rule.mode, stations=stations, capabilities=rule.capabilities,
            required_qualifications=rule.required_qualifications, locked=not rule.allow_move,
            group=f'模板/{template.category_id}/{rule.group}' if rule.group else None,
            confirmed=True, time_kind=rule.time_kind, notes=rule.notes,
        )
        inherited[str(key)] = dict(category=row["category"], revision=template.revision)
        if rule.group:
            inherited_groups[(row["category"], rule.group)].append(key)
        if rule.parallel_allowed is False:
            restrict_parallel.add(row["station"])
    for (category, group), keys in inherited_groups.items():
        expected = {int(key) for key, rule in by_code[category].rules.items() if rule["group"] == group}
        if {row["operation_id"] for row in rows if row["id"] in keys} != expected:
            frozen.update(keys)
            notes.extend(issue("TEMPLATE_REVIEW", f"联动模板 {group} 的成员缺失、重复或已被项目规则覆盖，请核实。", key, "WARNING")
                         for key in keys)
    if not one_click and not (inherited or frozen):
        return snapshot
    policy = saved.model_copy(update={
        "operations": effective,
        "parallel_stations": [station for station in saved.parallel_stations if station not in restrict_parallel],
    }).model_dump(mode="json")
    for field in ("generated_predecessors", "project_predecessors"):
        if edges := getattr(saved, field):
            policy[field] = {str(key): parents for key, parents in edges.items()}
    context = dict(inherited=inherited, frozen=sorted(frozen), issues=notes,
                   templates={code: item.revision for code, item in by_code.items()})
    return {**snapshot, "assignments": rows, "balance": policy,
            ("quick" if one_click else "template_context"): context}


def publication_policy(source, problem, rows, result, context):
    parallel_stations = [station for station in problem.policy.parallel_stations if station not in result.get("serial_stations", ())]
    original, defaults = source_constraints(source)
    preserve_source = bool(context or source.get("process_route") or problem.config.get("standard_route_edges"))
    operations = original.operations if preserve_source else problem.constraints
    balance = original.model_copy(update={"operations": operations,
                                          "parallel_stations": parallel_stations}).model_dump(mode="json")
    stations = {row["id"]: row["station"] for row in rows}
    local = local_predecessors(rows)
    generated, cross_station = {}, {}
    for key, default in defaults.items():
        base = set(default.predecessors)
        explicit = original.operations.get(key)
        if not preserve_source:
            base = problem.predecessors[key]
        elif explicit:
            base = set(explicit.predecessors)
        schedule_only = set(local[key]) - base
        if schedule_only:
            generated[str(key)] = sorted(schedule_only)
        cross = {parent for parent in base if stations[parent] != stations[key]}
        if cross:
            cross_station[str(key)] = sorted(cross)
    if generated:
        balance["generated_predecessors"] = generated
    if cross_station:
        balance["project_predecessors"] = cross_station
    return balance
