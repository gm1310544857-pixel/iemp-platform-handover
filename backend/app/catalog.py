from fastapi import APIRouter, Depends, Query
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from .auth import get_db, require_module
from .common import commit, fail, fields, get_or_404
from .models import (Assignment, AuditLog, BalanceTemplate, Category, ConfigurationPlan, Operation,
                     OptimizationRun, ProcessRouteDraft, Project, ProjectOperationReference, ProjectVersion)
from .schemas import CategoryDeleteInput, CategoryInput, OperationDeleteInput, OperationInput

ST_USER = require_module("standard-time")
router = APIRouter(dependencies=[Depends(ST_USER)])
OP_FIELDS = "id category_id code name name_zh seconds remark active version created_at updated_at"
SORT_FIELDS = {field: getattr(Operation, field) for field in ("code", "name", "seconds", "updated_at")}
CATEGORY_ORDER = (Category.sort_order, Category.code)

def category_data(category):
    return fields(category, "id code name sort_order active")

def operation_data(op, category):
    return {**fields(op, OP_FIELDS), "category": category.code, "category_name": category.name,
            "category_active": category.active}

def search_operations(db, q="", category_id=None, status="all", sort="code", direction="asc"):
    query = select(Operation, Category).join(Category, Category.id == Operation.category_id)
    if q.strip():
        query = query.where(or_(*(column.icontains(q.strip(), autoescape=True)
                                  for column in (Operation.code, Operation.name, Operation.name_zh))))
    if category_id is not None:
        query = query.where(Operation.category_id == category_id)
    if status == "active":
        query = query.where(Operation.active.is_(True), Category.active.is_(True))
    elif status == "inactive":
        query = query.where(or_(Operation.active.is_(False), Category.active.is_(False)))
    order = SORT_FIELDS.get(sort, Operation.code)
    return query.order_by(*CATEGORY_ORDER, order.desc() if direction == "desc" else order.asc(), Operation.id)

@router.get("/categories")
def categories(db: Session = Depends(get_db)):
    return [category_data(category) for category in db.scalars(select(Category).order_by(*CATEGORY_ORDER))]

@router.post("/categories", status_code=201)
def create_category(body: CategoryInput, db: Session = Depends(get_db), _=Depends(ST_USER)):
    category = Category(**body.model_dump())
    db.add(category)
    commit(db)
    return category_data(category)

@router.put("/categories/{key}")
def update_category(key: int, body: CategoryInput, db: Session = Depends(get_db), _=Depends(ST_USER)):
    category = get_or_404(db, Category, key, "工序分类")
    if body.code != category.code:
        fail("已建立的分类编码不可修改")
    category.name, category.sort_order, category.active = body.name, body.sort_order, body.active
    commit(db)
    return category_data(category)

def mentions_category(value, key, code):
    if isinstance(value, dict):
        return (value.get("category_id") == key or value.get("category") == code
                or code in (value.get("qualified_categories") or [])
                or code in (value.get("templates") or {})
                or any(mentions_category(child, key, code) for child in value.values()))
    if isinstance(value, list):
        return any(mentions_category(child, key, code) for child in value)
    return False


@router.delete("/categories/{key}")
def delete_category(key: int, body: CategoryDeleteInput, db: Session = Depends(get_db), _=Depends(ST_USER)):
    category = db.scalar(select(Category).where(Category.id == key).with_for_update())
    if category is None:
        fail("工序分类不存在", 404)
    if category_data(category) != {"id": key, **body.model_dump(exclude={"confirmed"})}:
        fail("分类记录已更新，请刷新后重新确认删除", 409)
    if db.scalar(select(Operation.id).where(Operation.category_id == key).limit(1)) is not None:
        fail("该分类下仍有工序，不能删除；请先调整工序所属分类或停用该分类。", 409)
    template = db.get(BalanceTemplate, key)
    if template and template.rules:
        fail("该分类已被历史方案或工艺规则引用，不能删除；请使用停用。", 409)
    for column in (ProjectVersion.configuration, ConfigurationPlan.snapshot, OptimizationRun.snapshot,
                   ProcessRouteDraft.definition, ProcessRouteDraft.preview):
        if any(mentions_category(value, key, category.code) for value in db.scalars(select(column)).yield_per(100)):
            fail("该分类已被历史方案或工艺规则引用，不能删除；请使用停用。", 409)
    db.delete(category)
    commit(db)
    return {"deleted": key}


@router.get("/operations")
def operations(q: str = "", category_id: int | None = None, status: str = "all",
               sort: str = "code", direction: str = "asc", page: int = Query(1, ge=1),
               size: int = Query(50, ge=1, le=200), db: Session = Depends(get_db)):
    query = search_operations(db, q, category_id, status, sort, direction)
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
    rows = db.execute(query.offset((page - 1) * size).limit(size))
    return {"items": [operation_data(op, category) for op, category in rows], "total": total}

@router.get("/operations/selection")
def matching_operation_ids(q: str = "", category_id: int | None = None, status: str = "all",
                           db: Session = Depends(get_db)):
    query = search_operations(db, q, category_id, status).with_only_columns(Operation.id)
    return {"ids": list(db.scalars(query))}

def apply_operation(db, body, modifier, op=None):
    values = body.model_dump(exclude={"reason", "version"})
    if op is None:
        op = Operation(**values)
        db.add(op)
        return op
    for field, value in values.items():
        old = getattr(op, field)
        if old != value:
            db.add(AuditLog(operation_id=op.id, field=field, old_value=str(old),
                            new_value=str(value), modifier=modifier, reason=body.reason))
            setattr(op, field, value)
    return op

@router.post("/operations", status_code=201)
def create_operation(body: OperationInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    category = get_or_404(db, Category, body.category_id, "工序分类")
    if not category.active:
        fail("请为新工序选择启用的类别")
    op = apply_operation(db, body, user.username)
    commit(db)
    return operation_data(op, category)

@router.put("/operations/{key}")
def update_operation(key: int, body: OperationInput, db: Session = Depends(get_db), user=Depends(ST_USER)):
    op = get_or_404(db, Operation, key, "工序")
    if body.version != op.version:
        fail("工时记录已更新，请刷新后再编辑", 409)
    category = get_or_404(db, Category, body.category_id, "工序分类")
    if not category.active and op.category_id != category.id:
        fail("请选择启用的类别")
    apply_operation(db, body, user.username, op)
    commit(db)
    return operation_data(op, category)

@router.get("/operations/{key}/history")
def history(key: int, db: Session = Depends(get_db)):
    get_or_404(db, Operation, key, "工序")
    logs = db.scalars(select(AuditLog).where(AuditLog.operation_id == key).order_by(AuditLog.id.desc()))
    return [fields(log, "id field old_value new_value modifier reason timestamp") for log in logs]

def mentions_operation(value, key):
    if isinstance(value, dict):
        return (value.get("operation_id") == key or key in (value.get("predecessor_operation_ids") or [])
                or any(mentions_operation(child, key) for field, child in value.items() if field != "schedule"))
    if isinstance(value, list):
        return any(mentions_operation(child, key) for child in value)
    return False


def operation_in_use(db, key):
    for model in (Assignment, ProjectOperationReference):
        if db.scalar(select(model.operation_id).where(model.operation_id == key).limit(1)) is not None:
            return True
    # Route choices and older snapshots can exist only in JSON, outside the reference index.
    # Solver output uses assignment IDs in schedules; catalog references come from its input snapshot.
    for column in (ProjectVersion.configuration, ConfigurationPlan.snapshot, OptimizationRun.snapshot,
                   ProcessRouteDraft.definition, ProcessRouteDraft.preview):
        if any(mentions_operation(value, key) for value in db.scalars(select(column)).yield_per(100)):
            return True
    return any(str(key) in rules or mentions_operation(rules, key)
               for rules in db.scalars(select(BalanceTemplate.rules)))


@router.delete("/operations/{key}")
def delete_operation(key: int, body: OperationDeleteInput, db: Session = Depends(get_db), _=Depends(ST_USER)):
    op = db.scalar(select(Operation).where(Operation.id == key).with_for_update())
    if op is None:
        fail("工序不存在", 404)
    if body.code != op.code or body.version != op.version:
        fail("工时记录已更新，请刷新后重新确认删除", 409)
    if operation_in_use(db, key):
        fail("该工序已被项目、历史方案或工艺规则引用，不能删除；请使用停用。", 409)
    db.execute(delete(AuditLog).where(AuditLog.operation_id == key))
    db.delete(op)
    commit(db)
    return {"deleted": key}


@router.get("/operations/{key}/references")
def references(key: int, db: Session = Depends(get_db), user=Depends(ST_USER)):
    get_or_404(db, Operation, key, "工序")
    stmt = select(Project).join(ProjectOperationReference).where(ProjectOperationReference.operation_id == key)
    if user.role != "ADMIN":
        stmt = stmt.where(Project.owner_username == user.username)
    projects = db.scalars(stmt.order_by(Project.code))
    return [fields(project, "id code name archived") for project in projects]

