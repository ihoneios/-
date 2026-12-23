from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.core.rate_limit import login_limiter, register_limiter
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
from app.models.enums import UserRole, UserStatus
from app.models.user import User
from app.schemas.auth import (
    AdminLoginIn,
    LoginIn,
    PasswordChangeIn,
    RegisterIn,
    UserUpdateIn,
)
from app.services.audit import log_action

ADMIN_ROLES = (UserRole.OPERATOR.value, UserRole.SUPER_ADMIN.value)
ACTIVE = UserStatus.ACTIVE.value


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


def _pair_for_admin(admin: User) -> dict:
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


def _ip_key(prefix: str, ip: str | None) -> str | None:
    return f"{prefix}:{ip}" if ip else None


def _check_keys(keys: list[str | None]) -> None:
    for key in keys:
        if key is not None:
            login_limiter.check(key)


def _record_failures(keys: list[str | None]) -> None:
    for key in keys:
        if key is not None:
            login_limiter.record_failure(key)


def _reset_keys(keys: list[str | None]) -> None:
    for key in keys:
        if key is not None:
            login_limiter.reset(key)


def register_user(db: Session, data: RegisterIn, ip: str | None = None) -> dict:
    """U01：买家注册并直接登录；role / status / token_version 固定，不接受请求体传入。"""
    ip_key = _ip_key("register", ip)
    if ip_key is not None:
        register_limiter.check(ip_key)
        register_limiter.record_attempt(ip_key)

    email = str(data.email).strip().lower()
    exists = db.scalar(select(User.id).where(User.email == email))
    if exists is not None:
        raise AppError(409, "EMAIL_ALREADY_REGISTERED", "该邮箱已注册，请直接登录")

    nickname = data.nickname or email.split("@", 1)[0][:20] or "星屑"
    user = User(
        role=UserRole.USER.value,
        email=email,
        password_hash=hash_password(data.password),
        nickname=nickname,
        status=ACTIVE,
        token_version=0,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "EMAIL_ALREADY_REGISTERED", "该邮箱已注册，请直接登录")
    db.refresh(user)
    return _pair_for_user(user)


def login_user(db: Session, data: LoginIn, ip: str | None = None) -> dict:
    """U02：邮箱密码登录；账号 + IP 双维度失败限流。"""
    email = str(data.email).strip().lower()
    keys = [f"user:{email}", _ip_key("ip", ip)]
    _check_keys(keys)

    user = db.scalar(
        select(User).where(User.email == email, User.role == UserRole.USER.value)
    )
    if user is None or not verify_password(data.password, user.password_hash):
        _record_failures(keys)
        raise AppError(401, "AUTH_INVALID_CREDENTIALS", "邮箱或密码错误")

    _reset_keys(keys)
    if user.status != ACTIVE:
        raise AppError(403, "ACCOUNT_DISABLED", "账号已被禁用，请联系客服")

    user.last_login_at = utcnow()
    db.commit()
    db.refresh(user)
    return _pair_for_user(user)


def _resolve_refresh(db: Session, refresh_token: str, *, expected_scope: str) -> User:
    payload = decode_token(refresh_token, expected_type="refresh")
    if payload.get("scope") != expected_scope:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")
    try:
        account_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")

    account = db.get(User, account_id)
    is_admin = expected_scope == SCOPE_ADMIN
    if account is None:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")
    if is_admin and account.role not in ADMIN_ROLES:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")
    if not is_admin and account.role != UserRole.USER.value:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录凭证无效，请重新登录")
    if payload.get("ver") != account.token_version:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录状态已失效，请重新登录")
    disabled_msg = (
        "账号已被禁用，请联系超级管理员" if is_admin else "账号已被禁用，请联系客服"
    )
    if account.status != ACTIVE:
        raise AppError(403, "ACCOUNT_DISABLED", disabled_msg)
    return account


def refresh_user(db: Session, refresh_token: str) -> dict:
    """U03：仅认 scope=user 的 refresh 令牌；不返回 user 字段。"""
    user = _resolve_refresh(db, refresh_token, expected_scope=SCOPE_USER)
    pair = _pair_for_user(user)
    pair.pop("user")
    return pair


def update_user_profile(db: Session, user: User, data: UserUpdateIn) -> User:
    """U05：仅修改昵称。"""
    user.nickname = data.nickname
    db.commit()
    db.refresh(user)
    return user


def change_user_password(db: Session, user: User, data: PasswordChangeIn) -> None:
    """U06：改密后 token_version + 1，旧 access / refresh 全部失效。"""
    if not verify_password(data.old_password, user.password_hash):
        raise AppError(401, "AUTH_INVALID_CREDENTIALS", "旧密码不正确")
    user.password_hash = hash_password(data.new_password)
    user.token_version += 1
    db.commit()


def admin_login(db: Session, data: AdminLoginIn, ip: str | None = None) -> dict:
    """A01：按 username 查 users 中 role ∈ {operator, super_admin} 的账号。"""
    username = data.username.strip()
    keys = [f"admin:{username}", _ip_key("ip", ip)]
    _check_keys(keys)

    admin = db.scalar(
        select(User).where(User.username == username, User.role.in_(ADMIN_ROLES))
    )
    if admin is None or not verify_password(data.password, admin.password_hash):
        _record_failures(keys)
        raise AppError(401, "AUTH_INVALID_CREDENTIALS", "用户名或密码错误")

    _reset_keys(keys)
    if admin.status != ACTIVE:
        raise AppError(403, "ACCOUNT_DISABLED", "账号已被禁用，请联系超级管理员")

    admin.last_login_at = utcnow()
    log_action(
        db, admin, "auth.login", "admin_user", admin.id, {"username": admin.username}, ip=ip
    )
    db.commit()
    db.refresh(admin)
    return _pair_for_admin(admin)


def refresh_admin(db: Session, refresh_token: str) -> dict:
    """A02：仅认 scope=admin 的 refresh 令牌。"""
    admin = _resolve_refresh(db, refresh_token, expected_scope=SCOPE_ADMIN)
    pair = _pair_for_admin(admin)
    pair.pop("admin")
    return pair


def change_admin_password(
    db: Session, admin: User, data: PasswordChangeIn, ip: str | None = None
) -> None:
    """A04：后台改密 + token_version + 1 + 审计。"""
    if not verify_password(data.old_password, admin.password_hash):
        raise AppError(401, "AUTH_INVALID_CREDENTIALS", "旧密码不正确")
    admin.password_hash = hash_password(data.new_password)
    admin.token_version += 1
    log_action(db, admin, "auth.password_change", "admin_user", admin.id, {}, ip=ip)
    db.commit()
