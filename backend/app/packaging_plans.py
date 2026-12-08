import json
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import can_access_owned, get_db, require_module
from .common import commit, fail, fields
from .models import PackagingPlan, PackagingPlanVersion, User

router = APIRouter(prefix="/packaging-plans")
Module = Literal["shell", "assembly", "board-box", "rack"]
Db = Annotated[Session, Depends(get_db)]
PkgUser = Annotated[User, Depends(require_module("packaging"))]


class PlanWrite(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=160)
    code: str = Field(default="", max_length=80)
    snapshot: dict

    @model_validator(mode="after")
    def validate_snapshot(self):
        if self.snapshot.get("schemaVersion") != 1 or not isinstance(self.snapshot.get("request"), dict):
            fail("包装方案数据格式不受支持")
        try:
            payload = json.dumps(self.snapshot, ensure_ascii=False, allow_nan=False).encode("utf-8")
        except (ValueError, RecursionError):
            fail("包装方案数据格式不受支持")
        if len(payload) > 20 * 1024 * 1024:
            fail("方案数据超过 20 MB，无法保存", 413)
        return self


class VersionCheck(BaseModel):
    version: int = Field(gt=0)


class PlanUpdate(PlanWrite, VersionCheck):
    pass


class Archive(VersionCheck):
    archived: bool


class Delete(VersionCheck):
    confirmed: Literal[True]


def plan_for(db, module, plan_id, user, expected_version=None):
    plan = db.get(PackagingPlan, plan_id)
    if plan is None or plan.module != module or not can_access_owned(user, plan.owner_username):
        fail("包装方案不存在", 404)
    if expected_version is not None and plan.version != expected_version:
        fail("方案已被其他会话修改，请重新打开后重试", 409)
    return plan


def summary(plan):
    return fields(plan, "id module name code archived revision version updated_at owner_username")


def revision_summary(record):
    return fields(record, "revision name code modifier created_at")


def snapshot_for(db, plan, revision):
    record = db.get(PackagingPlanVersion, (plan.id, revision))
    if record is None:
        fail("保存版本不存在", 404)
    return record


def add_version(db, plan, snapshot, user):
    db.add(PackagingPlanVersion(plan_id=plan.id, revision=plan.revision, name=plan.name,
                                code=plan.code, snapshot=snapshot, modifier=user.username))


@router.get("/{module}")
def list_plans(module: Module, db: Db, user: PkgUser, archived: bool = False):
    stmt = select(PackagingPlan).where(PackagingPlan.module == module, PackagingPlan.archived == archived)
    if user.role != "ADMIN":
        stmt = stmt.where(PackagingPlan.owner_username == user.username)
    plans = db.scalars(stmt.order_by(PackagingPlan.updated_at.desc(), PackagingPlan.id.desc()))
    return {"items": [summary(plan) for plan in plans], "writable": True}


@router.post("/{module}", status_code=201)
def create_plan(module: Module, body: PlanWrite, db: Db, user: PkgUser):
    plan = PackagingPlan(module=module, name=body.name, code=body.code, owner_username=user.username)
    db.add(plan)
    db.flush()
    add_version(db, plan, body.snapshot, user)
    commit(db)
    return summary(plan)


@router.get("/{module}/{plan_id}")
def open_plan(module: Module, plan_id: int, db: Db, user: PkgUser):
    plan = plan_for(db, module, plan_id, user)
    return {**summary(plan), "snapshot": snapshot_for(db, plan, plan.revision).snapshot}


@router.put("/{module}/{plan_id}")
def save_plan(module: Module, plan_id: int, body: PlanUpdate, db: Db, user: PkgUser):
    plan = plan_for(db, module, plan_id, user, body.version)
    if plan.archived:
        fail("请先恢复已归档的方案", 409)
    previous = snapshot_for(db, plan, plan.revision)
    if (body.name, body.code, body.snapshot) != (plan.name, plan.code, previous.snapshot):
        plan.name, plan.code = body.name, body.code
        plan.revision += 1
        db.flush()
        add_version(db, plan, body.snapshot, user)
        commit(db)
    return summary(plan)


@router.get("/{module}/{plan_id}/versions")
def list_versions(module: Module, plan_id: int, db: Db, user: PkgUser):
    plan = plan_for(db, module, plan_id, user)
    # Select metadata only, without loading the potentially large result snapshots.
    columns = [getattr(PackagingPlanVersion, field) for field in ("revision", "name", "code", "modifier", "created_at")]
    revisions = db.execute(select(*columns).where(PackagingPlanVersion.plan_id == plan.id)
                           .order_by(PackagingPlanVersion.revision.desc())).mappings()
    return list(revisions)


@router.get("/{module}/{plan_id}/versions/{revision}")
def open_version(module: Module, plan_id: int, revision: int, db: Db, user: PkgUser):
    plan = plan_for(db, module, plan_id, user)
    record = snapshot_for(db, plan, revision)
    return {"plan": summary(plan), **revision_summary(record), "snapshot": record.snapshot}


@router.put("/{module}/{plan_id}/archive")
def archive_plan(module: Module, plan_id: int, body: Archive, db: Db, user: PkgUser):
    plan = plan_for(db, module, plan_id, user, body.version)
    plan.archived = body.archived
    commit(db)
    return summary(plan)


@router.delete("/{module}/{plan_id}", status_code=204)
def delete_plan(module: Module, plan_id: int, body: Delete, db: Db, user: PkgUser):
    plan = plan_for(db, module, plan_id, user, body.version)
    db.delete(plan)
    commit(db)
    return Response(status_code=204)
