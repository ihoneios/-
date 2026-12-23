from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    false,
    text,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAtMixin, TimestampMixin
from app.db.types import IdType, JSONType, UTCDateTime
from app.models.enums import (
    CancelledBy,
    InventoryLogType,
    OrderStatus,
    PaymentStatus,
    RefundStatus,
)


class CartItem(Base, TimestampMixin):
    __tablename__ = "cart_items"
    __table_args__ = (
        UniqueConstraint("user_id", "sku_id", name="uk_cart_user_sku"),
        CheckConstraint("quantity BETWEEN 1 AND 99", name="quantity_valid"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(IdType, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    sku_id: Mapped[int] = mapped_column(IdType, ForeignKey("skus.id", ondelete="CASCADE"), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    selected: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=true())


class Order(Base, TimestampMixin):
    __tablename__ = "orders"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending_payment','paid','shipped','completed','cancelled','refunded')",
            name="status_valid",
        ),
        CheckConstraint(
            "refund_status IN ('none','requested','rejected','completed')",
            name="refund_status_valid",
        ),
        CheckConstraint("cancelled_by IS NULL OR cancelled_by IN ('user','admin','system')", name="cancelled_by_valid"),
        CheckConstraint("payable_amount = goods_amount + shipping_fee", name="payable_amount_valid"),
        Index("idx_orders_user_created", "user_id", "created_at"),
        Index(
            "idx_orders_refund_requested",
            "refund_requested_at",
            postgresql_where=text("refund_status = 'requested'"),
            sqlite_where=text("refund_status = 'requested'"),
        ),
        Index("idx_orders_paid_at", "paid_at"),
        Index("idx_orders_status_expire", "status", "expire_at"),
        Index("uk_orders_user_client", "user_id", "client_token", unique=True),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    order_no: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    user_id: Mapped[int] = mapped_column(IdType, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default=OrderStatus.PENDING_PAYMENT.value, server_default="pending_payment"
    )
    goods_amount: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    shipping_fee: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    payable_amount: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    paid_amount: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    payment_method: Mapped[str | None] = mapped_column(String(20))

    receiver_name: Mapped[str] = mapped_column(String(30), nullable=False)
    receiver_phone: Mapped[str] = mapped_column(String(20), nullable=False)
    receiver_province: Mapped[str] = mapped_column(String(30), nullable=False)
    receiver_city: Mapped[str] = mapped_column(String(30), nullable=False)
    receiver_district: Mapped[str] = mapped_column(String(30), nullable=False)
    receiver_detail: Mapped[str] = mapped_column(String(120), nullable=False)

    buyer_note: Mapped[str | None] = mapped_column(String(200))
    admin_note: Mapped[str | None] = mapped_column(String(500))
    tracking_company: Mapped[str | None] = mapped_column(String(30))
    tracking_no: Mapped[str | None] = mapped_column(String(40))
    cancel_reason: Mapped[str | None] = mapped_column(String(200))
    cancelled_by: Mapped[str | None] = mapped_column(String(10))
    client_token: Mapped[str | None] = mapped_column(String(64))

    expire_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    paid_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    shipped_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    cancelled_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    refund_status: Mapped[str] = mapped_column(
        String(12), nullable=False, default=RefundStatus.NONE.value, server_default="none"
    )
    refund_reason: Mapped[str | None] = mapped_column(String(200))
    refund_requested_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    refund_reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    refund_reject_reason: Mapped[str | None] = mapped_column(String(200))
    refund_amount: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    refunded_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    items: Mapped[list["OrderItem"]] = relationship(
        back_populates="order", order_by="OrderItem.id", cascade="all, delete-orphan", lazy="selectin"
    )
    payments: Mapped[list["Payment"]] = relationship(
        back_populates="order", order_by="Payment.id", lazy="selectin"
    )

    @property
    def is_closed(self) -> bool:
        return self.status in (OrderStatus.CANCELLED.value, OrderStatus.REFUNDED.value)


class OrderItem(Base, CreatedAtMixin):
    __tablename__ = "order_items"
    __table_args__ = (
        CheckConstraint("quantity BETWEEN 1 AND 99", name="quantity_valid"),
        CheckConstraint("subtotal = unit_price * quantity", name="subtotal_valid"),
        Index("idx_order_items_order", "order_id"),
        Index("idx_order_items_sku", "sku_id"),
        Index("idx_order_items_product", "product_id"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    order_id: Mapped[int] = mapped_column(IdType, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False)
    product_id: Mapped[int] = mapped_column(
        IdType, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False
    )
    sku_id: Mapped[int] = mapped_column(IdType, ForeignKey("skus.id", ondelete="RESTRICT"), nullable=False)
    title: Mapped[str] = mapped_column(String(60), nullable=False)
    product_type: Mapped[str] = mapped_column(String(10), nullable=False)
    sale_mode: Mapped[str] = mapped_column(String(10), nullable=False)
    specs_text: Mapped[str] = mapped_column(String(120), nullable=False, default="", server_default="")
    spec_values: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    image_url: Mapped[str | None] = mapped_column(String(500))
    unit_price: Mapped[int] = mapped_column(Integer, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    subtotal: Mapped[int] = mapped_column(Integer, nullable=False)
    estimated_ship_at: Mapped[date | None] = mapped_column(Date)
    stock_deducted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=true())
    restocked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())

    order: Mapped[Order] = relationship(back_populates="items")


class Payment(Base, TimestampMixin):
    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("status IN ('pending','success','failed','refunded')", name="status_valid"),
        Index("idx_payments_order", "order_id"),
        Index(
            "uk_payments_order_active",
            "order_id",
            unique=True,
            postgresql_where=text("status = 'success'"),
            sqlite_where=text("status = 'success'"),
        ),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    payment_no: Mapped[str] = mapped_column(String(40), nullable=False, unique=True)
    order_id: Mapped[int] = mapped_column(IdType, ForeignKey("orders.id", ondelete="RESTRICT"), nullable=False)
    user_id: Mapped[int] = mapped_column(IdType, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    method: Mapped[str] = mapped_column(String(20), nullable=False, default="mock", server_default="mock")
    status: Mapped[str] = mapped_column(
        String(10), nullable=False, default=PaymentStatus.PENDING.value, server_default="pending"
    )
    transaction_id: Mapped[str | None] = mapped_column(String(64))
    paid_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    order: Mapped[Order] = relationship(back_populates="payments")


class InventoryLog(Base, CreatedAtMixin):
    __tablename__ = "inventory_logs"
    __table_args__ = (
        CheckConstraint(
            "type IN ('order_deduct','order_release','refund_restock','admin_adjust')",
            name="type_valid",
        ),
        Index("idx_inventory_sku_created", "sku_id", "created_at"),
        Index("idx_inventory_order", "order_id"),
        Index("idx_inventory_type_created", "type", "created_at"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    sku_id: Mapped[int] = mapped_column(IdType, ForeignKey("skus.id", ondelete="RESTRICT"), nullable=False)
    product_id: Mapped[int] = mapped_column(
        IdType, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False
    )
    order_id: Mapped[int | None] = mapped_column(IdType, ForeignKey("orders.id", ondelete="SET NULL"))
    type: Mapped[str] = mapped_column(String(20), nullable=False, default=InventoryLogType.ADMIN_ADJUST.value)
    delta: Mapped[int] = mapped_column(Integer, nullable=False)
    stock_after: Mapped[int] = mapped_column(Integer, nullable=False)
    operator_admin_id: Mapped[int | None] = mapped_column(
        IdType, ForeignKey("admin_users.id", ondelete="SET NULL")
    )
    note: Mapped[str | None] = mapped_column(String(200))
