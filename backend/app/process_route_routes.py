from decimal import Decimal
from uuid import uuid4

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import get_db, require_module, require_project_access
from .balance import local_predecessors
from .balance_policy import independent_rule_parents, serial_stations_for
from .balance_schema import ConfirmInput
from .common import commit, fail, fields, get_or_404
from .cycle import calculate
from .models import ProcessRouteDraft, Project
from .process_route import all_edges, bypass_nodes, free_constraints, resolve_route, route_key, route_parents, route_schedule, topology, validate_positions
from .process_route_presets import builtin_preset, current_route_definition
from .projects import catalog_for, details, exact_json, saved_configuration, snapshot, write_graph
from .route_schema import RouteDefinition, RouteDraftAssignments, RouteDraftInput

ST_USER = require_module("standard-time")
router = APIRouter(prefix="/projects/{key}/route", dependencies=[Depends(require_project_access)])
DRAFT_FIELDS = "id source_revision modifier created_at applied_revision definition preview"


def nodes_for(source):
    saved = source.get("process_route", {})
    return {**saved.get("nodes", saved.get("inactive", {})),
            **{route_key(row): row for row in source["assignments"]}}


def compile_route(db, source, definition, *, allow_pending=False):
    prior = source.get("process_route", {})
    nodes = nodes_for(source)
    previous_definition = prior.get("definition", {})
    previous_additions = previous_definition.get("additions", {})
    original_active = {route_key(row): row for row in source["assignments"]}
    if not definition.configuration_only:
        for key in previous_additions.keys() - definition.additions.keys():
            nodes.pop(key, None)
    catalog = catalog_for(db, {entry.operation_id for entry in definition.additions.values()})
    for key, entry in definition.additions.items():
        pair = catalog.get(entry.operation_id)
        if not key.startswith("new:") or not pair:
            fail("路线新增项须引用已有标准工序")
        if key in nodes and nodes[key]["operation_id"] != entry.operation_id:
            fail("新增工序引用已变化，请使用新的路线工序编号")
        if key not in nodes:
            if not pair[0].active or not pair[1].active:
                fail("新增工序须引用已启用的标准工时")
            nodes[key] = {**snapshot(*pair), "sequence": 2001, "station": entry.station, "resource": entry.resource}
        elif previous_additions.get(key) != entry.model_dump(mode="json"):
            nodes[key] = {**nodes[key], "station": entry.station, "resource": entry.resource}
    inactive = prior.get("inactive", {}).keys() - set(previous_definition.get("excluded", ()))
    if definition.configuration_only:
        nodes.update(original_active)
    active, edges, managed, profile = resolve_route(definition, nodes, inactive, project_model=source["model"],
                                                      configured_rows=source["assignments"] if definition.configuration_only else None)
    if not active and (not definition.configuration_only or not (definition.edges or definition.free)):
        fail("当前产品路线没有启用任何工序")
    stations = source["stations"]
    rank = {station: index for index, station in enumerate(stations)}
    resources = {row["code"]: row["resource_type"] for row in source["resources"]}
    pending = set()
    placement_issues = []
    for key in active:
        row = nodes[key]
        if allow_pending and key in definition.additions and (row["station"] is None or row["resource"] is None):
            pending.add(key)
            continue
        if row["station"] not in rank or row["resource"] not in resources:
            placement_issues.append(f'{row["code"]} 须选择有效工位及执行资源')
            continue
        free_rule = definition.free.get(key)
        expected = free_rule.time_kind if free_rule and free_rule.confirmed else None
        if not expected and (key not in original_active or original_active[key]["resource"] != row["resource"]):
            expected = row.get("legacy_resource_type")
        if expected in {"OPERATOR", "MACHINE"} and expected != resources[row["resource"]]:
            placement_issues.append(f'{row["code"]} 的时间类型与所选执行资源不一致')
    if placement_issues and not allow_pending:
        fail("；".join(placement_issues))
    known_stations = set(stations) | source.get("station_layout", {}).keys()
    for key, rule in definition.free.items():
        if set(rule.stations) - known_stations:
            fail(f'{nodes[key]["code"]} 的允许工位不存在')
    source_by_id = {row["id"]: route_key(row) for row in source["assignments"]}
    previous_edges = all_edges(prior, source["assignments"], route_only=True)
    base_edges = {tuple(edge) for edge in prior.get("base_edges", []) if set(edge) <= nodes.keys()}
    policy = source.get("balance") or {}
    projected = route_parents(prior, source["assignments"], route_only=True)
    policy = {**policy, "operations": {
        key: {**rule, "predecessors": sorted(independent_rule_parents(rule, projected[int(key)]))}
        for key, rule in policy.get("operations", {}).items()
    }}
    for child, parents in local_predecessors(source["assignments"]).items():
        for parent in set(parents) - set(policy.get("generated_predecessors", {}).get(str(child), [])):
            edge = (source_by_id[parent], source_by_id[child])
            if edge not in previous_edges:
                base_edges.add(edge)
    for child, parents in policy.get("project_predecessors", {}).items():
        if int(child) in source_by_id:
            base_edges.update((source_by_id[parent], source_by_id[int(child)]) for parent in parents if parent in source_by_id)
    bypassed = nodes.keys() - active if definition.configuration_only else definition.excluded
    bridged = bypass_nodes(base_edges, bypassed) - base_edges
    edges = sorted(set(edges) | {(a, b) for a, b in bridged if a in active and b in active})
    combined = sorted(set(edges) | {(a, b) for a, b in base_edges if a in active and b in active}
                      | {(source_by_id[parent], source_by_id[int(child)]) for child, rule in policy.get("operations", {}).items()
                         if int(child) in source_by_id and source_by_id[int(child)] in active
                         for parent in rule["predecessors"] if parent in source_by_id and source_by_id[parent] in active})
    sequence = topology(sorted(active, key=lambda key: (nodes[key]["sequence"], key)), combined)
    if not pending and not placement_issues:
        sequence.sort(key=lambda key: rank[nodes[key]["station"]])
    rows = [{**nodes[key], "route_key": key, "seconds": Decimal(nodes[key]["seconds"]), "sequence": i, "predecessors": None,
             "id": nodes[key].get("id") if key in source_by_id.values() else None}
            for i, key in enumerate(sequence, 1)]
    if not pending and not placement_issues:
        placement_issues = validate_positions(rows, stations, combined)
        placement_issues.extend(free_constraints(rows, source, {key: value.model_dump(mode="json") for key, value in definition.free.items()}, resources))
    if placement_issues and not allow_pending:
        fail("；".join(placement_issues))
    if pending or placement_issues:
        inactive_nodes = sorted(set(nodes) - active)
        return rows, {"edges": edges, "inactive": inactive_nodes, "placement_issues": placement_issues}, None, profile
    saved_rules = dict(prior.get("inactive_policy", {}))
    for key, rule in policy.get("operations", {}).items():
        identity = source_by_id.get(int(key))
        if identity:
            saved_rules[identity] = {**rule, "predecessors": [
                source_by_id[parent] for parent in rule["predecessors"] if parent in source_by_id
            ]}
    route = dict(definition=definition.model_dump(mode="json"), edges=edges,
                 inactive_policy={key: rule for key, rule in saved_rules.items() if key in nodes and key not in active},
                 base_edges=sorted(base_edges), managed_active=sorted(managed & active),
                 inactive={key: {**row, "route_key": key} for key, row in nodes.items() if key not in active})
    if definition.configuration_only:
        route["nodes"] = nodes
    errors = {}
    route_schedule(rows, stations, route, errors, edges=combined)
    serial = serial_stations_for({"serial_stations": [], **source}, stations, resources, rows)
    result = calculate(stations, resources, rows, Decimal(source["target_ct"]), errors, serial_stations=serial)
    if result["errors"]:
        fail("；".join(error for errors in result["errors"].values() for error in errors))
    return rows, route, result, profile


def source_project(db, key, revision=None):
    project = get_or_404(db, Project, key, "项目")
    if revision is not None and (project.archived or project.revision != revision):
        fail("项目版本已更新或已归档，请刷新后重试", 409)
    return project, saved_configuration(db, project)


@router.get("")
def route_view(key: int, db: Session = Depends(get_db)):
    project, source = source_project(db, key)
    route = source.get("process_route", {})
    nodes = nodes_for(source)
    active = {route_key(row) for row in source["assignments"]}
    kinds = {item["code"]: item["resource_type"] for item in source["resources"]}
    constraints = (source.get("balance") or {}).get("operations", {})
    drafts = db.scalars(select(ProcessRouteDraft).filter_by(project_id=key).order_by(ProcessRouteDraft.created_at.desc()))
    return exact_json(dict(revision=project.revision, has_published_route=bool(route),
                           definition=current_route_definition(source),
                           nodes=[{**row, "key": card, "active": card in active, "resource_type": kinds.get(row["resource"]),
                                  "constraint": constraints.get(str(row.get("id"))) if card in active else None}
                                  for card, row in nodes.items()], active_edges=sorted(all_edges(route, source["assignments"], route_only=True)),
                           builtin_preset=builtin_preset(db, source),
                           drafts=[fields(draft, DRAFT_FIELDS) for draft in drafts]))


@router.post("/drafts", status_code=201)
def route_draft(key: int, body: RouteDraftInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    _, source = source_project(db, key, body.revision)
    return save_draft(db, key, body.revision, source, body.definition, user.username, allow_pending=True)


def save_draft(db, key, revision, source, definition, modifier, *, allow_pending=False):
    rows, route, result, _ = compile_route(db, source, definition, allow_pending=allow_pending)
    pending = [row["route_key"] for row in rows if row["station"] is None or row["resource"] is None]
    preview = exact_json(dict(result=result, assignments=rows, inactive=list(route["inactive"]), edges=route["edges"],
                             pending_assignments=pending, placement_issues=route.get("placement_issues", [])))
    draft = ProcessRouteDraft(id=uuid4().hex, project_id=key, source_revision=revision,
                              definition=definition.model_dump(mode="json"), preview=preview, modifier=modifier)
    db.add(draft)
    commit(db)
    return fields(draft, DRAFT_FIELDS)


def get_draft(db, key, draft_id):
    draft = db.scalar(select(ProcessRouteDraft).filter_by(id=draft_id, project_id=key))
    if not draft:
        fail("路线草稿不存在", 404)
    return draft


@router.get("/drafts/{draft_id}")
def route_draft_details(key: int, draft_id: str, db: Session = Depends(get_db)):
    return fields(get_draft(db, key, draft_id), DRAFT_FIELDS)


@router.post("/drafts/{draft_id}/assignments", status_code=201)
def assign_route_draft(key: int, draft_id: str, body: RouteDraftAssignments, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project, source = source_project(db, key, body.revision)
    draft = get_draft(db, key, draft_id)
    if draft.applied_revision is not None or draft.source_revision != project.revision:
        fail("路线草稿已应用或来源版本已变化，请重新保存草稿", 409)
    pending = set(draft.preview.get("pending_assignments", ()))
    active = {row["route_key"] for row in draft.preview["assignments"]}
    if not pending <= body.assignments.keys() <= (active & draft.definition["additions"].keys()):
        fail("请为该草稿的全部待分配工序填写工位和执行资源")
    definition = RouteDefinition.model_validate(draft.definition)
    for node, assignment in body.assignments.items():
        definition.additions[node] = definition.additions[node].model_copy(update=assignment.model_dump())
    return save_draft(db, key, body.revision, source, definition, user.username)


@router.post("/drafts/{draft_id}/apply")
def apply_route(key: int, draft_id: str, body: ConfirmInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project, source = source_project(db, key, body.revision)
    draft = get_draft(db, key, draft_id)
    if draft.applied_revision is not None or draft.source_revision != project.revision:
        fail("路线草稿已应用或来源版本已变化，请重新保存草稿", 409)
    definition = RouteDefinition.model_validate(draft.definition)
    if draft.preview.get("pending_assignments"):
        fail("请在工艺配置中分配工位与执行资源后再应用路线")
    if draft.preview.get("placement_issues"):
        fail("请在工艺配置中调整工位与执行资源后再应用路线")
    definition.confirmed = body.confirmed
    rows, route, result, profile = compile_route(db, source, definition)
    if exact_json(rows) != draft.preview["assignments"]:
        fail("工序资料已更新，请重新生成路线草稿", 409)
    if profile is not None:
        project.model = profile.model
    project.revision += 1
    db.flush()
    write_graph(db, project, source["stations"], source["resources"], rows, user.username, result, replace=True,
                previous=source, station_layout=source.get("station_layout"), process_route=route)
    draft.applied_revision = project.revision
    commit(db)
    return exact_json(details(db, project))
