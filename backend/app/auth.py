import hashlib
import os
import secrets
from time import time

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .common import commit, fail
from .models import DEFAULT_USER_MODULES, LoginSession, Project, User
from .schemas import Credentials, PasswordChangeInput, UserCreateInput, UserUpdateInput

router = APIRouter(prefix="/auth")
COOKIE = "fuel_time_session"
LIFETIME = 12 * 3600
MIN_PASSWORD_LENGTH = 6
ALL_MODULES = tuple(DEFAULT_USER_MODULES)
MODULE_LABELS = {
    "standard-time": "标准工时与产线优化",
    "packaging": "包装方案设计",
    "training": "工业化培训",
    "quotation": "报价",
}
password_hasher = PasswordHasher()
dummy_hash = password_hasher.hash(secrets.token_urlsafe(32))


def get_db(request: Request):
    with Session(request.app.state.engine, expire_on_commit=False) as db:
        yield db


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def normalize_modules(modules, role="READER") -> list[str]:
    if role == "ADMIN":
        return list(ALL_MODULES)
    if modules is None:
        return ["standard-time", "packaging"]
    allowed = [item for item in ALL_MODULES if item in set(modules)]
    return allowed


def effective_modules(user: User) -> list[str]:
    if user.role == "ADMIN":
        return list(ALL_MODULES)
    if user.modules is None:
        return list(ALL_MODULES)
    return [item for item in ALL_MODULES if item in set(user.modules)]


def current_user(request: Request, db: Session = Depends(get_db)):
    if not request.app.state.require_login:
        return User(username="本地工作区", role="ADMIN", active=True, modules=list(ALL_MODULES))
    token = request.cookies.get(COOKIE)
    login = db.get(LoginSession, token_hash(token)) if token else None
    user = db.get(User, login.user_id) if login and login.expires_at > time() else None
    if not user or not user.active:
        fail("请先登录", 401)
    return user


def admin(user: User = Depends(current_user)):
    if user.role != "ADMIN":
        fail("仅管理员可以执行此操作", 403)
    return user


def require_module(module: str):
    def check(user: User = Depends(current_user)):
        if module not in effective_modules(user):
            label = MODULE_LABELS.get(module, module)
            fail(f"当前账号无权访问「{label}」模块", 403)
        return user
    return check


def can_access_owned(user: User, owner_username: str | None) -> bool:
    return user.role == "ADMIN" or owner_username == user.username


def owned_project(db: Session, key: int, user: User, label: str = "项目", *, for_update: bool = False) -> Project:
    stmt = select(Project).where(Project.id == key)
    if for_update:
        stmt = stmt.with_for_update()
    project = db.scalar(stmt)
    if project is None or not can_access_owned(user, project.owner_username):
        fail(f"{label}不存在", 404)
    return project


def require_project_access(key: int, db: Session = Depends(get_db), user: User = Depends(require_module("standard-time"))):
    return owned_project(db, key, user)


def user_info(user: User):
    return {"username": user.username, "role": user.role, "modules": effective_modules(user)}


def put_user(engine, username, password, role, *, create_only=False, modules=None):
    username = username.strip()
    if not 1 <= len(username) <= 80 or not MIN_PASSWORD_LENGTH <= len(password) <= 256 or role not in {"ADMIN", "READER"}:
        raise ValueError(f"账号长度须为 1–80，密码须为 {MIN_PASSWORD_LENGTH}–256 个字符，角色须为 ADMIN 或 READER")
    resolved_modules = normalize_modules(modules, role) if modules is not None else list(ALL_MODULES)
    with Session(engine) as db:
        user = db.scalar(select(User).where(User.username == username))
        if user is None:
            db.add(User(
                username=username,
                password_hash=password_hasher.hash(password),
                password_plain=password,
                role=role,
                active=True,
                modules=resolved_modules,
            ))
        elif not create_only:
            user.password_hash = password_hasher.hash(password)
            user.password_plain = password
            user.role = role
            user.active = True
            if modules is not None or role == "ADMIN":
                user.modules = resolved_modules
            db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
        db.commit()


@router.post("/login")
def login(body: Credentials, request: Request, response: Response, db: Session = Depends(get_db)):
    if not request.app.state.require_login:
        fail("当前工作区无需登录", 404)
    user = db.scalar(select(User).where(User.username == body.username))
    try:
        password_hasher.verify(user.password_hash if user else dummy_hash, body.password)
    except VerificationError:
        fail("账号或密码错误", 401)
    if user is None or not user.active:
        fail("账号或密码错误", 401)
    token = secrets.token_urlsafe(32)
    now = int(time())
    db.execute(delete(LoginSession).where(LoginSession.expires_at <= now))
    previous = request.cookies.get(COOKIE)
    if previous:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(previous)))
    db.add(LoginSession(token_hash=token_hash(token), user_id=user.id, expires_at=now + LIFETIME))
    commit(db)
    response.set_cookie(
        COOKIE, token, max_age=LIFETIME, httponly=True, samesite="strict",
        secure=os.getenv("COOKIE_SECURE", "false").lower() == "true",
    )
    return user_info(user)


@router.get("/me")
def me(request: Request, user: User = Depends(current_user)):
    return {**user_info(user), "login_required": request.app.state.require_login}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get(COOKIE)
    if token:
        db.execute(delete(LoginSession).where(LoginSession.token_hash == token_hash(token)))
        commit(db)
    response.delete_cookie(COOKIE)
    return {"ok": True}


def managed_user_info(user: User):
    return {
        "id": user.id,
        "username": user.username,
        "role": user.role,
        "active": user.active,
        "modules": effective_modules(user),
        "password": user.password_plain or "",
    }


def active_admin_count(db: Session) -> int:
    return len(db.scalars(select(User.id).where(User.active.is_(True), User.role == "ADMIN")).all())


@router.get("/users")
def list_users(db: Session = Depends(get_db), _: User = Depends(admin)):
    users = db.scalars(select(User).order_by(User.id.asc())).all()
    return [managed_user_info(item) for item in users]


@router.post("/users", status_code=201)
def create_user(body: UserCreateInput, db: Session = Depends(get_db), _: User = Depends(admin)):
    existing = db.scalar(select(User).where(User.username == body.username))
    if existing is not None:
        fail("该账号已存在", 409)
    user = User(
        username=body.username,
        password_hash=password_hasher.hash(body.password),
        password_plain=body.password,
        role=body.role,
        active=True,
        modules=normalize_modules(body.modules, body.role),
    )
    db.add(user)
    commit(db)
    return managed_user_info(user)


@router.put("/users/{user_id}")
def update_user(user_id: int, body: UserUpdateInput, db: Session = Depends(get_db), operator: User = Depends(admin)):
    target = db.get(User, user_id)
    if target is None:
        fail("账号不存在", 404)
    is_self = operator.id is not None and target.id == operator.id
    next_role = body.role if body.role is not None else target.role
    next_active = body.active if body.active is not None else target.active
    if is_self and (not next_active or next_role != "ADMIN"):
        fail("不能停用当前登录的管理员或取消自身管理员权限", 409)
    removing_admin = target.active and target.role == "ADMIN" and (not next_active or next_role != "ADMIN")
    if removing_admin and active_admin_count(db) <= 1:
        fail("系统至少需要保留一个启用中的管理员账号", 409)
    revoke_sessions = False
    if body.role is not None and body.role != target.role:
        target.role = body.role
        if body.role == "ADMIN":
            target.modules = list(ALL_MODULES)
        revoke_sessions = True
    if body.modules is not None:
        target.modules = normalize_modules(body.modules, next_role)
    if body.active is not None and body.active != target.active:
        target.active = body.active
        revoke_sessions = True
    if body.password is not None:
        target.password_hash = password_hasher.hash(body.password)
        target.password_plain = body.password
        revoke_sessions = True
    if revoke_sessions:
        db.execute(delete(LoginSession).where(LoginSession.user_id == target.id))
    commit(db)
    return managed_user_info(target)


@router.delete("/users/{user_id}", status_code=204)
def delete_user(user_id: int, db: Session = Depends(get_db), operator: User = Depends(admin)):
    target = db.get(User, user_id)
    if target is None:
        fail("账号不存在", 404)
    if operator.id is not None and target.id == operator.id:
        fail("不能删除当前登录的管理员账号", 409)
    if target.active and target.role == "ADMIN" and active_admin_count(db) <= 1:
        fail("系统至少需要保留一个启用中的管理员账号", 409)
    db.delete(target)
    commit(db)
    return Response(status_code=204)


@router.post("/password")
def change_own_password(body: PasswordChangeInput, request: Request, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not request.app.state.require_login or user.id is None:
        fail("当前工作区无需登录", 404)
    account = db.get(User, user.id)
    if account is None or not account.active:
        fail("请先登录", 401)
    try:
        password_hasher.verify(account.password_hash, body.current_password)
    except VerificationError:
        fail("当前密码不正确", 400)
    account.password_hash = password_hasher.hash(body.new_password)
    account.password_plain = body.new_password
    current_token = request.cookies.get(COOKIE)
    if current_token:
        db.execute(delete(LoginSession).where(
            LoginSession.user_id == account.id,
            LoginSession.token_hash != token_hash(current_token),
        ))
    commit(db)
    return {"ok": True}
