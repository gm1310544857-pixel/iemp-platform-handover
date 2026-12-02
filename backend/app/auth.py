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
from .models import LoginSession, User
from .schemas import Credentials

router = APIRouter(prefix="/auth")
COOKIE = "fuel_time_session"
LIFETIME = 12 * 3600
password_hasher = PasswordHasher()
dummy_hash = password_hasher.hash(secrets.token_urlsafe(32))

def get_db(request: Request):
    with Session(request.app.state.engine, expire_on_commit=False) as db:
        yield db

def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()

def current_user(request: Request, db: Session = Depends(get_db)):
    if not request.app.state.require_login:
        return User(username="本地工作区", role="ADMIN", active=True)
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

def user_info(user):
    return {"username": user.username, "role": user.role}

def put_user(engine, username, password, role, *, create_only=False):
    username = username.strip()
    if not 1 <= len(username) <= 80 or not 10 <= len(password) <= 256 or role not in {"ADMIN", "READER"}:
        raise ValueError("账号长度须为 1–80，密码须为 10–256 个字符，角色须为 ADMIN 或 READER")
    with Session(engine) as db:
        user = db.scalar(select(User).where(User.username == username))
        if user is None:
            db.add(User(username=username, password_hash=password_hasher.hash(password), role=role))
        elif not create_only:
            user.password_hash = password_hasher.hash(password)
            user.role = role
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

