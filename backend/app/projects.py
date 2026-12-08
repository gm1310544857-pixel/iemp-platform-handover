from hashlib import sha256
import json
from decimal import Decimal
from uuid import uuid4

from fastapi import APIRouter, Depends
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .auth import get_db, owned_project, require_module
from .balance_policy import reconcile_policy, remap_policy, serial_stations_for
from .common import commit, fail, fields, get_or_404
from .cycle import MODEL_VERSION, calculate, with_current_walking_estimate, with_station_balance
from .models import Assignment, Category, Operation, OptimizationRun, Project, ProjectOperationReference, ProjectVersion, Resource, Station, timestamp
from .process_route import bind_configured_route_nodes, configuration_route, free_constraints, route_parents, route_schedule
from .schemas import ArchiveInput, CloneInput, PreviewInput, ProjectDeleteInput, ProjectMetadataInput, ProjectSave
from .station_numbering import numbered_configuration, numbered_result

ST_USER = require_module("standard-time")
router = APIRouter(prefix="/projects", dependencies=[Depends(ST_USER)])
PROJECT_FIELDS = "id code name model target_ct remark archived revision created_at updated_at source_project_id owner_username"
SNAPSHOT_FIELDS = "operation_id code name category seconds operation_version legacy_resource_type"
ASSIGNMENT_FIELDS = f"station resource sequence predecessors phases route_key {SNAPSHOT_FIELDS}"
KEEP_ROUTE = object()
KEEP_PERIODIC = object()
RESULT_FIELDS = "ct uph line_balance operator_count bottleneck_stations bottleneck_operators bottleneck_machines message"

def exact_json(value):
    return jsonable_encoder(value, custom_encoder={Decimal: str})

def graph(db, project):
    records = list(db.scalars(select(Station).filter_by(project_id=project.id)
                              .order_by(Station.sort_order, Station.code)))
    stations = [station.code for station in records if station.active]
    layout = {station.code: {**fields(station, "name physical_location active"), **station.layout}
              for station in records if not station.active or station.name or station.physical_location or station.layout}
    resources = [fields(item, "code resource_type") for item in db.scalars(
        select(Resource).filter_by(project_id=project.id).order_by(Resource.sort_order))]
    assignments = [fields(row, f"id {ASSIGNMENT_FIELDS}") for row in db.scalars(
        select(Assignment).filter_by(project_id=project.id).order_by(Assignment.sequence))]
    for row in assignments:
        if row["route_key"] is None:
            row.pop("route_key")
        if not row["phases"]:
            row.pop("phases")
    return dict(stations=stations, resources=resources, assignments=assignments, **({"station_layout": layout} if layout else {}))

def stored_version(db, project):
    return db.scalar(select(ProjectVersion).filter_by(project_id=project.id, revision=project.revision))

def details(db, project):
    version = stored_version(db, project)
    result = current_calculation(db, version)
    return {**numbered_configuration(version.configuration), "source_project_id": project.source_project_id,
            "result": numbered_result(result)}


def current_calculation(db, version):
    config = version.configuration
    result = with_current_walking_estimate(version.result, config)
    if result is not version.result and version.result.get("periodic_validated"):
        from .balance_templates import optimization_snapshot
        from .periodic_balance import refresh_periodic_result

        result = refresh_periodic_result(optimization_snapshot(db, config), result)
    return with_station_balance(result, config)

def with_legacy_types(db, project, configuration):
    rows = configuration["assignments"]
    if all("legacy_resource_type" in row for row in rows):
        return configuration
    live = {(key, operation, version): kind for key, operation, version, kind in db.execute(
        select(Assignment.id, Assignment.operation_id, Assignment.operation_version, Assignment.legacy_resource_type)
        .where(Assignment.project_id == project.id)
    )}
    return {**configuration, "assignments": [
        {**row, "legacy_resource_type": row.get("legacy_resource_type") or row.get("resource_type")
         or live.get((row["id"], row["operation_id"], row["operation_version"]), "UNSPECIFIED")} for row in rows
    ]}


def saved_configuration(db, project):
    return with_legacy_types(db, project, stored_version(db, project).configuration)


def saved_assignments(db, project):
    rows = saved_configuration(db, project)["assignments"]
    return [{**row, "seconds": Decimal(row["seconds"])} for row in rows]

def snapshot(op, category):
    return {"operation_id": op.id, **fields(op, "code name seconds"),
            "category": category.code, "operation_version": op.version,
            "legacy_resource_type": op.legacy_resource_type}

def catalog_for(db, ids):
    if not ids:
        return {}
    rows = db.execute(select(Operation, Category).join(Category, Category.id == Operation.category_id)
                      .where(Operation.id.in_(ids)))
    return {op.id: (op, category) for op, category in rows}

def resolve(db, body, existing, previous=None):
    old = {row["id"]: row for row in existing}
    ids = {row.operation_id for row in body.assignments if row.operation_id is not None}
    catalog = catalog_for(db, ids)
    station_codes = set(body.stations)
    resources = {item.code: item.resource_type for item in body.resources}
    rows, errors, warnings = [], {}, {}
    seen_ids = set()
    if len(station_codes) != len(body.stations):
        errors["configuration"] = ["工位编号不能重复"]
    if len(resources) != len(body.resources):
        errors.setdefault("configuration", []).append("资源编号不能重复")
    for sequence, row in enumerate(body.assignments, 1):
        entry = dict(station=row.station, resource=row.resource, sequence=sequence, seconds=None,
                     predecessors=row.predecessors)
        row_errors, row_warnings = [], []
        original = old.get(row.id if row.id is not None else row.copy_from_id)
        pair = catalog.get(row.operation_id)
        if row.station not in station_codes:
            row_errors.append("请选择有效工位")
        if row.resource not in resources:
            row_errors.append("请选择有效资源")
        if row.id is not None and original is None:
            row_errors.append("该工序行已被修改或不属于本项目，请刷新后重试")
        if row.copy_from_id is not None and (
            row.id is not None or original is None or original["operation_id"] != row.operation_id
        ):
            row_errors.append("复制来源工序无效或不属于本项目，请重新复制")
        if not pair:
            row_errors.append("请选择存在的工序")
        else:
            op, category = pair
            available = op.active and category.active
            if original and row.operation_id == original["operation_id"]:
                entry.update({key: original.get(key) for key in SNAPSHOT_FIELDS.split()})
                entry.update(id=row.id if row.id not in seen_ids else None, legacy_resource_type=original.get("legacy_resource_type")
                             or original.get("resource_type") or "UNSPECIFIED")
                if entry["id"] is not None and original.get("route_key"):
                    entry["route_key"] = original["route_key"]
                if original.get("phases"):
                    if (row.station, row.resource) != (original["station"], original["resource"]):
                        row_errors.append("组合工时工序的工位和资源须通过布局设置调整")
                    entry["phases"] = original["phases"]
                if not available:
                    row_warnings.append("工序或类别已停用，沿用项目快照")
            elif not available:
                row_errors.append("该工序或类别已停用")
            elif row.operation_version is not None and row.operation_version != op.version:
                row_errors.append("基础工时已更新，请重新选择工序")
            else:
                entry.update(snapshot(op, category))
        if row_errors:
            errors[sequence] = row_errors
        if row_warnings:
            warnings[sequence] = row_warnings
        if row.id is not None:
            seen_ids.add(row.id)
        rows.append(entry)
    route = previous.get("process_route") if previous else None
    if route:
        current_route = configuration_route(route, existing)
        if not errors:
            bind_configured_route_nodes(current_route, rows)
        old_parents = route_parents(route, existing, route_only=True)
        ids_by_sequence = {row["sequence"]: row.get("id") for row in rows}
        for row in rows:
            if row.get("predecessors"):
                row["predecessors"] = [index for index in row["predecessors"]
                                       if ids_by_sequence.get(index) not in old_parents[row.get("id")]]
        faults = free_constraints(rows, previous, route["definition"]["free"], resources)
        if faults:
            errors.setdefault("configuration", []).extend(faults)
        if not errors:
            route_schedule(rows, body.stations, current_route, errors)
    result = calculate(body.stations, resources, rows, body.target_ct, errors,
                       serial_stations=serial_stations_for(previous, body.stations, resources, rows))
    result["warnings"] = warnings
    return rows, result

def write_graph(db, project, stations, resources, rows, modifier, result=None, *,
                replace=False, balance=None, previous=None, station_layout=None, restore_layout=False,
                process_route=KEEP_ROUTE, periodic=KEEP_PERIODIC, verified_periodic=False):
    existing_stations = {row.code: row for row in db.scalars(select(Station).filter_by(project_id=project.id))} if replace else {}
    existing_resources = {row.code: row for row in db.scalars(select(Resource).filter_by(project_id=project.id))} if replace else {}
    existing_rows = {row.id: row for row in db.scalars(select(Assignment).filter_by(project_id=project.id))} if replace else {}
    layout = station_layout or {}
    station_codes = list(dict.fromkeys([*stations, *layout]))
    if restore_layout:
        for code, station in existing_stations.items():
            if code not in layout:
                station.name = ""
                station.physical_location = ""
                station.layout = {}
    for index, code in enumerate(station_codes):
        station = existing_stations.pop(code, None)
        if station is None:
            station = Station(project_id=project.id, code=code)
            db.add(station)
        station.sort_order = index
        station.active = code in stations
        if code in layout:
            data = layout[code]
            station.name = data.get("name", "")
            station.physical_location = data.get("physical_location", "")
            station.layout = {key: data[key] for key in ("order", "operators", "machines", "capabilities") if key in data}
    for station in existing_stations.values():
        station.active = False
    for index, item in enumerate(resources):
        resource = existing_resources.pop(item["code"], None)
        if resource is None:
            db.add(Resource(project_id=project.id, code=item["code"], resource_type=item["resource_type"], sort_order=index))
        else:
            resource.sort_order = index
            resource.resource_type = item["resource_type"]
    db.flush()
    preserve_keys = isinstance(process_route, dict) or bool(previous and previous.get("process_route"))
    for row in rows:
        values = {key: row.get(key) for key in ASSIGNMENT_FIELDS.split()}
        if preserve_keys and not values["route_key"]:
            values["route_key"] = "o:" + uuid4().hex
        values["legacy_resource_type"] = row.get("legacy_resource_type") or row.get("resource_type") or "UNSPECIFIED"
        assignment = existing_rows.get(row.get("id"))
        if assignment is not None and assignment.operation_id == row["operation_id"]:
            existing_rows.pop(assignment.id)
            for key, value in values.items():
                setattr(assignment, key, value)
        else:
            db.add(Assignment(project_id=project.id, **values))
    db.flush()
    for row in existing_rows.values():
        db.delete(row)
    db.flush()
    for row in existing_resources.values():
        db.delete(row)
    reference_ids = {row["operation_id"] for row in rows}
    if replace and reference_ids:
        reference_ids.difference_update(db.scalars(select(ProjectOperationReference.operation_id)
                              .where(ProjectOperationReference.project_id == project.id)))
    db.add_all(ProjectOperationReference(project_id=project.id, operation_id=key) for key in reference_ids)
    db.flush()
    if result is None:
        kinds = {item["code"]: item["resource_type"] for item in resources}
        result = calculate(stations, kinds, rows, project.target_ct)
    config = graph(db, project)
    if isinstance(process_route, dict) or process_route is KEEP_ROUTE and previous and previous.get("process_route"):
        config["process_route"] = process_route if isinstance(process_route, dict) else previous["process_route"]
    if balance is not None:
        balance = remap_policy(balance, rows, config["assignments"])
    elif previous:
        balance = reconcile_policy(previous, config)
    if previous and isinstance(process_route, dict):
        inactive_rules = previous.get("process_route", {}).get("inactive_policy", {})
        current_keys = {row["route_key"]: row["id"] for row in config["assignments"] if row.get("route_key")}
        restored = {str(current_keys[key]): {**rule, "predecessors": [
            current_keys[parent] for parent in rule["predecessors"] if parent in current_keys
        ]} for key, rule in inactive_rules.items() if key in current_keys}
        if restored:
            balance = balance or {"schema_version": 1, "operations": {}, "resources": {}, "parallel_stations": []}
            balance["operations"].update(restored)
    record_version(db, project, result, modifier, balance=balance, config=config, process_route=process_route,
                   periodic=periodic, verified_periodic=verified_periodic)


def record_version(db, project, result, modifier, *, balance=None, config=None, process_route=KEEP_ROUTE,
                   periodic=KEEP_PERIODIC, verified_periodic=False):
    if config is None:
        config = graph(db, project)
    if process_route is KEEP_ROUTE or periodic is KEEP_PERIODIC:
        prior = db.scalar(select(ProjectVersion.configuration).filter_by(project_id=project.id, revision=project.revision - 1))
    if process_route is KEEP_ROUTE:
        process_route = prior.get("process_route") if prior else None
    if periodic is KEEP_PERIODIC:
        periodic = prior.get("periodic") if prior else None
    if process_route is not None:
        config["process_route"] = process_route
    if balance is not None:
        config["balance"] = balance
    config = {**fields(project, PROJECT_FIELDS), **config}
    if periodic is not None:
        from .periodic_balance import periodic_configuration, refresh_periodic_result

        config["periodic"] = periodic_configuration({**config, "periodic": periodic})
        if not verified_periodic:
            from .balance_templates import optimization_snapshot

            if result.get("periodic_validated"):
                kinds = {row["code"]: row["resource_type"] for row in config["resources"]}
                result = calculate(config["stations"], kinds, config["assignments"], project.target_ct)
            result = refresh_periodic_result(optimization_snapshot(db, exact_json(config)), result)
    if "serial_stations" in result:
        config["serial_stations"] = result["serial_stations"]
    db.add(ProjectVersion(
        project_id=project.id, revision=project.revision, modifier=modifier,
        configuration=exact_json(config),
        result=exact_json(result),
    ))

def upgrade_saved_results(engine):
    """Record the current calculation model while retaining the previous result as history."""
    from .periodic_balance import uses_legacy_parallel_capacity

    with Session(engine) as db, db.begin():
        query = select(Project, ProjectVersion).join(
            ProjectVersion, (ProjectVersion.project_id == Project.id) & (ProjectVersion.revision == Project.revision)
        )
        for project, version in list(db.execute(query)):
            if version.result.get("model_version") == MODEL_VERSION and not uses_legacy_parallel_capacity(version.configuration):
                continue
            config = graph(db, project)
            resources = {item["code"]: item["resource_type"] for item in config["resources"]}
            result = calculate(config["stations"], resources, config["assignments"], project.target_ct,
                               serial_stations=version.configuration.get("serial_stations"))
            project.revision += 1
            db.flush()
            record_version(db, project, result, "计算规则升级", balance=version.configuration.get("balance"))

def save(db, body, user, project=None):
    updating = project is not None
    if project and (project.archived or project.revision != body.revision):
        fail("项目已归档或已有更新，请刷新后重试", 409)
    previous = saved_configuration(db, project) if project else None
    existing = previous["assignments"] if previous else []
    existing = [{**row, "seconds": Decimal(row["seconds"])} for row in existing]
    rows, result = resolve(db, body, existing, previous)
    if result["errors"]:
        fail({"message": "请修正项目配置后再保存", "errors": result["errors"]})
    values = body.model_dump(include={"code", "name", "model", "target_ct", "remark"})
    if project:
        for key, value in values.items():
            setattr(project, key, value)
        project.updated_at = timestamp()
        project.revision += 1
    else:
        project = Project(**values, owner_username=user.username)
        db.add(project)
    db.flush()
    route = configuration_route(previous.get("process_route"), existing) if previous else None
    write_graph(db, project, body.stations, [item.model_dump() for item in body.resources],
                rows, user.username, result, replace=updating, previous=previous, process_route=route)
    commit(db)
    return exact_json(details(db, project))

@router.get("")
def list_projects(db: Session = Depends(get_db), user=Depends(ST_USER)):
    query = select(Project, ProjectVersion).join(
        ProjectVersion, (ProjectVersion.project_id == Project.id) & (ProjectVersion.revision == Project.revision)
    )
    if user.role != "ADMIN":
        query = query.where(Project.owner_username == user.username)
    query = query.order_by(Project.updated_at.desc(), Project.id.desc())
    projects = []
    for project, version in db.execute(query):
        result = current_calculation(db, version)
        projects.append({**fields(project, PROJECT_FIELDS), "result": {key: result.get(key) for key in RESULT_FIELDS.split()}})
    return exact_json(projects)

@router.post("", status_code=201)
def create_project(body: ProjectSave, db: Session = Depends(get_db), user=Depends(ST_USER)):
    return save(db, body, user)

@router.post("/preview")
def preview_new(body: PreviewInput, db: Session = Depends(get_db)):
    return exact_json(resolve(db, body, [])[1])

@router.get("/{key}")
def get_project(key: int, db: Session = Depends(get_db), user=Depends(ST_USER)):
    return exact_json(details(db, owned_project(db, key, user, "项目")))

@router.put("/{key}")
def update_project(key: int, body: ProjectSave, db: Session = Depends(get_db), user=Depends(ST_USER)):
    return save(db, body, user, owned_project(db, key, user, "项目"))

@router.delete("/{key}")
def delete_project(key: int, body: ProjectDeleteInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = owned_project(db, key, user, "项目", for_update=True)
    if project.code != body.code or project.revision != body.revision:
        fail("项目已有更新，请刷新后重新确认删除", 409)
    running = db.scalar(select(OptimizationRun.id).where(
        OptimizationRun.project_id == key, OptimizationRun.status == "RUNNING").limit(1))
    if running:
        fail("项目正在求解，请先取消或等待求解完成后再删除", 409)
    # Copies retain their own configurations and version history.
    db.execute(update(Project).where(Project.source_project_id == key).values(source_project_id=None))
    db.delete(project)
    commit(db)
    return {"deleted": key}

@router.put("/{key}/metadata")
def update_metadata(key: int, body: ProjectMetadataInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = owned_project(db, key, user, "项目", for_update=True)
    if project.archived or project.revision != body.revision:
        fail("项目已归档或已有更新，请刷新后重试", 409)
    values = body.model_dump(exclude={"revision"})
    if all(getattr(project, field) == value for field, value in values.items()):
        return exact_json(details(db, project))
    version = stored_version(db, project)
    config = {field: value for field, value in version.configuration.items() if field not in PROJECT_FIELDS.split()}
    result = {**version.result, "target_ct": body.target_ct, "target_uph": Decimal(3600) / body.target_ct}
    if result["ct"] is not None:
        result.update(target_met=Decimal(str(result["ct"])) <= body.target_ct,
                      target_delta=Decimal(str(result["ct"])) - body.target_ct)
    for field, value in values.items():
        setattr(project, field, value)
    project.updated_at = timestamp()
    project.revision += 1
    db.flush()
    record_version(db, project, result, user.username, config=config,
                   balance=config.get("balance"), process_route=config.get("process_route"),
                   periodic=config.get("periodic"), verified_periodic=True)
    commit(db)
    return exact_json(details(db, project))

@router.post("/{key}/preview")
def preview_project(key: int, body: PreviewInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = owned_project(db, key, user, "项目")
    if body.revision is not None and body.revision != project.revision:
        fail("项目已有更新，请刷新后重新配置", 409)
    previous = saved_configuration(db, project)
    rows = [{**row, "seconds": Decimal(row["seconds"])} for row in previous["assignments"]]
    return exact_json(resolve(db, body, rows, previous)[1])

@router.get("/{key}/calculate")
def saved_result(key: int, db: Session = Depends(get_db), user=Depends(ST_USER)):
    return exact_json(current_calculation(db, stored_version(db, owned_project(db, key, user, "项目"))))

@router.put("/{key}/archive")
def archive(key: int, body: ArchiveInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = owned_project(db, key, user, "项目")
    if project.revision != body.revision:
        fail("项目已有更新，请刷新后重试", 409)
    if project.archived != body.archived:
        version = stored_version(db, project)
        project.archived = body.archived
        db.flush()
        record_version(db, project, version.result, user.username, balance=version.configuration.get("balance"))
        commit(db)
    return exact_json(fields(project, PROJECT_FIELDS))

def updates_for(db, project, rows):
    catalog = catalog_for(db, {row["operation_id"] for row in rows})
    changes, available = [], {}
    for row in rows:
        op, category = catalog[row["operation_id"]]
        if op.version == row["operation_version"]:
            continue
        enabled = op.active and category.active
        changes.append(dict(sequence=row["sequence"], code=row["code"], old=row["seconds"],
                            new=op.seconds, delta=op.seconds - row["seconds"], available=enabled,
                            old_version=row["operation_version"], new_version=op.version))
        if enabled:
            available[row["id"]] = snapshot(op, category)
    serialized = exact_json([project.id, project.revision, changes])
    token = sha256(json.dumps(serialized, sort_keys=True).encode()).hexdigest()
    return changes, available, token

@router.get("/{key}/updates")
def project_updates(key: int, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = owned_project(db, key, user, "项目")
    changes, _, token = updates_for(db, project, saved_assignments(db, project))
    return exact_json({"items": changes, "token": token})

@router.post("/{key}/clone", status_code=201)
def clone_project(key: int, body: CloneInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    original = owned_project(db, key, user, "项目")
    config = saved_configuration(db, original)
    rows = [{**row, "seconds": Decimal(row["seconds"])} for row in config["assignments"]]
    if body.update_token:
        _, changes, token = updates_for(db, original, rows)
        if token != body.update_token or not changes:
            fail("可应用的工时已变化，请重新检查基础工时", 409)
        if any(row.get("phases") and row["id"] in changes and row["seconds"] != changes[row["id"]]["seconds"] for row in rows):
            fail("组合工时的标准时间已变化，请先核实阶段拆分")
        for row in rows:
            row.update(changes.get(row["id"], {}))
    balance = config.get("balance")
    if body.update_token and balance:
        new_config = {**config, "assignments": rows}
        balance = reconcile_policy(config, new_config)
    values = fields(original, "model target_ct remark")
    values.update(body.model_dump(include=set(values), exclude_none=True))
    project = Project(code=body.code, name=body.name, source_project_id=key, owner_username=user.username, **values)
    db.add(project)
    db.flush()
    kinds = {item["code"]: item["resource_type"] for item in config["resources"]}
    serial = serial_stations_for(config, config["stations"], kinds, rows)
    result = calculate(config["stations"], kinds, rows, project.target_ct, serial_stations=serial)
    write_graph(db, project, config["stations"], config["resources"], rows, user.username, result, balance=balance,
                station_layout=config.get("station_layout"), process_route=config.get("process_route"), periodic=config.get("periodic"))
    commit(db)
    return exact_json(details(db, project))

@router.get("/{key}/versions")
def versions(key: int, db: Session = Depends(get_db), user=Depends(ST_USER)):
    owned_project(db, key, user, "项目")
    records = db.scalars(select(ProjectVersion).filter_by(project_id=key).order_by(ProjectVersion.revision.desc()))
    return [fields(record, "revision timestamp modifier result") for record in records]

@router.get("/{key}/versions/{revision}")
def version_detail(key: int, revision: int, db: Session = Depends(get_db), user=Depends(ST_USER)):
    owned_project(db, key, user, "项目")
    record = db.scalar(select(ProjectVersion).filter_by(project_id=key, revision=revision))
    if not record:
        fail("项目版本不存在", 404)
    return {**fields(record, "revision timestamp modifier"), "configuration": numbered_configuration(record.configuration),
            "result": numbered_result(with_station_balance(record.result, record.configuration))}

