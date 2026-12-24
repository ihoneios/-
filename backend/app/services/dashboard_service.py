"""后台数据看板服务 A05（API.md §3.1 / §4.7；口径见 PRD §8.7）。"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.timeutil import utcnow
from app.models.catalog import Product, ProductSku
from app.models.enums import OrderStatus, ProductStatus, RefundStatus
from app.models.trade import Order, OrderItem
from app.services.settings_service import get_all_settings

# 统计自然日固定按 Asia/Shanghai（UTC+8 固定偏移）
SHANGHAI_TZ = timezone(timedelta(hours=8))

RANGE_DAYS = {"today": 1, "7d": 7, "30d": 30}
PAID_STATUSES = (
    OrderStatus.PAID.value,
    OrderStatus.SHIPPED.value,
    OrderStatus.COMPLETED.value,
)
STATUS_ORDER = (
    OrderStatus.PENDING_PAYMENT.value,
    OrderStatus.PAID.value,
    OrderStatus.SHIPPED.value,
    OrderStatus.COMPLETED.value,
    OrderStatus.CANCELLED.value,
    OrderStatus.REFUNDED.value,
)


def overview(db: Session, range_key: str) -> dict:
    """仪表盘数据；v3.0 补 product_count（全部商品）与 order_count（区间内支付成功订单数）。"""
    days = RANGE_DAYS.get(range_key, 1)
    now = utcnow()
    today_local = now.astimezone(SHANGHAI_TZ).date()
    start_date = today_local - timedelta(days=days - 1)
    start_utc = datetime.combine(start_date, time.min, tzinfo=SHANGHAI_TZ).astimezone(timezone.utc)
    end_utc = datetime.combine(
        today_local + timedelta(days=1), time.min, tzinfo=SHANGHAI_TZ
    ).astimezone(timezone.utc)

    # 区间内支付成功、且当前状态为 paid / shipped / completed 的订单（退款单不计）
    paid_conds = (
        Order.paid_at.is_not(None),
        Order.paid_at >= start_utc,
        Order.paid_at < end_utc,
        Order.status.in_(PAID_STATUSES),
    )
    paid_rows = db.execute(select(Order.paid_at, Order.paid_amount).where(*paid_conds)).all()

    gmv = sum(int(row.paid_amount) for row in paid_rows)
    paid_order_count = len(paid_rows)
    avg_order_value = gmv // paid_order_count if paid_order_count else 0

    # 按自然日（Asia/Shanghai）汇总，缺失日期补 0
    buckets: dict[date, list[int]] = {}
    for row in paid_rows:
        day = row.paid_at.astimezone(SHANGHAI_TZ).date()
        bucket = buckets.setdefault(day, [0, 0])
        bucket[0] += int(row.paid_amount)
        bucket[1] += 1
    sales_trend = []
    for offset in range(days):
        day = start_date + timedelta(days=offset)
        bucket = buckets.get(day, [0, 0])
        sales_trend.append({"date": day, "gmv": bucket[0], "order_count": bucket[1]})

    # 订单状态分布：全量订单按当前状态计数
    status_counts = dict(
        db.execute(select(Order.status, func.count(Order.id)).group_by(Order.status)).all()
    )
    status_distribution = [
        {"status": status, "count": int(status_counts.get(status, 0))} for status in STATUS_ORDER
    ]

    # 商品销量 Top 5：区间内已支付（非退款）订单项按商品汇总
    top_rows = db.execute(
        select(
            OrderItem.product_id,
            func.sum(OrderItem.quantity).label("sold_quantity"),
            func.sum(OrderItem.unit_price * OrderItem.quantity).label("gmv"),
        )
        .join(Order, Order.id == OrderItem.order_id)
        .where(*paid_conds)
        .group_by(OrderItem.product_id)
        .order_by(
            func.sum(OrderItem.quantity).desc(),
            func.sum(OrderItem.unit_price * OrderItem.quantity).desc(),
            OrderItem.product_id.asc(),
        )
        .limit(5)
    ).all()
    product_ids = [int(row.product_id) for row in top_rows]
    titles: dict[int, str] = {}
    if product_ids:
        titles = dict(
            db.execute(select(Product.id, Product.title).where(Product.id.in_(product_ids))).all()
        )
    top_products = [
        {
            "product_id": int(row.product_id),
            "title": titles.get(int(row.product_id), ""),
            "sold_quantity": int(row.sold_quantity or 0),
            "gmv": int(row.gmv or 0),
        }
        for row in top_rows
    ]

    # 当前实时指标（不受时间范围影响）
    pending_ship_count = int(
        db.scalar(select(func.count(Order.id)).where(Order.status == OrderStatus.PAID.value)) or 0
    )
    refund_requested_count = int(
        db.scalar(
            select(func.count(Order.id)).where(Order.refund_status == RefundStatus.REQUESTED.value)
        )
        or 0
    )
    low_stock_threshold = int(get_all_settings(db)["shop.low_stock_threshold"])
    low_stock_sku_count = int(
        db.scalar(
            select(func.count(ProductSku.id)).where(
                ProductSku.is_active.is_(True),
                ProductSku.unlimited_stock.is_(False),
                ProductSku.stock <= low_stock_threshold,
            )
        )
        or 0
    )
    product_count = int(db.scalar(select(func.count(Product.id))) or 0)
    on_sale_product_count = int(
        db.scalar(
            select(func.count(Product.id)).where(Product.status == ProductStatus.ON_SALE.value)
        )
        or 0
    )

    return {
        "range": range_key,
        "product_count": product_count,
        "on_sale_product_count": on_sale_product_count,
        "order_count": paid_order_count,
        "paid_order_count": paid_order_count,
        "gmv": gmv,
        "avg_order_value": avg_order_value,
        "pending_ship_count": pending_ship_count,
        "refund_requested_count": refund_requested_count,
        "low_stock_sku_count": low_stock_sku_count,
        "sales_trend": sales_trend,
        "status_distribution": status_distribution,
        "top_products": top_products,
    }
