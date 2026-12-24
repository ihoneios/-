"""前台交易 schema：购物车 U17–U22、地址 U23–U27、订单 U28–U35（API.md §2.3–2.5 / §4.3–4.5）。

与数据库 v3.0 对齐：订单不存 address_id，收货 6 列落文本快照；明细快照含
estimated_ship_at / stock_deducted / restocked 由服务层与 ORM 维护。
"""
from __future__ import annotations

from datetime import date
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.common import UTCDT, UTCDTNullable

PHONE_PATTERN = r"^1[3-9]\d{9}$"
POSTAL_CODE_PATTERN = r"^\d{6}$"


# ==========================================================================
# 购物车（API.md §2.3 / §4.3）
# ==========================================================================
class CartAddIn(BaseModel):
    sku_id: int = Field(ge=1)
    quantity: int = Field(default=1, ge=1, le=99)


class CartUpdateIn(BaseModel):
    quantity: int | None = Field(default=None, ge=1, le=99)
    selected: bool | None = None

    @model_validator(mode="after")
    def _require_one(self) -> "CartUpdateIn":
        if self.quantity is None and self.selected is None:
            raise ValueError("quantity 与 selected 至少填写一项")
        return self


class CartMergeItemIn(BaseModel):
    sku_id: int = Field(ge=1)
    quantity: int = Field(default=1, ge=1, le=99)


class CartMergeIn(BaseModel):
    items: list[CartMergeItemIn] = Field(default_factory=list, max_length=200)


class CartItemView(BaseModel):
    id: int
    sku_id: int
    product_id: int
    title: str
    cover_url: str
    specs_text: str
    price: int
    quantity: int
    subtotal: int
    selected: bool
    stock: int
    unlimited_stock: bool
    sale_mode: str
    presale_end_at: UTCDTNullable = None
    estimated_ship_at: date | None = None
    valid: bool
    invalid_reason: str | None = None


class CartView(BaseModel):
    items: list[CartItemView]
    total_quantity: int
    selected_quantity: int
    selected_goods_amount: int
    shipping_fee_rule: int
    free_shipping_threshold: int
    estimated_shipping_fee: int
    invalid_count: int


class MergeSkippedItem(BaseModel):
    sku_id: int
    reason: str


class CartMergeOut(BaseModel):
    cart: CartView
    merged: int
    skipped: list[MergeSkippedItem]


# ==========================================================================
# 收货地址（API.md §2.4）
# ==========================================================================
def _normalize_postal_code(value: Any) -> Any:
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


class AddressCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    receiver_name: str = Field(min_length=1, max_length=30)
    phone: str = Field(pattern=PHONE_PATTERN)
    province: str = Field(min_length=1, max_length=30)
    city: str = Field(min_length=1, max_length=30)
    district: str = Field(min_length=1, max_length=30)
    detail: str = Field(min_length=1, max_length=120)
    postal_code: str | None = Field(default=None, pattern=POSTAL_CODE_PATTERN)
    is_default: bool = False

    @field_validator("postal_code", mode="before")
    @classmethod
    def _postal(cls, v: Any) -> Any:
        return _normalize_postal_code(v)


class AddressUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    receiver_name: str | None = Field(default=None, min_length=1, max_length=30)
    phone: str | None = Field(default=None, pattern=PHONE_PATTERN)
    province: str | None = Field(default=None, min_length=1, max_length=30)
    city: str | None = Field(default=None, min_length=1, max_length=30)
    district: str | None = Field(default=None, min_length=1, max_length=30)
    detail: str | None = Field(default=None, min_length=1, max_length=120)
    postal_code: str | None = Field(default=None, pattern=POSTAL_CODE_PATTERN)
    is_default: bool | None = None

    @field_validator("postal_code", mode="before")
    @classmethod
    def _postal(cls, v: Any) -> Any:
        return _normalize_postal_code(v)

    @model_validator(mode="after")
    def _check(self) -> "AddressUpdate":
        if not self.model_fields_set:
            raise ValueError("至少需要修改一项")
        for name in ("receiver_name", "phone", "province", "city", "district", "detail", "is_default"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} 不能为空")
        return self


class AddressOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    receiver_name: str
    phone: str
    province: str
    city: str
    district: str
    detail: str
    postal_code: str | None = None
    is_default: bool


# ==========================================================================
# 订单（API.md §2.5 / §4.4 / §4.5）
# ==========================================================================
class BuyNowItemIn(BaseModel):
    sku_id: int = Field(ge=1)
    quantity: int = Field(default=1, ge=1, le=99)


class OrderPreviewIn(BaseModel):
    address_id: int | None = Field(default=None, ge=1)
    cart_item_ids: list[int] | None = Field(default=None, max_length=200)
    buy_now_items: list[BuyNowItemIn] | None = Field(default=None, max_length=200)
    buyer_note: str | None = Field(default=None, max_length=200)

    @field_validator("buyer_note")
    @classmethod
    def _note(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        return v or None


class OrderCreateIn(OrderPreviewIn):
    address_id: int = Field(ge=1)
    client_token: str = Field(min_length=1, max_length=64)

    @field_validator("client_token")
    @classmethod
    def _token(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("client_token 不能为空")
        return v


class OrderCancelIn(BaseModel):
    reason: str | None = Field(default=None, max_length=200)

    @field_validator("reason")
    @classmethod
    def _reason(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        return v or None


class OrderRefundIn(BaseModel):
    reason: str = Field(min_length=1, max_length=200)

    @field_validator("reason")
    @classmethod
    def _reason(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("退款原因不能为空")
        return v


class PreviewItemOut(BaseModel):
    sku_id: int
    product_id: int
    title: str
    product_type: str
    sale_mode: str
    specs_text: str
    image_url: str | None = None
    unit_price: int
    quantity: int
    subtotal: int
    estimated_ship_at: date | None = None
    available: bool
    available_stock: int
    unlimited_stock: bool


class OrderPreviewOut(BaseModel):
    items: list[PreviewItemOut]
    goods_amount: int
    shipping_fee: int
    payable_amount: int
    free_shipping_threshold: int
    shipping_fee_rule: int
    address: AddressOut | None = None


class OrderReceiverOut(BaseModel):
    name: str
    phone: str
    province: str
    city: str
    district: str
    detail: str


class OrderTrackingOut(BaseModel):
    company: str | None = None
    tracking_no: str | None = None
    shipped_at: UTCDTNullable = None


class OrderRefundOut(BaseModel):
    status: str
    reason: str | None = None
    reject_reason: str | None = None
    amount: int
    requested_at: UTCDTNullable = None
    reviewed_at: UTCDTNullable = None
    refunded_at: UTCDTNullable = None


class OrderPaymentOut(BaseModel):
    payment_no: str
    method: str
    status: str
    paid_at: UTCDTNullable = None
    transaction_id: str | None = None


class OrderItemOut(BaseModel):
    product_id: int
    sku_id: int
    title: str
    specs_text: str
    image_url: str | None = None
    product_type: str
    sale_mode: str
    unit_price: int
    quantity: int
    subtotal: int
    estimated_ship_at: date | None = None


class OrderDetailOut(BaseModel):
    order_no: str
    status: str
    goods_amount: int
    shipping_fee: int
    payable_amount: int
    paid_amount: int
    payment_method: str | None = None
    receiver: OrderReceiverOut
    buyer_note: str | None = None
    tracking: OrderTrackingOut | None = None
    expire_at: UTCDT
    server_time: UTCDT
    paid_at: UTCDTNullable = None
    shipped_at: UTCDTNullable = None
    completed_at: UTCDTNullable = None
    cancelled_at: UTCDTNullable = None
    cancel_reason: str | None = None
    refund: OrderRefundOut | None = None
    payment: OrderPaymentOut | None = None
    items: list[OrderItemOut]
    allowed_actions: list[str]
    created_at: UTCDT


class OrderItemPreviewOut(BaseModel):
    title: str
    specs_text: str
    image_url: str | None = None
    quantity: int


class OrderListItemOut(BaseModel):
    order_no: str
    status: str
    refund_status: str
    item_count: int
    items_preview: list[OrderItemPreviewOut]
    payable_amount: int
    paid_amount: int
    created_at: UTCDT
    allowed_actions: list[str]
