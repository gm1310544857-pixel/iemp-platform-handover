from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import can_access_owned, get_db, owned_project, require_module
from .balance_schema import ConfirmInput, RevisionInput
from .common import commit, fail, fields, get_or_404
from .cycle import calculate
from .models import ConfigurationPlan, ProjectVersion, timestamp
from .process_route import bind_configured_route_nodes, configuration_route, free_constraints, route_schedule
from .projects import ASSIGNMENT_FIELDS, details, exact_json, saved_configuration, with_legacy_types, write_graph

ST_USER = require_module("standard-time")
router = APIRouter(dependencies=[Depends(ST_USER)])


class SavePlan(RevisionInput):
    project_id: int
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]


def summary(plan):
    snapshot = plan.snapshot
    return {
        **fields(plan, "id name source_project_code source_revision created_at owner_username"),
        "operation_count": len(snapshot["assignments"]),
        "station_count": len(snapshot["stations"]),
        "resource_count": len(snapshot["resources"]),
    }


@router.get("/configuration-plans")
def list_plans(db: Session = Depends(get_db), user=Depends(ST_USER)):
    stmt = select(ConfigurationPlan)
    if user.role != "ADMIN":
        stmt = stmt.where(ConfigurationPlan.owner_username == user.username)
    plans = db.scalars(stmt.order_by(ConfigurationPlan.id.desc()))
    return [summary(plan) for plan in plans]


@router.post("/configuration-plans", status_code=201)
def save_plan(body: SavePlan, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = owned_project(db, body.project_id, user, "项目")
    version = db.scalar(select(ProjectVersion).filter_by(project_id=body.project_id, revision=body.revision))
    if version is None:
        fail("项目版本不存在", 404)
    source = with_legacy_types(db, project, version.configuration)
    if not source["assignments"]:
        fail("请先配置并保存工序，再保存为可复用方案")
    keys = set(ASSIGNMENT_FIELDS.split()) - {"route_key"}
    plan_snapshot = {key: source[key] for key in (
        "stations", "resources", "station_layout", "serial_stations", "periodic",
    ) if key in source}
    plan_snapshot["assignments"] = [
        {key: value for key, value in row.items() if key in keys} for row in source["assignments"]
    ]
    plan = ConfigurationPlan(name=body.name, source_project_code=source["code"],
                             source_revision=body.revision, snapshot=plan_snapshot,
                             owner_username=user.username)
    db.add(plan)
    commit(db)
    return summary(plan)


@router.post("/projects/{key}/configuration-plans/{plan_id}/import")
def import_plan(key: int, plan_id: int, body: ConfirmInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    project = owned_project(db, key, user, "目标项目")
    if project.archived or project.revision != body.revision:
        fail("目标项目已归档或已有更新，请刷新后重试", 409)
    plan = get_or_404(db, ConfigurationPlan, plan_id, "工艺配置方案")
    if not can_access_owned(user, plan.owner_username):
        fail("工艺配置方案不存在", 404)
    snapshot = plan.snapshot
    previous = saved_configuration(db, project)
    rows = [{**row, "seconds": Decimal(str(row["seconds"]))} for row in snapshot["assignments"]]
    stations = snapshot["stations"]
    resources = snapshot["resources"]
    kinds = {item["code"]: item["resource_type"] for item in resources}
    route = configuration_route(previous.get("process_route"), previous["assignments"])
    errors = {}
    if route:
        bind_configured_route_nodes(route, rows)
        route_issues = free_constraints(rows, previous, route["definition"]["free"], kinds)
        if route_issues:
            errors["configuration"] = route_issues
        route_schedule(rows, stations, route, errors)
    result = calculate(stations, kinds, rows, project.target_ct, errors,
                       serial_stations=snapshot.get("serial_stations"))
    if result["errors"]:
        fail("；".join(message for messages in result["errors"].values() for message in messages))
    project.revision += 1
    project.updated_at = timestamp()
    db.flush()
    write_graph(db, project, stations, resources, rows, user.username, result, replace=True,
                previous=previous, process_route=route, restore_layout=True,
                station_layout=snapshot.get("station_layout"), periodic=snapshot.get("periodic"))
    commit(db)
    return exact_json(details(db, project))
