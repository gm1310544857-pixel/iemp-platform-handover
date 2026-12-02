from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError

def fail(message, status=422):
    raise HTTPException(status, message)

def get_or_404(db, model, key, label):
    obj = db.get(model, key)
    if obj is None:
        fail(f"{label}不存在", 404)
    return obj

def commit(db):
    try:
        db.commit()
    except (IntegrityError, StaleDataError):
        db.rollback()
        fail("编号重复或数据已被其他会话修改，请刷新后重试", 409)

def fields(record, names):
    return {name: getattr(record, name) for name in names.split()}

