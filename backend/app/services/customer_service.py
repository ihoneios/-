"""买家运营服务 A38–A40（API.md §3.4；数据库 v3.0 users 表 role='user'）。"""
from __future__ import annotations

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.enums import OrderStatus, UserRole, UserStatus
from app.models.trade import Order
from app.models.user import User
from app.schemas.admin_trade import CustomerStatusIn
from app.services.audit import log_action

PAID_STATUSES = (
    OrderStatus.PAID.value,
    OrderStatus.SHIPPED.value,
    OrderStatus.COMPLETED.value,
)
CANCELLED = OrderStatus.CANCELLED.value


def _stats_for(db: Session, user_ids: list[int]) -> tuple[dict[int, int], dict[int, int]]:
    """返回 {user_id: 订单数(不含已取消)} 与 {user_id: 累计实付}。"""
    if not user_ids:
        return {}, {}
    order_counts = dict(
        db.execute(
            select(Order.user_id, func.count(Order.id))
            .where(Order.user_id.in_(user_ids), Order.status != CANCELLED)
            .group_by(Order.user_id)
        ).all()
    )
    paid_sums = dict(
        db.execute(
            select(Order.user_id, func.coalesce(func.sum(Order.paid_amount), 0))
            .where(Order.user_id.in_(user_ids), Order.status.in_(PAID_STATUSES))
            .group_by(Order.user_id)
        ).all()
    )
    return (
        {int(k): int(v) for k, v in order_counts.items()},
        {int(k): int(v) for k, v in paid_sums.items()},
    )


def _item(user: User, order_count: int, total_paid: int) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "nickname": user.nickname,
        "phone": user.phone,
        "status": user.status,
        "order_count": order_count,
        "total_paid_amount": total_paid,
        "last_login_at": user.last_login_at,
        "created_at": user.created_at,
    }


def list_customers(
    db: Session,
    *,
    keyword: str | None,
    status: str | None,
    page: int,
    page_size: int,
) -> tuple[list[dict], int]:
    conditions = [User.role == UserRole.USER.value]
    kw = (keyword or "").strip()
    if kw:
        pattern = f"%{kw}%"
        conditions.append(or_(User.email.ilike(pattern), User.nickname.ilike(pattern)))
    if status and status != "all":
        conditions.append(User.status == status)

    total = int(db.scalar(select(func.count(User.id)).where(*conditions)) or 0)
    users = list(
        db.scalars(
            select(User)
            .where(*conditions)
            .order_by(User.created_at.desc(), User.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    counts, sums = _stats_for(db, [u.id for u in users])
    return [_item(u, counts.get(u.id, 0), sums.get(u.id, 0)) for u in users], total


def _get_user(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None or user.role != UserRole.USER.value:
        raise AppError(404, "USER_NOT_FOUND", "用户不存在")
    return user


def get_customer(db: Session, user_id: int) -> dict:
    user = _get_user(db, user_id)
    counts, sums = _stats_for(db, [user.id])
    return _item(user, counts.get(user.id, 0), sums.get(user.id, 0))


def update_customer_status(
    db: Session, user_id: int, data: CustomerStatusIn, admin: User, ip: str | None
) -> dict:
    user = _get_user(db, user_id)
    target = data.status.value
    if user.status != target:
        previous = user.status
        user.status = target
        user.token_version += 1  # 买家禁用后立即使旧令牌失效
        log_action(
            db,
            admin,
            "customer.status",
            "user",
            user.id,
            {"email": user.email, "from": previous, "to": target},
            ip,
        )
        db.commit()
        db.refresh(user)
    counts, sums = _stats_for(db, [user.id])
    return _item(user, counts.get(user.id, 0), sums.get(user.id, 0))
