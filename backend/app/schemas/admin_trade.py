"""后台交易、用户运营与看板 schema（API.md §3.3–3.5 / §4.7）。"""
from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import UserStatus
from app.schemas.common import UTCDT, UTCDTNullable
from app.schemas.trade import OrderDetailOut, OrderItemPreviewOut

TRACKING_NO_PATTERN = r"^[A-Za-z0-9-]+$"


# --------------------------------------------------------------------------
# 后台订单动作入参（A31–A36）
# --------------------------------------------------------------------------
class OrderShipIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    tracking_company: str = Field(min_length=1, max_length=30)
    tracking_no: str = Field(min_length=1, max_length=40, pattern=TRACKING_NO_PATTERN)


class RefundApproveIn(BaseModel):
    restock: bool = True


class RefundRejectIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    reason: str = Field(min_length=1, max_length=200)

    @field_validator("reason")
    @classmethod
    def _reason(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("拒绝原因不能为空")
        return v


class OrderCloseIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    reason: str = Field(min_length=1, max_length=200)

    @field_validator("reason")
    @classmethod
    def _reason(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("关闭原因不能为空")
        return v


class OrderNoteIn(BaseModel):
    admin_note: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _check(self) -> "OrderNoteIn":
        if "admin_note" not in self.model_fields_set:
            raise ValueError("admin_note 字段必填，传 null 或空字符串表示清除")
        if isinstance(self.admin_note, str):
            self.admin_note = self.admin_note.strip() or None
        return self


# --------------------------------------------------------------------------
# 后台订单响应（A29 / A30 / A37）
# --------------------------------------------------------------------------
class AdminOrderUserOut(BaseModel):
    id: int
    email: str | None = None
    nickname: str


class AdminPaymentOut(BaseModel):
    payment_no: str
    method: str
    status: str
    amount: int
    transaction_id: str | None = None
    paid_at: UTCDTNullable = None


class AdminOrderListItemOut(BaseModel):
    order_no: str
    status: str
    refund_status: str
    user: AdminOrderUserOut
    items_summary: list[OrderItemPreviewOut] = Field(default_factory=list)
    item_count: int
    payable_amount: int
    paid_amount: int
    created_at: UTCDT
    paid_at: UTCDTNullable = None
    allowed_actions: list[str] = Field(default_factory=list)


class AdminOrderSummaryOut(BaseModel):
    pending_ship: int
    refund_requested: int


class AdminOrderListOut(BaseModel):
    items: list[AdminOrderListItemOut]
    total: int
    page: int
    page_size: int
    summary: AdminOrderSummaryOut


class AdminOrderDetailOut(OrderDetailOut):
    user: AdminOrderUserOut
    refund_status: str
    admin_note: str | None = None
    cancelled_by: str | None = None
    payments: list[AdminPaymentOut] = Field(default_factory=list)


class InventoryLogProductOut(BaseModel):
    id: int
    title: str


class InventoryLogSkuOut(BaseModel):
    id: int
    specs_text: str
    product: InventoryLogProductOut


class InventoryLogOperatorOut(BaseModel):
    id: int
    username: str | None = None


class InventoryLogItemOut(BaseModel):
    id: int
    created_at: UTCDT
    type: str
    delta: int
    stock_after: int
    note: str | None = None
    sku: InventoryLogSkuOut
    order_no: str | None = None
    operator: InventoryLogOperatorOut | None = None


# --------------------------------------------------------------------------
# 用户运营 A38–A40
# --------------------------------------------------------------------------
class CustomerListItemOut(BaseModel):
    id: int
    email: str | None = None
    nickname: str
    phone: str | None = None
    status: UserStatus
    order_count: int = 0
    total_paid_amount: int = 0
    last_login_at: UTCDTNullable = None
    created_at: UTCDT


class CustomerDetailOut(CustomerListItemOut):
    pass


class CustomerStatusIn(BaseModel):
    status: UserStatus


# --------------------------------------------------------------------------
# 数据看板 A05（含 v2.0 新增 product_count / order_count）
# --------------------------------------------------------------------------
class DashboardTrendPoint(BaseModel):
    date: date
    gmv: int
    order_count: int


class DashboardStatusCount(BaseModel):
    status: str
    count: int


class DashboardTopProduct(BaseModel):
    product_id: int
    title: str
    sold_quantity: int
    gmv: int


class DashboardOverviewOut(BaseModel):
    range: Literal["today", "7d", "30d"]
    product_count: int
    on_sale_product_count: int
    order_count: int
    paid_order_count: int
    gmv: int
    avg_order_value: int
    pending_ship_count: int
    refund_requested_count: int
    low_stock_sku_count: int
    sales_trend: list[DashboardTrendPoint]
    status_distribution: list[DashboardStatusCount]
    top_products: list[DashboardTopProduct]
