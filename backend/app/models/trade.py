from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
    false,
    text,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.timeutil import utcnow
from app.db.base import NOW_SQL, Base
from app.db.types import BoolType, IdType, JSONType, UTCDateTime
from app.models.enums import InventoryLogType, OrderStatus, PaymentStatus, RefundStatus


class CartItem(Base):
    """购物车项（不设头表；同用户同 SKU 只一行由 uk_cart_user_sku 保证，数量 1–99）。"""

    __tablename__ = "cart_items"
    __table_args__ = (
        UniqueConstraint("user_id", "sku_id", name="uk_cart_user_sku"),
        Index("idx_cart_sku", "sku_id"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(IdType, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    sku_id: Mapped[int] = mapped_column(
        IdType, ForeignKey("product_skus.id", ondelete="CASCADE"), nullable=False
    )
    quantity: Mapped[int] = mapped_column(
        Integer, CheckConstraint("quantity BETWEEN 1 AND 99"), nullable=False
    )
    selected: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=True, server_default=true()
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )


class Order(Base):
    """订单主表（6 个主状态 + 4 个退款子状态；收货信息为文本快照，不存 address_id）。

    字段联动由 ck_orders_* 保证（数据库文档 §2.4 / §5.2）：
    - paid_at / paid_amount / payment_method 与 status 联动（ck_orders_paid_link）；
    - shipped_at / 物流 与 status 联动（ck_orders_ship_link）；completed_at（ck_orders_complete_link）；
    - cancelled_by / cancelled_at / cancel_reason（ck_orders_cancel_link）；
    - refund_status 与 status 联动（ck_orders_refund_link / ck_orders_refunded_status / ck_orders_refund_fields），
      退款完成仅支持全额（refund_amount = paid_amount）。
    uk_orders_id_user (id, user_id) 是 payments 复合外键引用的超键；其余列级 CHECK 与
    docs/sql/schema_sqlite.sql 逐条对应。
    """

    __tablename__ = "orders"
    __table_args__ = (
        UniqueConstraint("id", "user_id", name="uk_orders_id_user"),
        CheckConstraint("payable_amount = goods_amount + shipping_fee", name="ck_orders_payable"),
        CheckConstraint("paid_amount <= payable_amount", name="ck_orders_paid_le_payable"),
        CheckConstraint("refund_amount <= paid_amount", name="ck_orders_refund_le_paid"),
        CheckConstraint(
            "(paid_at IS NULL AND status IN ('pending_payment', 'cancelled') "
            "AND paid_amount = 0 AND payment_method IS NULL) "
            "OR (paid_at IS NOT NULL AND status IN ('paid', 'shipped', 'completed', 'refunded') "
            "AND paid_amount = payable_amount AND payment_method IS NOT NULL)",
            name="ck_orders_paid_link",
        ),
        CheckConstraint(
            "(shipped_at IS NULL AND tracking_company IS NULL AND tracking_no IS NULL "
            "AND status NOT IN ('shipped', 'completed')) "
            "OR (shipped_at IS NOT NULL AND tracking_company IS NOT NULL AND tracking_no IS NOT NULL "
            "AND status IN ('shipped', 'completed'))",
            name="ck_orders_ship_link",
        ),
        CheckConstraint(
            "(completed_at IS NULL AND status <> 'completed') "
            "OR (completed_at IS NOT NULL AND status = 'completed')",
            name="ck_orders_complete_link",
        ),
        CheckConstraint(
            "(status = 'cancelled' AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL) "
            "OR (status <> 'cancelled' AND cancelled_by IS NULL AND cancel_reason IS NULL "
            "AND cancelled_at IS NULL)",
            name="ck_orders_cancel_link",
        ),
        CheckConstraint(
            "(refund_status = 'none') "
            "OR (refund_status = 'requested' AND status = 'paid') "
            "OR (refund_status = 'rejected' AND status IN ('paid', 'shipped', 'completed')) "
            "OR (refund_status = 'completed' AND status = 'refunded')",
            name="ck_orders_refund_link",
        ),
        CheckConstraint(
            "status <> 'refunded' OR refund_status = 'completed'", name="ck_orders_refunded_status"
        ),
        CheckConstraint(
            "(refund_status = 'none' AND refund_reason IS NULL AND refund_requested_at IS NULL "
            "AND refund_reviewed_at IS NULL AND refund_reject_reason IS NULL "
            "AND refund_amount = 0 AND refunded_at IS NULL) "
            "OR (refund_status = 'requested' AND refund_reason IS NOT NULL "
            "AND refund_requested_at IS NOT NULL AND refund_reviewed_at IS NULL "
            "AND refund_reject_reason IS NULL AND refund_amount = 0 AND refunded_at IS NULL) "
            "OR (refund_status = 'rejected' AND refund_reason IS NOT NULL "
            "AND refund_requested_at IS NOT NULL AND refund_reviewed_at IS NOT NULL "
            "AND refund_reject_reason IS NOT NULL AND length(refund_reject_reason) > 0 "
            "AND refund_amount = 0 AND refunded_at IS NULL) "
            "OR (refund_status = 'completed' AND refund_reason IS NOT NULL "
            "AND refund_requested_at IS NOT NULL AND refund_reviewed_at IS NOT NULL "
            "AND refund_amount = paid_amount AND refunded_at IS NOT NULL)",
            name="ck_orders_refund_fields",
        ),
        Index(
            "uk_orders_user_client_token",
            "user_id",
            "client_token",
            unique=True,
            sqlite_where=text("client_token IS NOT NULL"),
            postgresql_where=text("client_token IS NOT NULL"),
        ),
        Index("idx_orders_user_created", "user_id", text("created_at DESC"), text("id DESC")),
        Index("idx_orders_status_expire", "status", "expire_at"),
        Index("idx_orders_created", text("created_at DESC"), text("id DESC")),
        Index("idx_orders_status_created", "status", text("created_at DESC"), text("id DESC")),
        Index("idx_orders_refund_status", "refund_status", text("created_at DESC")),
        Index(
            "idx_orders_refund_pending",
            "refund_requested_at",
            sqlite_where=text("refund_status = 'requested'"),
            postgresql_where=text("refund_status = 'requested'"),
        ),
        Index(
            "idx_orders_paid_at",
            "paid_at",
            sqlite_where=text("paid_at IS NOT NULL"),
            postgresql_where=text("paid_at IS NOT NULL"),
        ),
        Index("idx_orders_user_status", "user_id", "status", text("created_at DESC")),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    order_no: Mapped[str] = mapped_column(
        String(32),
        CheckConstraint("length(order_no) BETWEEN 16 AND 32"),
        nullable=False,
        unique=True,
    )
    user_id: Mapped[int] = mapped_column(IdType, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20),
        CheckConstraint(
            "status IN ('pending_payment', 'paid', 'shipped', 'completed', 'cancelled', 'refunded')"
        ),
        nullable=False,
        default=OrderStatus.PENDING_PAYMENT.value,
        server_default="pending_payment",
    )
    goods_amount: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("goods_amount >= 0"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    shipping_fee: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("shipping_fee >= 0"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    payable_amount: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("payable_amount >= 0"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    paid_amount: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("paid_amount >= 0"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    payment_method: Mapped[str | None] = mapped_column(
        String(20), CheckConstraint("payment_method IS NULL OR length(payment_method) <= 20")
    )
    receiver_name: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(receiver_name) BETWEEN 1 AND 30"), nullable=False
    )
    receiver_phone: Mapped[str] = mapped_column(
        String(20), CheckConstraint("length(receiver_phone) BETWEEN 7 AND 20"), nullable=False
    )
    receiver_province: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(receiver_province) BETWEEN 1 AND 30"), nullable=False
    )
    receiver_city: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(receiver_city) BETWEEN 1 AND 30"), nullable=False
    )
    receiver_district: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(receiver_district) BETWEEN 1 AND 30"), nullable=False
    )
    receiver_detail: Mapped[str] = mapped_column(
        String(120), CheckConstraint("length(receiver_detail) BETWEEN 1 AND 120"), nullable=False
    )
    buyer_note: Mapped[str | None] = mapped_column(
        String(200), CheckConstraint("buyer_note IS NULL OR length(buyer_note) <= 200")
    )
    admin_note: Mapped[str | None] = mapped_column(
        String(500), CheckConstraint("admin_note IS NULL OR length(admin_note) <= 500")
    )
    tracking_company: Mapped[str | None] = mapped_column(
        String(30), CheckConstraint("tracking_company IS NULL OR length(tracking_company) <= 30")
    )
    tracking_no: Mapped[str | None] = mapped_column(
        String(40), CheckConstraint("tracking_no IS NULL OR length(tracking_no) <= 40")
    )
    cancel_reason: Mapped[str | None] = mapped_column(
        String(200), CheckConstraint("cancel_reason IS NULL OR length(cancel_reason) <= 200")
    )
    cancelled_by: Mapped[str | None] = mapped_column(
        String(10),
        CheckConstraint("cancelled_by IS NULL OR cancelled_by IN ('user', 'admin', 'system')"),
    )
    cancelled_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    client_token: Mapped[str | None] = mapped_column(
        String(64), CheckConstraint("client_token IS NULL OR length(client_token) <= 64")
    )
    expire_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    paid_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    shipped_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    refund_status: Mapped[str] = mapped_column(
        String(12),
        CheckConstraint("refund_status IN ('none', 'requested', 'rejected', 'completed')"),
        nullable=False,
        default=RefundStatus.NONE.value,
        server_default="none",
    )
    refund_reason: Mapped[str | None] = mapped_column(
        String(200), CheckConstraint("refund_reason IS NULL OR length(refund_reason) <= 200")
    )
    refund_requested_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    refund_reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    refund_reject_reason: Mapped[str | None] = mapped_column(
        String(200),
        CheckConstraint("refund_reject_reason IS NULL OR length(refund_reject_reason) <= 200"),
    )
    refund_amount: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("refund_amount >= 0"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    refunded_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )

    items: Mapped[list["OrderItem"]] = relationship(
        back_populates="order", order_by="OrderItem.id", cascade="all, delete-orphan", lazy="selectin"
    )
    payments: Mapped[list["Payment"]] = relationship(
        back_populates="order", order_by="Payment.id", lazy="selectin"
    )

    @property
    def is_closed(self) -> bool:
        return self.status in (OrderStatus.CANCELLED.value, OrderStatus.REFUNDED.value)


class OrderItem(Base):
    """订单明细（下单瞬间的商品快照；商品后续改名 / 改价 / 改图 / 删 SKU 都不影响历史订单）。

    外键：order_id → orders（CASCADE）；(sku_id, product_id) → product_skus (id, product_id)
    复合外键（RESTRICT），保证冗余列 product_id 与 SKU 的真实归属一致；列级 CHECK 与
    docs/sql/schema_sqlite.sql 逐条对应。
    """

    __tablename__ = "order_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["sku_id", "product_id"],
            ["product_skus.id", "product_skus.product_id"],
            ondelete="RESTRICT",
            name="fk_order_items_sku_product",
        ),
        CheckConstraint("subtotal = unit_price * quantity", name="ck_order_items_subtotal"),
        CheckConstraint("restocked = 0 OR stock_deducted = 1", name="ck_order_items_restock"),
        Index("idx_order_items_order", "order_id", "id"),
        Index("idx_order_items_sku", "sku_id"),
        Index("idx_order_items_product", "product_id"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    order_id: Mapped[int] = mapped_column(IdType, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False)
    product_id: Mapped[int] = mapped_column(IdType, nullable=False)
    sku_id: Mapped[int] = mapped_column(IdType, nullable=False)
    title: Mapped[str] = mapped_column(
        String(60), CheckConstraint("length(title) BETWEEN 1 AND 60"), nullable=False
    )
    product_type: Mapped[str] = mapped_column(
        String(10),
        CheckConstraint("product_type IN ('doujin', 'official')"),
        nullable=False,
    )
    sale_mode: Mapped[str] = mapped_column(
        String(10),
        CheckConstraint("sale_mode IN ('in_stock', 'presale')"),
        nullable=False,
    )
    specs_text: Mapped[str] = mapped_column(
        String(120),
        CheckConstraint("length(specs_text) <= 120"),
        nullable=False,
        default="",
        server_default="",
    )
    spec_values_json: Mapped[dict[str, Any]] = mapped_column(
        JSONType,
        CheckConstraint("json_valid(spec_values_json) AND json_type(spec_values_json) = 'object'"),
        nullable=False,
        default=dict,
        server_default=text("'{}'"),
    )
    image_url: Mapped[str | None] = mapped_column(
        String(500), CheckConstraint("image_url IS NULL OR length(image_url) <= 500")
    )
    unit_price: Mapped[int] = mapped_column(
        Integer, CheckConstraint("unit_price BETWEEN 1 AND 9999999"), nullable=False
    )
    quantity: Mapped[int] = mapped_column(
        Integer, CheckConstraint("quantity BETWEEN 1 AND 99"), nullable=False
    )
    subtotal: Mapped[int] = mapped_column(
        Integer, CheckConstraint("subtotal > 0"), nullable=False
    )
    estimated_ship_at: Mapped[date | None] = mapped_column(
        Date,
        CheckConstraint("estimated_ship_at IS NULL OR date(estimated_ship_at) IS estimated_ship_at"),
    )
    stock_deducted: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=True, server_default=true()
    )
    restocked: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=False, server_default=false()
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )

    order: Mapped[Order] = relationship(back_populates="items")


class Payment(Base):
    """支付单（模拟支付）。

    每订单至多一条已结算支付（success 或 refunded），由部分唯一索引 uk_payments_order_settled 保证；
    (order_id, user_id) → orders (id, user_id) 复合外键保证付款人即订单买家；
    ck_payments_paid_at 双向绑定 status 与 paid_at；列级 CHECK 与 docs/sql/schema_sqlite.sql 对应。
    """

    __tablename__ = "payments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["order_id", "user_id"],
            ["orders.id", "orders.user_id"],
            ondelete="RESTRICT",
            name="fk_payments_order_user",
        ),
        CheckConstraint(
            "(status IN ('success', 'refunded') AND paid_at IS NOT NULL) "
            "OR (status IN ('pending', 'failed') AND paid_at IS NULL)",
            name="ck_payments_paid_at",
        ),
        Index(
            "uk_payments_order_settled",
            "order_id",
            unique=True,
            sqlite_where=text("status IN ('success', 'refunded')"),
            postgresql_where=text("status IN ('success', 'refunded')"),
        ),
        Index("idx_payments_order", "order_id"),
        Index("idx_payments_user", "user_id", text("created_at DESC")),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    payment_no: Mapped[str] = mapped_column(
        String(40),
        CheckConstraint("length(payment_no) BETWEEN 16 AND 40"),
        nullable=False,
        unique=True,
    )
    order_id: Mapped[int] = mapped_column(IdType, nullable=False)
    user_id: Mapped[int] = mapped_column(IdType, nullable=False)
    amount: Mapped[int] = mapped_column(
        Integer, CheckConstraint("amount > 0"), nullable=False
    )
    method: Mapped[str] = mapped_column(
        String(20),
        CheckConstraint("length(method) BETWEEN 1 AND 20"),
        nullable=False,
        default="mock",
        server_default="mock",
    )
    status: Mapped[str] = mapped_column(
        String(10),
        CheckConstraint("status IN ('pending', 'success', 'failed', 'refunded')"),
        nullable=False,
        default=PaymentStatus.PENDING.value,
        server_default="pending",
    )
    transaction_id: Mapped[str | None] = mapped_column(
        String(64), CheckConstraint("transaction_id IS NULL OR length(transaction_id) <= 64")
    )
    paid_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )

    order: Mapped[Order] = relationship(back_populates="payments")


class InventoryLog(Base):
    """库存流水（只追加：占用 / 释放 / 退款回补 / 手工调整）。

    (sku_id, product_id) → product_skus (id, product_id) 复合外键（RESTRICT）保证流水上的
    product_id 与 SKU 所属商品一致；order_id / operator_id 均 RESTRICT 保护历史留痕；
    列级 CHECK 与 docs/sql/schema_sqlite.sql 逐条对应。
    """

    __tablename__ = "inventory_logs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["sku_id", "product_id"],
            ["product_skus.id", "product_skus.product_id"],
            ondelete="RESTRICT",
            name="fk_inventory_sku_product",
        ),
        CheckConstraint("type = 'admin_adjust' OR order_id IS NOT NULL", name="ck_inventory_order_required"),
        CheckConstraint("type <> 'admin_adjust' OR operator_id IS NOT NULL", name="ck_inventory_operator_required"),
        CheckConstraint(
            "(type = 'order_deduct' AND delta < 0) "
            "OR (type IN ('order_release', 'refund_restock') AND delta > 0) "
            "OR (type = 'admin_adjust')",
            name="ck_inventory_delta_sign",
        ),
        Index("idx_inventory_sku_created", "sku_id", text("created_at DESC")),
        Index("idx_inventory_order", "order_id"),
        Index("idx_inventory_product", "product_id"),
        Index("idx_inventory_type_created", "type", text("created_at DESC")),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    sku_id: Mapped[int] = mapped_column(IdType, nullable=False)
    product_id: Mapped[int] = mapped_column(IdType, nullable=False)
    order_id: Mapped[int | None] = mapped_column(IdType, ForeignKey("orders.id", ondelete="RESTRICT"))
    type: Mapped[str] = mapped_column(
        String(20),
        CheckConstraint(
            "type IN ('order_deduct', 'order_release', 'refund_restock', 'admin_adjust')"
        ),
        nullable=False,
        default=InventoryLogType.ADMIN_ADJUST.value,
    )
    delta: Mapped[int] = mapped_column(
        Integer, CheckConstraint("delta <> 0"), nullable=False
    )
    stock_after: Mapped[int] = mapped_column(
        Integer, CheckConstraint("stock_after >= 0"), nullable=False
    )
    operator_id: Mapped[int | None] = mapped_column(IdType, ForeignKey("users.id", ondelete="RESTRICT"))
    note: Mapped[str | None] = mapped_column(
        String(200), CheckConstraint("note IS NULL OR length(note) <= 200")
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
