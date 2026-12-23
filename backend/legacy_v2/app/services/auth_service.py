from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.rate_limit import login_limiter
from app.core.security import (
    SCOPE_ADMIN,
    SCOPE_USER,
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.core.timeutil import utcnow
from app.models.admin import AdminUser
from app.models.enums import UserStatus
from app.models.user import User
from app.schemas.auth import (
    AdminLoginIn,
    PasswordChangeIn,
    RegisterIn,
    UserUpdateIn,
    LoginIn,
)
from app.services.audit import log_action


def _expires_in() -> int:
    return settings.access_token_expire_minutes * 60


def _pair_for_user(user: User) -> dict:
    return {
        "access_token": create_access_token(user.id, SCOPE_USER, token_version=user.token_version),
        "refresh_token": create_refresh_token(user.id, SCOPE_USER, token_version=user.token_version),
        "token_type": "bearer",
        "expires_in": _expires_in(),
        "user": user,
    }


def _pair_for_admin(admin: AdminUser) -> dict:
    return {
        "access_token": create_access_token(
            admin.id, SCOPE_ADMIN, role=admin.role, token_version=admin.token_version
        ),
        "refresh_token": create_refresh_token(
            admin.id, SCOPE_ADMIN, role=admin.role, token_version=admin.token_version
        ),
        "token_type": "bearer",
        "expires_in": _expires_in(),
        "admin": admin,
    }


def register_user(db: Session, data: RegisterIn) -> dict:
    email = str(data.email).strip().lower()
    exists = db.scalar(select(User.id).where(User.email == email))
    if exists is not None:
        raise AppError(409, "EMAIL_ALREADY_REGISTERED", "该邮箱已注册，请直接登录")

    nickname = data.nickname or email.split("@", 1)[0][:20] or "星屑"
    user = User(
        email=email,
        password_hash=hash_password(data.password),
        nickname=nickname,
        status=UserStatus.ACTIVE.value,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "EMAIL_ALREADY_REGISTERED", "该邮箱已注册，请直接登录")
    db.refresh(user)
    return _pair_for_user(user)


def login_user(db: Session, data: LoginIn) -> dict:
    email = str(data.email).strip().lower()
    key = f"user:{email}"
    login_limiter.check(key)

    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(data.password, user.password_hash):
        login_limiter.record_failure(key)
        raise AppError(401, "AUTH_INVALID_CREDENTIALS", "邮箱或密码错误")

    login_limiter.reset(key)
    if user.status != UserStatus.ACTIVE.value:
        raise AppError(403, "ACCOUNT_DISABLED", "账号已被禁用，请联系客服")

    user.last_login_at = utcnow()
    db.commit()
    db.refresh(user)
    return _pair_for_user(user)


def refresh_user(db: Session, refresh_token: str) -> dict:
    payload = decode_token(refresh_token, expected_type="refresh")
    if payload.get("scope") != SCOPE_USER:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")
    try:
        user_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")

    user = db.get(User, user_id)
    if user is None or payload.get("ver") != user.token_version:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录状态已失效，请重新登录")
    if user.status != UserStatus.ACTIVE.value:
        raise AppError(403, "ACCOUNT_DISABLED", "账号已被禁用，请联系客服")

    pair = _pair_for_user(user)
    pair.pop("user")
    return pair


def update_user_profile(db: Session, user: User, data: UserUpdateIn) -> User:
    user.nickname = data.nickname
    db.commit()
    db.refresh(user)
    return user


def change_user_password(db: Session, user: User, data: PasswordChangeIn) -> None:
    if not verify_password(data.old_password, user.password_hash):
        raise AppError(401, "AUTH_INVALID_CREDENTIALS", "旧密码不正确")
    user.password_hash = hash_password(data.new_password)
    user.token_version += 1
    db.commit()


def admin_login(db: Session, data: AdminLoginIn, ip: str | None = None) -> dict:
    username = data.username.strip()
    key = f"admin:{username}"
    login_limiter.check(key)

    admin = db.scalar(select(AdminUser).where(AdminUser.username == username))
    if admin is None or not verify_password(data.password, admin.password_hash):
        login_limiter.record_failure(key)
        raise AppError(401, "AUTH_INVALID_CREDENTIALS", "用户名或密码错误")

    login_limiter.reset(key)
    if admin.status != UserStatus.ACTIVE.value:
        raise AppError(403, "ACCOUNT_DISABLED", "账号已被禁用，请联系超级管理员")

    admin.last_login_at = utcnow()
    log_action(db, admin, "auth.login", "admin_user", admin.id, {"username": admin.username}, ip=ip)
    db.commit()
    db.refresh(admin)
    return _pair_for_admin(admin)


def refresh_admin(db: Session, refresh_token: str) -> dict:
    payload = decode_token(refresh_token, expected_type="refresh")
    if payload.get("scope") != SCOPE_ADMIN:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")
    try:
        admin_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")

    admin = db.get(AdminUser, admin_id)
    if admin is None or payload.get("ver") != admin.token_version:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录状态已失效，请重新登录")
    if admin.status != UserStatus.ACTIVE.value:
        raise AppError(403, "ACCOUNT_DISABLED", "账号已被禁用，请联系超级管理员")

    pair = _pair_for_admin(admin)
    pair.pop("admin")
    return pair


def change_admin_password(
    db: Session, admin: AdminUser, data: PasswordChangeIn, ip: str | None = None
) -> None:
    if not verify_password(data.old_password, admin.password_hash):
        raise AppError(401, "AUTH_INVALID_CREDENTIALS", "旧密码不正确")
    admin.password_hash = hash_password(data.new_password)
    admin.token_version += 1
    log_action(db, admin, "auth.password_change", "admin_user", admin.id, {}, ip=ip)
    db.commit()
