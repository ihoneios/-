from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import ensure_utc
from app.models.admin import AdminAuditLog, AdminUser

# 动作编码 → 中文名称（后台操作日志页下拉与表格映射用）
ACTION_LABELS: dict[str, str] = {
    "auth.login": "后台登录",
    "auth.password_change": "修改本人密码",
    "product.create": "新建商品",
    "product.update": "编辑商品",
    "product.status": "商品上下架",
    "product.delete": "删除商品",
    "sku.stock_adjust": "调整 SKU 库存",
    "category.create": "新增分类",
    "category.update": "修改分类",
    "category.delete": "删除分类",
    "ip.create": "新增 IP",
    "ip.update": "修改 IP",
    "ip.delete": "删除 IP",
    "character.create": "新增角色",
    "character.update": "修改角色",
    "character.delete": "删除角色",
    "tag.create": "新增标签",
    "tag.update": "修改标签",
    "tag.delete": "删除标签",
    "settings.update": "修改站点设置",
    "order.ship": "订单发货",
    "order.refund_approve": "退款通过",
    "order.refund_reject": "退款拒绝",
    "order.close": "关闭订单",
    "order.complete": "完成订单",
    "order.note": "修改订单备注",
    "banner.create": "新增轮播图",
    "banner.update": "修改轮播图",
    "banner.delete": "删除轮播图",
    "announcement.create": "新增公告",
    "announcement.update": "修改公告",
    "announcement.delete": "删除公告",
    "customer.status": "启用 / 禁用用户",
    "admin_account.create": "新建管理员",
    "admin_account.update": "修改管理员",
    "admin_account.password_reset": "重置管理员密码",
}


def log_action(
    db: Session,
    admin: AdminUser,
    action: str,
    target_type: str,
    target_id: str | int,
    detail: dict[str, Any] | None = None,
    ip: str | None = None,
) -> None:
    """在调用方事务内追加一条后台操作日志（不 commit）。"""
    db.add(
        AdminAuditLog(
            admin_id=admin.id,
            admin_username=admin.username,
            action=action,
            target_type=target_type,
            target_id=str(target_id),
            detail=detail or {},
            ip=ip,
        )
    )


# ==========================================================================
# 操作日志查询（A57–A59，仅超管）
# ==========================================================================
def list_audit_logs(
    db: Session,
    *,
    admin_id: int | None,
    action: str | None,
    date_from: datetime | None,
    date_to: datetime | None,
    page: int,
    page_size: int,
) -> tuple[list[AdminAuditLog], int]:
    date_from = ensure_utc(date_from)
    date_to = ensure_utc(date_to)
    if date_from is not None and date_to is not None and date_from > date_to:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "请求参数有误",
            details=[{"field": "date_to", "msg": "结束时间不能早于开始时间"}],
        )

    conditions = []
    if admin_id is not None:
        conditions.append(AdminAuditLog.admin_id == admin_id)
    if action and action.strip():
        conditions.append(AdminAuditLog.action == action.strip())
    if date_from is not None:
        conditions.append(AdminAuditLog.created_at >= date_from)
    if date_to is not None:
        conditions.append(AdminAuditLog.created_at <= date_to)

    total = int(db.scalar(select(func.count(AdminAuditLog.id)).where(*conditions)) or 0)
    rows = list(
        db.scalars(
            select(AdminAuditLog)
            .where(*conditions)
            .order_by(AdminAuditLog.created_at.desc(), AdminAuditLog.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    return rows, total


def get_audit_log(db: Session, log_id: int) -> AdminAuditLog:
    row = db.get(AdminAuditLog, log_id)
    if row is None:
        raise AppError(404, "NOT_FOUND", "操作日志不存在")
    return row


def list_actions(db: Session) -> list[dict[str, str]]:
    """已出现过的动作编码（按预定义顺序）+ 中文名称；未知编码追加在后。"""
    observed = set(db.scalars(select(AdminAuditLog.action).distinct()).all())
    known = [action for action in ACTION_LABELS if action in observed]
    unknown = sorted(observed - set(ACTION_LABELS))
    return [
        {"action": action, "label": ACTION_LABELS.get(action, action)}
        for action in [*known, *unknown]
    ]
