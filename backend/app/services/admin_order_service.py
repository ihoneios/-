"""后台订单服务 A29–A37（API.md §3.3 / §4.7；数据库 v3.0 §8.3–8.6）。"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import case, func, or_, select, update
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import ensure_utc, utcnow
from app.models.catalog import Product, ProductSku
from app.models.enums import (
    CancelledBy,
    InventoryLogType,
    OrderStatus,
    PaymentStatus,
    RefundStatus,
)
from app.models.trade import InventoryLog, Order, OrderItem
from app.models.user import User
from app.schemas.admin_trade import (
    OrderCloseIn,
    OrderNoteIn,
    OrderShipIn,
    RefundApproveIn,
    RefundRejectIn,
)
from app.services.audit import log_action
from app.services.order_service import (
    _close_pending_order,
    _release_order_stock,
    _sync_product_summary,
    build_order_detail,
    close_expired_orders,
)

PAID = OrderStatus.PAID.value
SHIPPED = OrderStatus.SHIPPED.value
COMPLETED = OrderStatus.COMPLETED.value
PENDING_PAYMENT = OrderStatus.PENDING_PAYMENT.value
CANCELLED = OrderStatus.CANCELLED.value
REFUNDED = OrderStatus.REFUNDED.value
REFUND_REQUESTED = RefundStatus.REQUESTED.value


# ==========================================================================
# 内部工具
# ==========================================================================
def _get_order(db: Session, order_no: str, *, lock: bool = False) -> Order:
    stmt = select(Order).where(Order.order_no == order_no)
    if lock:
        stmt = stmt.with_for_update()
    order = db.scalar(stmt)
    if order is None:
        raise AppError(404, "ORDER_NOT_FOUND", "订单不存在")
    return order


def _check_time_range(date_from: datetime | None, date_to: datetime | None, field: str) -> None:
    if date_from is not None and date_to is not None and date_from > date_to:
        raise AppError(
            422,
            "VALIDATION_ERROR",
            "请求参数有误",
            details=[{"field": field, "msg": "结束时间不能早于开始时间"}],
        )


def admin_allowed_actions(order: Order) -> list[str]:
    """后台订单可用操作（API.md §4.7）。"""
    actions: list[str] = []
    if order.status == PAID:
        if order.refund_status == REFUND_REQUESTED:
            actions.extend(["approve_refund", "reject_refund"])
        else:
            actions.append("ship")
    elif order.status == PENDING_PAYMENT:
        actions.append("close")
    elif order.status == SHIPPED:
        actions.append("complete")
    return actions


def _admin_build_detail(db: Session, order: Order, now: datetime) -> dict:
    detail = build_order_detail(order, now)
    user = db.get(User, order.user_id)
    detail["user"] = {
        "id": order.user_id,
        "email": user.email if user is not None else "",
        "nickname": user.nickname if user is not None else None,
    }
    detail["admin_note"] = order.admin_note
    detail["refund_status"] = order.refund_status
    detail["cancelled_by"] = order.cancelled_by
    detail["payments"] = [
        {
            "payment_no": payment.payment_no,
            "method": payment.method,
            "status": payment.status,
            "amount": payment.amount,
            "transaction_id": payment.transaction_id,
            "paid_at": payment.paid_at,
        }
        for payment in order.payments
    ]
    detail["allowed_actions"] = admin_allowed_actions(order)
    return detail


def _build_list_item(order: Order, user: User, now: datetime) -> dict:
    return {
        "order_no": order.order_no,
        "status": order.status,
        "refund_status": order.refund_status,
        "user": {
            "id": user.id,
            "email": user.email,
            "nickname": user.nickname,
        },
        "items_summary": [
            {
                "title": item.title,
                "specs_text": item.specs_text,
                "image_url": item.image_url,
                "quantity": item.quantity,
            }
            for item in order.items
        ],
        "item_count": sum(item.quantity for item in order.items),
        "payable_amount": order.payable_amount,
        "paid_amount": order.paid_amount,
        "created_at": order.created_at,
        "paid_at": order.paid_at,
        "allowed_actions": admin_allowed_actions(order),
    }


def _summary(db: Session) -> dict[str, int]:
    pending_ship = db.scalar(select(func.count(Order.id)).where(Order.status == PAID))
    refund_requested = db.scalar(
        select(func.count(Order.id)).where(
            Order.status == PAID, Order.refund_status == REFUND_REQUESTED
        )
    )
    return {"pending_ship": int(pending_ship or 0), "refund_requested": int(refund_requested or 0)}


# ==========================================================================
# 列表 / 详情
# ==========================================================================
def admin_list_orders(
    db: Session,
    *,
    keyword: str | None,
    status: str | None,
    refund_status: str | None,
    user_id: int | None,
    product_keyword: str | None,
    created_from: datetime | None,
    created_to: datetime | None,
    page: int,
    page_size: int,
) -> dict:
    close_expired_orders(db)
    now = utcnow()
    created_from = ensure_utc(created_from)
    created_to = ensure_utc(created_to)
    _check_time_range(created_from, created_to, "created_to")

    conditions = []
    kw = (keyword or "").strip()
    if kw:
        pattern = f"%{kw}%"
        conditions.append(
            or_(
                Order.order_no.ilike(pattern),
                Order.receiver_name.ilike(pattern),
                Order.receiver_phone.ilike(pattern),
            )
        )
    if status and status != "all":
        if status == "closed":
            conditions.append(Order.status.in_((CANCELLED, REFUNDED)))
        else:
            conditions.append(Order.status == status)
    if refund_status and refund_status != "all":
        conditions.append(Order.refund_status == refund_status)
    if user_id is not None:
        conditions.append(Order.user_id == user_id)
    pkw = (product_keyword or "").strip()
    if pkw:
        pattern = f"%{pkw}%"
        conditions.append(Order.items.any(OrderItem.title.ilike(pattern)))
    if created_from is not None:
        conditions.append(Order.created_at >= created_from)
    if created_to is not None:
        conditions.append(Order.created_at <= created_to)

    total = int(db.scalar(select(func.count(Order.id)).where(*conditions)) or 0)
    rows = db.execute(
        select(Order, User)
        .join(User, User.id == Order.user_id)
        .where(*conditions)
        .order_by(Order.created_at.desc(), Order.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    items = [_build_list_item(order, user, now) for order, user in rows]
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "summary": _summary(db),
    }


def admin_get_order(db: Session, order_no: str) -> dict:
    close_expired_orders(db)
    now = utcnow()
    order = _get_order(db, order_no)
    return _admin_build_detail(db, order, now)


# ==========================================================================
# 状态流转：发货 / 退款审核 / 关闭 / 完成 / 备注
# ==========================================================================
def ship_order(
    db: Session, order_no: str, data: OrderShipIn, admin: User, ip: str | None
) -> dict:
    now = utcnow()
    order = _get_order(db, order_no, lock=True)
    if order.status != PAID:
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "仅待发货订单可发货")
    if order.refund_status == REFUND_REQUESTED:
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "订单正有退款申请待审核，请先处理退款申请")

    order.status = SHIPPED
    order.tracking_company = data.tracking_company
    order.tracking_no = data.tracking_no
    order.shipped_at = now
    log_action(
        db,
        admin,
        "order.ship",
        "order",
        order.order_no,
        {"tracking_company": data.tracking_company, "tracking_no": data.tracking_no},
        ip,
    )
    db.commit()
    return _admin_build_detail(db, order, now)


def approve_refund(
    db: Session, order_no: str, data: RefundApproveIn, admin: User, ip: str | None
) -> dict:
    now = utcnow()
    order = _get_order(db, order_no, lock=True)
    if order.status != PAID:
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "仅待发货订单可审核退款")
    if order.refund_status != REFUND_REQUESTED:
        raise AppError(409, "REFUND_NOT_REQUESTED", "订单没有待审核的退款申请")

    restock = data.restock
    if restock:
        touched = _release_order_stock(
            db, order, InventoryLogType.REFUND_RESTOCK.value, "退款通过回补库存"
        )
        _sync_product_summary(db, touched)

    # 销量回退（支付成功时累加过；下界保护为 0）
    quantity_by_product: dict[int, int] = {}
    for item in order.items:
        quantity_by_product[item.product_id] = (
            quantity_by_product.get(item.product_id, 0) + item.quantity
        )
    for product_id, quantity in quantity_by_product.items():
        db.execute(
            update(Product)
            .where(Product.id == product_id)
            .values(
                sales_count=case(
                    (Product.sales_count >= quantity, Product.sales_count - quantity),
                    else_=0,
                )
            )
            .execution_options(synchronize_session="fetch")
        )

    # 已结算支付单置为已退款（部分唯一索引同时覆盖 success / refunded）
    for payment in order.payments:
        if payment.status == PaymentStatus.SUCCESS.value:
            payment.status = PaymentStatus.REFUNDED.value

    order.status = REFUNDED
    order.refund_status = RefundStatus.COMPLETED.value
    order.refund_amount = order.paid_amount
    order.refund_reviewed_at = now
    order.refunded_at = now
    log_action(
        db,
        admin,
        "order.refund_approve",
        "order",
        order.order_no,
        {"amount": order.paid_amount, "restock": restock, "reason": order.refund_reason},
        ip,
    )
    db.commit()
    return _admin_build_detail(db, order, now)


def reject_refund(
    db: Session, order_no: str, data: RefundRejectIn, admin: User, ip: str | None
) -> dict:
    now = utcnow()
    order = _get_order(db, order_no, lock=True)
    if order.status != PAID:
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "仅待发货订单可审核退款")
    if order.refund_status != REFUND_REQUESTED:
        raise AppError(409, "REFUND_NOT_REQUESTED", "订单没有待审核的退款申请")

    order.refund_status = RefundStatus.REJECTED.value
    order.refund_reject_reason = data.reason
    order.refund_reviewed_at = now
    log_action(
        db,
        admin,
        "order.refund_reject",
        "order",
        order.order_no,
        {"reason": data.reason},
        ip,
    )
    db.commit()
    return _admin_build_detail(db, order, now)


def close_order(
    db: Session, order_no: str, data: OrderCloseIn, admin: User, ip: str | None
) -> dict:
    now = utcnow()
    order = _get_order(db, order_no, lock=True)
    if order.status != PENDING_PAYMENT:
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "仅待支付订单可关闭")

    touched = _close_pending_order(
        db,
        order,
        by=CancelledBy.ADMIN.value,
        reason=data.reason,
        now=now,
        note="运营关闭订单释放库存",
    )
    _sync_product_summary(db, touched)
    log_action(db, admin, "order.close", "order", order.order_no, {"reason": data.reason}, ip)
    db.commit()
    return _admin_build_detail(db, order, now)


def complete_order(db: Session, order_no: str, admin: User, ip: str | None) -> dict:
    now = utcnow()
    order = _get_order(db, order_no, lock=True)
    if order.status != SHIPPED:
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "仅已发货订单可完成")

    order.status = COMPLETED
    order.completed_at = now
    log_action(db, admin, "order.complete", "order", order.order_no, {}, ip)
    db.commit()
    return _admin_build_detail(db, order, now)


def update_note(
    db: Session, order_no: str, data: OrderNoteIn, admin: User, ip: str | None
) -> dict:
    order = _get_order(db, order_no, lock=True)
    previous = order.admin_note
    order.admin_note = data.admin_note
    log_action(
        db,
        admin,
        "order.note",
        "order",
        order.order_no,
        {"from": previous, "to": data.admin_note},
        ip,
    )
    db.commit()
    return _admin_build_detail(db, order, utcnow())


# ==========================================================================
# 库存流水（A37）
# ==========================================================================
def _inventory_base():
    return (
        select(InventoryLog, ProductSku, Product, Order.order_no, User)
        .join(ProductSku, ProductSku.id == InventoryLog.sku_id)
        .join(Product, Product.id == InventoryLog.product_id)
        .outerjoin(Order, Order.id == InventoryLog.order_id)
        .outerjoin(User, User.id == InventoryLog.operator_id)
    )


def _inventory_count_base():
    return (
        select(func.count(InventoryLog.id))
        .join(ProductSku, ProductSku.id == InventoryLog.sku_id)
        .join(Product, Product.id == InventoryLog.product_id)
        .outerjoin(Order, Order.id == InventoryLog.order_id)
        .outerjoin(User, User.id == InventoryLog.operator_id)
    )


def list_inventory_logs(
    db: Session,
    *,
    sku_id: int | None,
    product_id: int | None,
    order_no: str | None,
    log_type: str | None,
    date_from: datetime | None,
    date_to: datetime | None,
    page: int,
    page_size: int,
) -> tuple[list[dict], int]:
    date_from = ensure_utc(date_from)
    date_to = ensure_utc(date_to)
    _check_time_range(date_from, date_to, "date_to")

    conditions = []
    if sku_id is not None:
        conditions.append(InventoryLog.sku_id == sku_id)
    if product_id is not None:
        conditions.append(InventoryLog.product_id == product_id)
    if order_no and order_no.strip():
        conditions.append(Order.order_no == order_no.strip())
    if log_type:
        conditions.append(InventoryLog.type == log_type)
    if date_from is not None:
        conditions.append(InventoryLog.created_at >= date_from)
    if date_to is not None:
        conditions.append(InventoryLog.created_at <= date_to)

    total = int(db.scalar(_inventory_count_base().where(*conditions)) or 0)
    rows = db.execute(
        _inventory_base()
        .where(*conditions)
        .order_by(InventoryLog.created_at.desc(), InventoryLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    items = [
        {
            "id": log.id,
            "created_at": log.created_at,
            "type": log.type,
            "delta": log.delta,
            "stock_after": log.stock_after,
            "note": log.note,
            "sku": {
                "id": sku.id,
                "specs_text": sku.specs_text,
                "product": {"id": product.id, "title": product.title},
            },
            "order_no": resolved_order_no,
            "operator": (
                {"id": operator.id, "username": operator.username}
                if operator is not None
                else None
            ),
        }
        for log, sku, product, resolved_order_no, operator in rows
    ]
    return items, total
