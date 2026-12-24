"""前台订单服务 U28–U35（API.md §2.5 / §4.4–4.5；数据库 v3.0 §5.6 / §8.1–8.6）。

事务与一致性要点：
- 下单按 (user_id, client_token) 幂等；明细快照一次写入；
- 条件扣库存（WHERE stock >= q）按 sku_id 升序，受影响行数为 0 整单回滚；
- 每次库存变动同事务写 inventory_logs 并重算 products 的 SPU 汇总；
- 取消 / 超时 / 运营关闭 / 退款回补共用 _release_order_stock，
  以 stock_deducted=1 AND restocked=0 双重守卫保证只回补一次。
"""
from __future__ import annotations

import logging
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import iso_utc, utcnow
from app.models.catalog import Product, ProductSku
from app.models.enums import (
    CancelledBy,
    InventoryLogType,
    OrderStatus,
    PaymentStatus,
    ProductStatus,
    RefundStatus,
)
from app.models.trade import CartItem, InventoryLog, Order, OrderItem, Payment
from app.models.user import Address, User
from app.schemas.trade import OrderCreateIn, OrderPreviewIn
from app.services.pricing import calc_shipping_fee, get_pricing_config
from app.services.product_service import recalc_product_summary
from app.services.settings_service import get_all_settings

logger = logging.getLogger("acg_mall")

ON_SALE = ProductStatus.ON_SALE.value
MAX_ORDER_ITEMS = 50
SHANGHAI_TZ = timezone(timedelta(hours=8))


# ==========================================================================
# 内部工具
# ==========================================================================
def _validation_error(field: str, msg: str) -> AppError:
    return AppError(422, "VALIDATION_ERROR", "请求参数有误", details=[{"field": field, "msg": msg}])


def _now_for_no() -> str:
    """编号使用 Asia/Shanghai 时间（UTC+8 固定偏移，不依赖系统时区库）。"""
    return utcnow().astimezone(SHANGHAI_TZ).strftime("%Y%m%d%H%M%S")


def _generate_order_no(db: Session) -> str:
    order_no = ""
    for _ in range(10):
        order_no = f"AC{_now_for_no()}{secrets.randbelow(10000):04d}"
        if db.scalar(select(Order.id).where(Order.order_no == order_no)) is None:
            return order_no
    return order_no


def _generate_payment_no(db: Session) -> str:
    payment_no = ""
    for _ in range(10):
        payment_no = f"PAY{_now_for_no()}{secrets.randbelow(1_000_000):06d}"
        if db.scalar(select(Payment.id).where(Payment.payment_no == payment_no)) is None:
            return payment_no
    return payment_no


def _generate_transaction_id() -> str:
    return "MOCK" + "".join(secrets.choice("0123456789") for _ in range(16))


def _get_owned_address(db: Session, user: User, address_id: int) -> Address:
    address = db.scalar(select(Address).where(Address.id == address_id, Address.user_id == user.id))
    if address is None:
        raise AppError(404, "ADDRESS_NOT_FOUND", "收货地址不存在")
    return address


def _get_owned_order(db: Session, user: User, order_no: str, *, lock: bool = False) -> Order:
    stmt = select(Order).where(Order.order_no == order_no, Order.user_id == user.id)
    if lock:
        stmt = stmt.with_for_update()
    order = db.scalar(stmt)
    if order is None:
        # 不存在与越权统一按不存在处理
        raise AppError(404, "ORDER_NOT_FOUND", "订单不存在")
    return order


def _sync_product_summary(db: Session, product_ids: set[int]) -> None:
    """重算 SPU 汇总（库存更新已用 synchronize_session='fetch' 同步 ORM 属性）。"""
    for product_id in sorted(product_ids):
        recalc_product_summary(db, product_id)


# ==========================================================================
# 结算明细解析（预览与提交共用）
# ==========================================================================
@dataclass
class CheckoutLine:
    sku: ProductSku
    product: Product
    quantity: int
    cart_item_id: int | None = None


def _resolve_lines(
    db: Session,
    user: User,
    cart_item_ids: list[int] | None,
    buy_now_items: list | None,
) -> tuple[list[CheckoutLine], list[int]]:
    """把结算来源解析成订单明细行，返回 (明细行, 需要在下单后移除的购物车项 ID)。

    来源三选一：buy_now_items（立即购买） / cart_item_ids（指定购物车项） /
    二者均省略时取购物车中全部已勾选条目。
    """
    has_cart = bool(cart_item_ids)
    has_buy = bool(buy_now_items)
    if has_cart and has_buy:
        raise _validation_error("cart_item_ids", "购物车结算与立即购买不能同时使用")

    cart_delete_ids: list[int] = []
    raw: list[tuple[int, int, int | None]] = []  # (sku_id, quantity, cart_item_id)

    if has_buy:
        assert buy_now_items is not None
        seen: set[int] = set()
        for entry in buy_now_items:
            if entry.sku_id in seen:
                raise _validation_error("buy_now_items", "同一 SKU 请合并为一项")
            seen.add(entry.sku_id)
        if len(buy_now_items) > MAX_ORDER_ITEMS:
            raise AppError(400, "ORDER_ITEM_LIMIT", f"单次订单最多 {MAX_ORDER_ITEMS} 个明细")
        raw = [(entry.sku_id, entry.quantity, None) for entry in buy_now_items]
    else:
        if has_cart:
            assert cart_item_ids is not None
            unique_ids = list(dict.fromkeys(cart_item_ids))
            rows = db.scalars(
                select(CartItem).where(CartItem.user_id == user.id, CartItem.id.in_(unique_ids))
            ).all()
            mapping = {item.id: item for item in rows}
            for cid in unique_ids:
                if cid not in mapping:
                    raise AppError(404, "CART_ITEM_NOT_FOUND", "购物车商品不存在，请刷新购物车")
            ordered = [mapping[cid] for cid in unique_ids]
        else:
            ordered = list(
                db.scalars(
                    select(CartItem)
                    .where(CartItem.user_id == user.id, CartItem.selected.is_(True))
                    .order_by(CartItem.created_at.desc(), CartItem.id.desc())
                ).all()
            )
            if not ordered:
                raise _validation_error("cart_item_ids", "购物车中没有已勾选的商品")
        if len(ordered) > MAX_ORDER_ITEMS:
            raise AppError(400, "ORDER_ITEM_LIMIT", f"单次订单最多 {MAX_ORDER_ITEMS} 个明细")
        raw = [(item.sku_id, item.quantity, item.id) for item in ordered]
        cart_delete_ids = [item.id for item in ordered]

    sku_ids = {sku_id for sku_id, _, _ in raw}
    skus = {
        sku.id: sku
        for sku in db.scalars(select(ProductSku).where(ProductSku.id.in_(sku_ids))).all()
    }

    lines: list[CheckoutLine] = []
    for sku_id, quantity, cart_item_id in raw:
        sku = skus.get(sku_id)
        if sku is None:
            raise AppError(
                404, "SKU_NOT_FOUND", "商品规格不存在或已失效，请刷新后重试", details={"sku_id": sku_id}
            )
        product = sku.product
        if product is None or product.status != ON_SALE or not sku.is_active:
            raise AppError(
                409,
                "PRODUCT_NOT_ON_SALE",
                "部分商品已下架或规格已停用，请刷新后重试",
                details={
                    "sku_id": sku.id,
                    "product_id": sku.product_id,
                    "title": product.title if product is not None else None,
                },
            )
        lines.append(CheckoutLine(sku=sku, product=product, quantity=quantity, cart_item_id=cart_item_id))

    # 预售已截单：整单拒绝，列出全部已截单的 SKU
    presale_ended = [
        {"sku_id": line.sku.id, "presale_end_at": iso_utc(line.product.presale_end_at)}
        for line in lines
        if line.product.is_presale_ended()
    ]
    if presale_ended:
        raise AppError(
            409, "PRESALE_ENDED", "部分预售商品已截单，无法购买，请返回购物车或商品页调整", details=presale_ended
        )

    insufficient = [
        {
            "sku_id": line.sku.id,
            "product_id": line.product.id,
            "title": line.product.title,
            "available": line.sku.stock,
            "requested": line.quantity,
        }
        for line in lines
        if not line.sku.unlimited_stock and line.sku.stock < line.quantity
    ]
    if insufficient:
        raise AppError(409, "SKU_OUT_OF_STOCK", "库存不足，请调整数量或重新选择规格", details=insufficient)

    return lines, cart_delete_ids


# ==========================================================================
# 结算试算 U28
# ==========================================================================
def preview_order(db: Session, user: User, data: OrderPreviewIn) -> dict:
    # 先关闭本人已超时的待支付订单，释放被占用的库存，保证试算结果准确
    close_expired_orders(db, user_id=user.id)

    address = _get_owned_address(db, user, data.address_id) if data.address_id is not None else None
    lines, _ = _resolve_lines(db, user, data.cart_item_ids, data.buy_now_items)
    config = get_pricing_config(db)

    items: list[dict] = []
    goods_amount = 0
    for line in lines:
        unit_price = line.sku.price
        subtotal = unit_price * line.quantity
        goods_amount += subtotal
        items.append(
            {
                "sku_id": line.sku.id,
                "product_id": line.product.id,
                "title": line.product.title,
                "product_type": line.product.product_type,
                "sale_mode": line.product.sale_mode,
                "specs_text": line.sku.specs_text,
                "image_url": line.sku.image_url or line.product.cover_url or None,
                "unit_price": unit_price,
                "quantity": line.quantity,
                "subtotal": subtotal,
                "estimated_ship_at": line.product.estimated_ship_at,
                "available": bool(line.sku.unlimited_stock or line.sku.stock >= line.quantity),
                "available_stock": line.sku.stock,
                "unlimited_stock": line.sku.unlimited_stock,
            }
        )

    shipping_fee = calc_shipping_fee(goods_amount, config.shipping_fee, config.free_shipping_threshold)
    return {
        "items": items,
        "goods_amount": goods_amount,
        "shipping_fee": shipping_fee,
        "payable_amount": goods_amount + shipping_fee,
        "free_shipping_threshold": config.free_shipping_threshold,
        "shipping_fee_rule": config.shipping_fee,
        "address": address,
    }


# ==========================================================================
# 提交订单 U29
# ==========================================================================
class _OrderNoConflict(Exception):
    """订单号唯一约束冲突（同秒同随机数），由外层重试。"""


def submit_order(db: Session, user: User, data: OrderCreateIn) -> tuple[dict, bool]:
    """提交订单，返回 (OrderDetail, replayed)。replayed=True 表示命中幂等令牌。"""
    close_expired_orders(db, user_id=user.id)
    for _ in range(10):
        try:
            order, replayed = _submit_once(db, user, data)
            return build_order_detail(order, utcnow()), replayed
        except _OrderNoConflict:
            continue
    raise AppError(500, "INTERNAL_ERROR", "下单失败，请稍后重试")


def _submit_once(db: Session, user: User, data: OrderCreateIn) -> tuple[Order, bool]:
    # 1. 幂等：同用户同 client_token 直接返回已创建订单
    existing = db.scalar(
        select(Order).where(Order.user_id == user.id, Order.client_token == data.client_token)
    )
    if existing is not None:
        return existing, True

    try:
        # 2. 校验地址与结算明细（含上架状态与库存预校验）
        address = _get_owned_address(db, user, data.address_id)
        lines, cart_item_ids = _resolve_lines(db, user, data.cart_item_ids, data.buy_now_items)

        # 3. 金额由服务端按当前价格与运费规则重算并冻结
        settings_data = get_all_settings(db)
        shipping_rule = int(settings_data["shop.shipping_fee"])
        threshold = int(settings_data["shop.free_shipping_threshold"])
        timeout_minutes = int(settings_data["shop.order_timeout_minutes"])
        goods_amount = sum(line.sku.price * line.quantity for line in lines)
        shipping_fee = calc_shipping_fee(goods_amount, shipping_rule, threshold)

        now = utcnow()
        order = Order(
            order_no=_generate_order_no(db),
            user_id=user.id,
            status=OrderStatus.PENDING_PAYMENT.value,
            goods_amount=goods_amount,
            shipping_fee=shipping_fee,
            payable_amount=goods_amount + shipping_fee,
            paid_amount=0,
            receiver_name=address.receiver_name,
            receiver_phone=address.phone,
            receiver_province=address.province,
            receiver_city=address.city,
            receiver_district=address.district,
            receiver_detail=address.detail,
            buyer_note=data.buyer_note,
            client_token=data.client_token,
            expire_at=now + timedelta(minutes=timeout_minutes),
            refund_status=RefundStatus.NONE.value,
        )
        db.add(order)
        try:
            db.flush()  # 先落订单拿到 id；订单号冲突在此暴露
        except IntegrityError:
            db.rollback()
            raise _OrderNoConflict()

        # 4. 写入订单项快照
        for line in lines:
            order.items.append(
                OrderItem(
                    product_id=line.product.id,
                    sku_id=line.sku.id,
                    title=line.product.title,
                    product_type=line.product.product_type,
                    sale_mode=line.product.sale_mode,
                    specs_text=line.sku.specs_text,
                    spec_values_json=dict(line.sku.spec_values_json or {}),
                    image_url=line.sku.image_url or line.product.cover_url or None,
                    unit_price=line.sku.price,
                    quantity=line.quantity,
                    subtotal=line.sku.price * line.quantity,
                    estimated_ship_at=line.product.estimated_ship_at,
                    stock_deducted=not line.sku.unlimited_stock,
                    restocked=False,
                )
            )
        db.flush()

        # 5. 条件扣减库存：按 sku_id 升序逐个执行，受影响行数为 0 即整单回滚
        on_sale_products = select(Product.id).where(Product.status == ON_SALE)
        touched_products: set[int] = set()
        for line in sorted(lines, key=lambda item: item.sku.id):
            quantity = line.quantity
            if line.sku.unlimited_stock:
                row = db.execute(
                    update(ProductSku)
                    .where(
                        ProductSku.id == line.sku.id,
                        ProductSku.is_active.is_(True),
                        ProductSku.unlimited_stock.is_(True),
                        ProductSku.product_id.in_(on_sale_products),
                    )
                    .values(stock=ProductSku.stock)
                    .returning(ProductSku.stock)
                    .execution_options(synchronize_session="fetch")
                ).first()
                if row is None:
                    raise AppError(
                        409,
                        "SKU_OUT_OF_STOCK",
                        "库存不足，请调整数量或重新选择规格",
                        details=[{"sku_id": line.sku.id, "available": 0, "requested": quantity}],
                    )
                continue

            row = db.execute(
                update(ProductSku)
                .where(
                    ProductSku.id == line.sku.id,
                    ProductSku.is_active.is_(True),
                    ProductSku.unlimited_stock.is_(False),
                    ProductSku.stock >= quantity,
                    ProductSku.product_id.in_(on_sale_products),
                )
                .values(stock=ProductSku.stock - quantity)
                .returning(ProductSku.stock)
                .execution_options(synchronize_session="fetch")
            ).first()
            if row is None:
                # 并发下被其他订单抢先扣完（预校验与实际扣减之间存在窗口）
                current = db.scalar(select(ProductSku.stock).where(ProductSku.id == line.sku.id)) or 0
                raise AppError(
                    409,
                    "SKU_OUT_OF_STOCK",
                    "库存不足，请调整数量或重新选择规格",
                    details=[{"sku_id": line.sku.id, "available": current, "requested": quantity}],
                )
            db.add(
                InventoryLog(
                    sku_id=line.sku.id,
                    product_id=line.product.id,
                    order_id=order.id,
                    type=InventoryLogType.ORDER_DEDUCT.value,
                    delta=-quantity,
                    stock_after=row[0],
                    operator_id=None,
                    note="下单占用库存",
                )
            )
            touched_products.add(line.product.id)

        # 6. 重算 SPU 汇总（不刷 updated_at）
        _sync_product_summary(db, touched_products)

        # 7. 移除本次已下单的购物车项（立即购买不触碰购物车）
        if cart_item_ids:
            db.execute(
                delete(CartItem)
                .where(CartItem.user_id == user.id, CartItem.id.in_(cart_item_ids))
                .execution_options(synchronize_session="fetch")
            )

        db.commit()
        return order, False
    except AppError:
        db.rollback()
        raise
    except IntegrityError:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


# ==========================================================================
# 订单详情 / 列表序列化
# ==========================================================================
def _active_payment(order: Order) -> Payment | None:
    success = [p for p in order.payments if p.status == PaymentStatus.SUCCESS.value]
    if success:
        return success[0]
    refunded = [p for p in order.payments if p.status == PaymentStatus.REFUNDED.value]
    return refunded[-1] if refunded else None


def allowed_actions(order: Order, now: datetime) -> list[str]:
    """买家端可用操作（API.md §4.4）。"""
    actions: list[str] = []
    if order.status == OrderStatus.PENDING_PAYMENT.value:
        if now <= order.expire_at:
            actions.append("pay")
        actions.append("cancel")
    elif order.status == OrderStatus.SHIPPED.value:
        actions.append("confirm_receipt")
    elif order.status == OrderStatus.PAID.value and order.refund_status in (
        RefundStatus.NONE.value,
        RefundStatus.REJECTED.value,
    ):
        actions.append("apply_refund")
    return actions


def build_order_detail(order: Order, now: datetime) -> dict:
    payment = _active_payment(order)
    tracking = None
    if order.shipped_at is not None or order.tracking_no:
        tracking = {
            "company": order.tracking_company,
            "tracking_no": order.tracking_no,
            "shipped_at": order.shipped_at,
        }
    refund = None
    if order.refund_status != RefundStatus.NONE.value:
        refund = {
            "status": order.refund_status,
            "reason": order.refund_reason,
            "reject_reason": order.refund_reject_reason,
            "amount": order.refund_amount,
            "requested_at": order.refund_requested_at,
            "reviewed_at": order.refund_reviewed_at,
            "refunded_at": order.refunded_at,
        }
    return {
        "order_no": order.order_no,
        "status": order.status,
        "goods_amount": order.goods_amount,
        "shipping_fee": order.shipping_fee,
        "payable_amount": order.payable_amount,
        "paid_amount": order.paid_amount,
        "payment_method": order.payment_method,
        "receiver": {
            "name": order.receiver_name,
            "phone": order.receiver_phone,
            "province": order.receiver_province,
            "city": order.receiver_city,
            "district": order.receiver_district,
            "detail": order.receiver_detail,
        },
        "buyer_note": order.buyer_note,
        "tracking": tracking,
        "expire_at": order.expire_at,
        "server_time": now,
        "paid_at": order.paid_at,
        "shipped_at": order.shipped_at,
        "completed_at": order.completed_at,
        "cancelled_at": order.cancelled_at,
        "cancel_reason": order.cancel_reason,
        "refund": refund,
        "payment": (
            {
                "payment_no": payment.payment_no,
                "method": payment.method,
                "status": payment.status,
                "paid_at": payment.paid_at,
                "transaction_id": payment.transaction_id,
            }
            if payment is not None
            else None
        ),
        "items": [
            {
                "product_id": item.product_id,
                "sku_id": item.sku_id,
                "title": item.title,
                "specs_text": item.specs_text,
                "image_url": item.image_url,
                "product_type": item.product_type,
                "sale_mode": item.sale_mode,
                "unit_price": item.unit_price,
                "quantity": item.quantity,
                "subtotal": item.subtotal,
                "estimated_ship_at": item.estimated_ship_at,
            }
            for item in order.items
        ],
        "allowed_actions": allowed_actions(order, now),
        "created_at": order.created_at,
    }


def build_order_list_item(order: Order, now: datetime) -> dict:
    return {
        "order_no": order.order_no,
        "status": order.status,
        "refund_status": order.refund_status,
        "item_count": sum(item.quantity for item in order.items),
        "items_preview": [
            {
                "title": item.title,
                "specs_text": item.specs_text,
                "image_url": item.image_url,
                "quantity": item.quantity,
            }
            for item in order.items[:2]
        ],
        "payable_amount": order.payable_amount,
        "paid_amount": order.paid_amount,
        "created_at": order.created_at,
        "allowed_actions": allowed_actions(order, now),
    }


def get_order_detail(db: Session, user: User, order_no: str) -> dict:
    close_expired_orders(db, user_id=user.id)
    order = _get_owned_order(db, user, order_no)
    return build_order_detail(order, utcnow())


ORDER_LIST_STATUSES = ("all", "pending_payment", "paid", "shipped", "completed", "closed")


def list_orders(
    db: Session, user: User, status: str, page: int, page_size: int
) -> tuple[list[dict], int]:
    close_expired_orders(db, user_id=user.id)
    now = utcnow()
    conditions = [Order.user_id == user.id]
    if status == "closed":
        conditions.append(Order.status.in_((OrderStatus.CANCELLED.value, OrderStatus.REFUNDED.value)))
    elif status != "all":
        conditions.append(Order.status == status)

    total = int(db.scalar(select(func.count(Order.id)).where(*conditions)) or 0)
    orders = db.scalars(
        select(Order)
        .where(*conditions)
        .order_by(Order.created_at.desc(), Order.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return [build_order_list_item(order, now) for order in orders], total


# ==========================================================================
# 状态流转：支付 / 取消 / 确认收货 / 申请退款
# ==========================================================================
def pay_order(db: Session, user: User, order_no: str) -> dict:
    now = utcnow()
    order = _get_owned_order(db, user, order_no, lock=True)

    if order.status == OrderStatus.PENDING_PAYMENT.value and order.expire_at <= now:
        # 已过期但定时任务尚未扫描：先关闭并回补库存，再告知前端
        touched = _close_pending_order(db, order, by=CancelledBy.SYSTEM.value, reason="超时未支付", now=now)
        _sync_product_summary(db, touched)
        db.commit()
        raise AppError(409, "ORDER_EXPIRED", "订单已超时关闭，库存已释放，请重新下单")
    if order.status == OrderStatus.PAID.value:
        raise AppError(409, "ORDER_ALREADY_PAID", "订单已支付，请勿重复支付")
    if order.status != OrderStatus.PENDING_PAYMENT.value:
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "当前订单状态不可支付")

    payment = Payment(
        payment_no=_generate_payment_no(db),
        order_id=order.id,
        user_id=user.id,
        amount=order.payable_amount,
        method="mock",
        status=PaymentStatus.SUCCESS.value,
        transaction_id=_generate_transaction_id(),
        paid_at=now,
    )
    order.payments.append(payment)
    order.status = OrderStatus.PAID.value
    order.paid_at = now
    order.paid_amount = order.payable_amount
    order.payment_method = "mock"

    # 销量在支付成功时累加（取消 / 超时不影响）
    quantity_by_product: dict[int, int] = {}
    for item in order.items:
        quantity_by_product[item.product_id] = quantity_by_product.get(item.product_id, 0) + item.quantity
    for product_id, quantity in quantity_by_product.items():
        db.execute(
            update(Product)
            .where(Product.id == product_id)
            .values(sales_count=Product.sales_count + quantity)
            .execution_options(synchronize_session="fetch")
        )

    try:
        db.commit()
    except IntegrityError:
        # 并发支付：部分唯一索引 uk_payments_order_settled 兜底，后到者按已支付处理
        db.rollback()
        raise AppError(409, "ORDER_ALREADY_PAID", "订单已支付，请勿重复支付")
    return build_order_detail(order, now)


def cancel_order(db: Session, user: User, order_no: str, reason: str | None) -> dict:
    now = utcnow()
    order = _get_owned_order(db, user, order_no, lock=True)
    if order.status != OrderStatus.PENDING_PAYMENT.value:
        if order.status == OrderStatus.PAID.value:
            raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "订单已支付，无法取消，如需退款请申请售后")
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "当前订单状态不可取消")

    if order.expire_at <= now:
        # 已过期但任务尚未扫描：按超时关闭处理并返回成功
        touched = _close_pending_order(db, order, by=CancelledBy.SYSTEM.value, reason="超时未支付", now=now)
    else:
        touched = _close_pending_order(db, order, by=CancelledBy.USER.value, reason=reason or "买家取消", now=now)
    _sync_product_summary(db, touched)
    db.commit()
    return build_order_detail(order, now)


def confirm_receipt(db: Session, user: User, order_no: str) -> dict:
    now = utcnow()
    order = _get_owned_order(db, user, order_no, lock=True)
    if order.status != OrderStatus.SHIPPED.value:
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "仅已发货订单可确认收货")
    order.status = OrderStatus.COMPLETED.value
    order.completed_at = now
    db.commit()
    return build_order_detail(order, now)


def apply_refund(db: Session, user: User, order_no: str, reason: str) -> dict:
    now = utcnow()
    order = _get_owned_order(db, user, order_no, lock=True)
    if order.refund_status == RefundStatus.REQUESTED.value:
        raise AppError(409, "REFUND_ALREADY_REQUESTED", "退款申请审核中，请勿重复提交")
    if order.refund_status == RefundStatus.COMPLETED.value:
        raise AppError(409, "REFUND_NOT_ALLOWED", "该订单已完成退款，无法再次申请")
    if order.status != OrderStatus.PAID.value:
        raise AppError(409, "ORDER_STATUS_NOT_ALLOWED", "仅待发货订单可申请退款，其他情况请联系客服")
    if order.refund_status not in (RefundStatus.NONE.value, RefundStatus.REJECTED.value):
        raise AppError(409, "REFUND_NOT_ALLOWED", "当前退款状态不允许申请退款")

    order.refund_status = RefundStatus.REQUESTED.value
    order.refund_reason = reason
    order.refund_requested_at = now
    order.refund_reject_reason = None
    order.refund_reviewed_at = None
    db.commit()
    return build_order_detail(order, now)


# ==========================================================================
# 关闭待支付订单与库存回补（用户取消 / 超时任务 / 运营关闭共用）
# ==========================================================================
def _release_order_stock(
    db: Session,
    order: Order,
    log_type: str,
    note: str,
) -> set[int]:
    """回补订单项库存；仅 stock_deducted=true 且 restocked=false 的项执行一次。

    v3.0 的 inventory_logs 对非 admin_adjust 流水强制 order_id 非空、operator_id 为空；
    运营关闭的操作留痕由 admin_audit_logs 记录，不写进库存流水。
    """
    touched_products: set[int] = set()
    for item in order.items:
        if not item.stock_deducted or item.restocked:
            continue
        row = db.execute(
            update(ProductSku)
            .where(ProductSku.id == item.sku_id)
            .values(stock=ProductSku.stock + item.quantity)
            .returning(ProductSku.stock)
            .execution_options(synchronize_session="fetch")
        ).first()
        if row is None:  # 外键 RESTRICT 保证不会发生；保守跳过
            continue
        item.restocked = True
        db.add(
            InventoryLog(
                sku_id=item.sku_id,
                product_id=item.product_id,
                order_id=order.id,
                type=log_type,
                delta=item.quantity,
                stock_after=row[0],
                operator_id=None,
                note=note,
            )
        )
        touched_products.add(item.product_id)
    return touched_products


def _close_pending_order(
    db: Session,
    order: Order,
    *,
    by: str,
    reason: str,
    now: datetime,
    note: str = "订单关闭释放库存",
) -> set[int]:
    """把待支付订单置为已取消并回补库存（不 commit，由调用方提交事务）。"""
    order.status = OrderStatus.CANCELLED.value
    order.cancelled_by = by
    order.cancel_reason = reason[:200] if reason else None
    order.cancelled_at = now
    return _release_order_stock(db, order, InventoryLogType.ORDER_RELEASE.value, note)


def close_expired_orders(db: Session, *, user_id: int | None = None) -> int:
    """关闭已过支付截止时间的待支付订单（每单独立事务），返回关闭数量。"""
    now = utcnow()
    conditions = [Order.status == OrderStatus.PENDING_PAYMENT.value, Order.expire_at <= now]
    if user_id is not None:
        conditions.append(Order.user_id == user_id)
    order_ids = db.scalars(select(Order.id).where(*conditions).order_by(Order.id)).all()

    closed = 0
    for order_id in order_ids:
        try:
            order = db.scalar(select(Order).where(Order.id == order_id).with_for_update())
            if order is None or order.status != OrderStatus.PENDING_PAYMENT.value or order.expire_at > now:
                db.rollback()
                continue
            touched = _close_pending_order(db, order, by=CancelledBy.SYSTEM.value, reason="超时未支付", now=now)
            _sync_product_summary(db, touched)
            db.commit()
            closed += 1
        except Exception:  # pragma: no cover - 单笔失败不阻塞其他订单
            db.rollback()
            logger.exception("关闭超时订单失败 order_id=%s", order_id)
    return closed
