from __future__ import annotations

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.security import SCOPE_ADMIN, SCOPE_USER, decode_token
from app.db.session import get_db
from app.models.enums import UserRole, UserStatus
from app.models.user import User

__all__ = [
    "client_ip",
    "get_db",
    "get_current_user",
    "get_optional_user",
    "get_current_admin",
    "require_super_admin",
]

bearer_scheme = HTTPBearer(auto_error=False)


def client_ip(request: Request) -> str | None:
    """请求来源 IP（审计日志等使用）；无 client 信息时返回 None。"""
    return request.client.host if request.client else None


def _resolve_principal(
    credentials: HTTPAuthorizationCredentials | None,
    db: Session,
    *,
    expected_scope: str,
) -> tuple[int, int]:
    """解析 Bearer access 令牌并校验域 / 类型 / sub。

    返回 (account_id, token_version)；不查库状态、不校验版本（交由各依赖完成，
    以便区分「签名/域无效」与「版本失效/账号禁用」的错误码）。
    """
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(401, "AUTH_UNAUTHORIZED", "请先登录")
    payload = decode_token(credentials.credentials, expected_type="access")
    if payload.get("scope") != expected_scope:
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    try:
        subject = int(payload["sub"])
        version = int(payload.get("ver", 0))
    except (KeyError, TypeError, ValueError):
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    if subject <= 0 or version < 0:
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    return subject, version


def _check_account(
    account: User | None,
    version: int,
    *,
    disabled_message: str,
    require_admin: bool = False,
) -> User:
    if account is None:
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    if require_admin and account.role not in (UserRole.OPERATOR.value, UserRole.SUPER_ADMIN.value):
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    if not require_admin and account.role != UserRole.USER.value:
        raise AppError(401, "AUTH_UNAUTHORIZED", "登录凭证无效，请重新登录")
    if account.token_version != version:
        raise AppError(401, "AUTH_TOKEN_INVALID", "登录状态已失效，请重新登录")
    if account.status != UserStatus.ACTIVE.value:
        raise AppError(403, "ACCOUNT_DISABLED", disabled_message)
    return account


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """前台登录依赖：仅认 scope=user 且 role=user 的账号。"""
    user_id, ver = _resolve_principal(credentials, db, expected_scope=SCOPE_USER)
    user = db.get(User, user_id)
    return _check_account(user, ver, disabled_message="账号已被禁用，请联系客服")


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    """公开接口的可选登录态：无令牌 / 无效 / 禁用一律返回 None，不抛错。"""
    try:
        return get_current_user(credentials, db)
    except AppError:
        return None


def get_current_admin(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """后台登录依赖：仅认 scope=admin 且 role ∈ {operator, super_admin} 的账号。"""
    admin_id, ver = _resolve_principal(credentials, db, expected_scope=SCOPE_ADMIN)
    admin = db.get(User, admin_id)
    return _check_account(
        admin,
        ver,
        disabled_message="账号已被禁用，请联系超级管理员",
        require_admin=True,
    )


def require_super_admin(admin: User = Depends(get_current_admin)) -> User:
    """超管依赖：角色最终以数据库当前值为准（不信令牌中的 role 快照）。"""
    if admin.role != UserRole.SUPER_ADMIN.value:
        raise AppError(403, "AUTH_FORBIDDEN", "当前账号无权执行该操作")
    return admin
