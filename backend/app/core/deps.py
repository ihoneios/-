from __future__ import annotations

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.security import SCOPE_ADMIN, SCOPE_USER, decode_token
from app.db.session import get_db
from app.models.admin import AdminUser
from app.models.enums import AdminRole, UserStatus
from app.models.user import User

bearer_scheme = HTTPBearer(auto_error=False)


def client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def _resolve_principal(
    credentials: HTTPAuthorizationCredentials | None,
    db: Session,
    *,
    expected_scope: str,
) -> tuple[int, str, int | None, int]:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(401, "AUTH_UNAUTHORIZED", "请先登录")
    payload = decode_token(credentials.credentials, expected_type="access")
    if payload.get("scope") != expected_scope:
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    try:
        subject = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    role = payload.get("role") if expected_scope == SCOPE_ADMIN else None
    ver = payload.get("ver")
    return subject, expected_scope, role if isinstance(role, str) else None, ver if isinstance(ver, int) else -1


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    user_id, _, _, ver = _resolve_principal(credentials, db, expected_scope=SCOPE_USER)
    user = db.get(User, user_id)
    if user is None:
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    if user.token_version != ver:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录状态已失效，请重新登录")
    if user.status != UserStatus.ACTIVE.value:
        raise AppError(403, "ACCOUNT_DISABLED", "账号已被禁用，请联系客服")
    return user


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    """可选前台登录：无令牌 / 令牌无效 / 账号不可用均视为游客（不抛 401）。"""
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    try:
        user_id, _, _, ver = _resolve_principal(credentials, db, expected_scope=SCOPE_USER)
    except AppError:
        return None
    user = db.get(User, user_id)
    if user is None or user.token_version != ver or user.status != UserStatus.ACTIVE.value:
        return None
    return user


def get_current_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> AdminUser:
    admin_id, _, _, ver = _resolve_principal(credentials, db, expected_scope=SCOPE_ADMIN)
    admin = db.get(AdminUser, admin_id)
    if admin is None:
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    if admin.token_version != ver:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录状态已失效，请重新登录")
    if admin.status != UserStatus.ACTIVE.value:
        raise AppError(403, "ACCOUNT_DISABLED", "账号已被禁用，请联系超级管理员")
    return admin


def require_super_admin(admin: AdminUser = Depends(get_current_admin)) -> AdminUser:
    if admin.role != AdminRole.SUPER_ADMIN.value:
        raise AppError(403, "AUTH_FORBIDDEN", "当前账号无权执行该操作")
    return admin
