from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.security import hash_password
from app.models.admin import AdminUser
from app.models.enums import AdminRole, UserStatus
from app.schemas.admin_ops import (
    AdminAccountCreate,
    AdminAccountUpdate,
    AdminPasswordResetIn,
)
from app.services.audit import log_action

SUPER_ADMIN = AdminRole.SUPER_ADMIN.value
ACTIVE = UserStatus.ACTIVE.value


def _get_account(db: Session, account_id: int) -> AdminUser:
    account = db.get(AdminUser, account_id)
    if account is None:
        raise AppError(404, "NOT_FOUND", "管理员账号不存在")
    return account


def _active_super_admin_count(db: Session, *, exclude_id: int | None = None) -> int:
    stmt = select(func.count(AdminUser.id)).where(
        AdminUser.role == SUPER_ADMIN, AdminUser.status == ACTIVE
    )
    if exclude_id is not None:
        stmt = stmt.where(AdminUser.id != exclude_id)
    return int(db.scalar(stmt) or 0)


def list_accounts(db: Session) -> list[AdminUser]:
    return list(db.scalars(select(AdminUser).order_by(AdminUser.id.asc())).all())


def create_account(
    db: Session, data: AdminAccountCreate, admin: AdminUser, ip: str | None
) -> AdminUser:
    exists = db.scalar(select(AdminUser.id).where(AdminUser.username == data.username))
    if exists is not None:
        raise AppError(409, "ADMIN_USERNAME_EXISTS", "用户名已被使用")

    account = AdminUser(
        username=data.username,
        password_hash=hash_password(data.password),
        display_name=data.display_name,
        role=data.role.value,
        status=data.status.value,
    )
    db.add(account)
    db.flush()
    log_action(
        db,
        admin,
        "admin_account.create",
        "admin_user",
        account.id,
        {
            "username": account.username,
            "display_name": account.display_name,
            "role": account.role,
            "status": account.status,
        },
        ip,
    )
    db.commit()
    db.refresh(account)
    return account


def update_account(
    db: Session,
    account_id: int,
    data: AdminAccountUpdate,
    current: AdminUser,
    ip: str | None,
) -> AdminUser:
    account = _get_account(db, account_id)
    payload: dict[str, Any] = data.model_dump(exclude_unset=True)
    if "role" in payload:
        payload["role"] = payload["role"].value
    if "status" in payload:
        payload["status"] = payload["status"].value

    new_role = payload.get("role", account.role)
    new_status = payload.get("status", account.status)

    # 不能修改自己的角色 / 状态（显示名可改）
    if account.id == current.id:
        if new_role != account.role:
            raise AppError(409, "CANNOT_MODIFY_SELF", "不能修改自己的角色")
        if new_status != account.status:
            raise AppError(409, "CANNOT_MODIFY_SELF", "不能修改自己的启用状态")

    # 不能使启用中的超级管理员数量归零
    was_active_super = account.role == SUPER_ADMIN and account.status == ACTIVE
    will_active_super = new_role == SUPER_ADMIN and new_status == ACTIVE
    if was_active_super and not will_active_super:
        if _active_super_admin_count(db, exclude_id=account.id) == 0:
            raise AppError(409, "LAST_SUPER_ADMIN", "系统必须保留至少一个启用的超级管理员")

    before = {
        "display_name": account.display_name,
        "role": account.role,
        "status": account.status,
    }
    after = {**before, **payload}
    changes = {
        key: {"from": old, "to": after[key]} for key, old in before.items() if after[key] != old
    }
    if not changes:
        return account
    for key, value in after.items():
        setattr(account, key, value)
    log_action(db, current, "admin_account.update", "admin_user", account.id, changes, ip)
    db.commit()
    db.refresh(account)
    return account


def reset_account_password(
    db: Session,
    account_id: int,
    data: AdminPasswordResetIn,
    current: AdminUser,
    ip: str | None,
) -> None:
    account = _get_account(db, account_id)
    account.password_hash = hash_password(data.new_password)
    account.token_version += 1
    log_action(
        db,
        current,
        "admin_account.password_reset",
        "admin_user",
        account.id,
        {"username": account.username},
        ip,
    )
    db.commit()
