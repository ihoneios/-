from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.timeutil import utcnow
from app.models.enums import ProductType, SaleMode
from app.schemas.catalog import (
    CategoryBrief,
    CharacterBrief,
    IpBrief,
    ProductSpecOut,
    TagBrief,
)
from app.schemas.common import ORMModel, UTCDT, UTCDTNullable
from app.schemas.trade import OrderDetailOut, OrderItemPreviewOut


def _check_image_url(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if not (value.startswith("/") or value.startswith("http://") or value.startswith("https://")):
        raise ValueError("图片地址需为站内绝对路径或以 http(s):// 开头")
    return value


# --------------------------------------------------------------------------
# 分类 / IP / 角色 / 标签
# --------------------------------------------------------------------------
class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    # v2.0：分类一级平铺，保留字段用于显式拒绝非空 parent_id（400 VALIDATION_ERROR）
    parent_id: int | None = None
    sort_order: int = Field(default=0, ge=0, le=9999)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("分类名称不能为空")
        return v


class CategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=30)
    parent_id: int | None = None
    sort_order: int | None = Field(default=None, ge=0, le=9999)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            raise ValueError("分类名称不能为空")
        return v


class CategoryAdminOut(ORMModel):
    id: int
    name: str
    parent_id: int | None = None
    sort_order: int
    is_active: bool
    product_count: int = 0
    created_at: UTCDT
    updated_at: UTCDT


class IpCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    cover_url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=2000)
    sort_order: int = Field(default=0, ge=0, le=9999)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("IP 名称不能为空")
        return v

    @field_validator("cover_url")
    @classmethod
    def _cover(cls, v: str | None) -> str | None:
        return _check_image_url(v)

    @field_validator("description")
    @classmethod
    def _desc(cls, v: str | None) -> str | None:
        if v is not None:
            v = v.strip()
            if not v:
                return None
        return v


class IpUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    cover_url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=2000)
    sort_order: int | None = Field(default=None, ge=0, le=9999)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            raise ValueError("IP 名称不能为空")
        return v

    @field_validator("cover_url")
    @classmethod
    def _cover(cls, v: str | None) -> str | None:
        return _check_image_url(v)


class CharacterCreate(BaseModel):
    ip_id: int
    name: str = Field(min_length=1, max_length=60)
    sort_order: int = Field(default=0, ge=0, le=9999)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("角色名称不能为空")
        return v


class CharacterUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    sort_order: int | None = Field(default=None, ge=0, le=9999)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            raise ValueError("角色名称不能为空")
        return v


class CharacterAdminOut(ORMModel):
    id: int
    ip_id: int
    name: str
    sort_order: int
    is_active: bool


class IpAdminOut(ORMModel):
    id: int
    name: str
    cover_url: str | None = None
    description: str | None = None
    sort_order: int
    is_active: bool
    characters: list[CharacterAdminOut] = Field(default_factory=list)
    product_count: int = 0
    created_at: UTCDT
    updated_at: UTCDT


class TagCreate(BaseModel):
    name: str = Field(min_length=1, max_length=20)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("标签名称不能为空")
        return v


class TagUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=20)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("标签名称不能为空")
        return v


class TagAdminOut(ORMModel):
    id: int
    name: str
    product_count: int = 0


# --------------------------------------------------------------------------
# 后台商品
# --------------------------------------------------------------------------
class ProductImageIn(BaseModel):
    url: str = Field(min_length=1, max_length=500)
    sort_order: int = Field(default=0, ge=0, le=999)

    @field_validator("url")
    @classmethod
    def _url(cls, v: str) -> str:
        checked = _check_image_url(v)
        if checked is None:
            raise ValueError("图片地址不能为空")
        return checked


class ProductSpecIn(BaseModel):
    id: int | None = None
    name: str = Field(min_length=1, max_length=20)
    values: list[str] = Field(min_length=1, max_length=10)
    sort_order: int = Field(default=0, ge=0, le=99)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("规格名不能为空")
        return v

    @field_validator("values")
    @classmethod
    def _values(cls, values: list[str]) -> list[str]:
        cleaned: list[str] = []
        for raw in values:
            v = raw.strip()
            if not v:
                raise ValueError("规格值不能为空")
            if len(v) > 20:
                raise ValueError("单个规格值最长 20 个字符")
            if v in cleaned:
                raise ValueError(f"规格值重复：{v}")
            cleaned.append(v)
        return cleaned


class SkuIn(BaseModel):
    id: int | None = None
    spec_values: dict[str, str] = Field(default_factory=dict)
    price: int = Field(ge=1, le=9_999_999)
    original_price: int | None = Field(default=None, ge=1, le=99_999_999)
    stock: int = Field(default=0, ge=0, le=999_999)
    unlimited_stock: bool = False
    image_url: str | None = Field(default=None, max_length=500)
    sku_code: str | None = Field(default=None, max_length=50)
    is_active: bool = True
    sort_order: int = Field(default=0, ge=0, le=9999)

    @field_validator("image_url")
    @classmethod
    def _image(cls, v: str | None) -> str | None:
        return _check_image_url(v)

    @field_validator("sku_code")
    @classmethod
    def _code(cls, v: str | None) -> str | None:
        if v is not None:
            v = v.strip()
            if not v:
                return None
        return v

    @model_validator(mode="after")
    def _check_original_price(self) -> "SkuIn":
        if self.original_price is not None and self.original_price <= self.price:
            raise ValueError("划线价必须大于售价")
        return self


class ProductUpsert(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    subtitle: str | None = Field(default=None, max_length=100)
    product_type: ProductType
    sale_mode: SaleMode
    category_id: int
    ip_id: int | None = None
    character_id: int | None = None
    studio_name: str | None = Field(default=None, max_length=50)
    images: list[ProductImageIn] = Field(default_factory=list, max_length=10)
    description: str | None = Field(default=None, max_length=20000)
    purchase_notice: str | None = Field(default=None, max_length=2000)
    presale_end_at: datetime | None = None
    estimated_ship_at: date | None = None
    is_featured: bool = False
    sort_weight: int = Field(default=0, ge=0, le=9999)
    specs: list[ProductSpecIn] = Field(default_factory=list, max_length=2)
    skus: list[SkuIn] = Field(min_length=1, max_length=100)
    tag_ids: list[int] = Field(default_factory=list, max_length=20)
    status: Literal["draft", "on_sale"] | None = None

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("商品标题不能为空")
        return v

    @field_validator("subtitle", "studio_name", "description", "purchase_notice")
    @classmethod
    def _strip_optional(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        return v or None


class ProductStatusUpdate(BaseModel):
    status: Literal["on_sale", "off_sale"]


class StockAdjustIn(BaseModel):
    stock: int | None = Field(default=None, ge=0, le=999_999)
    unlimited_stock: bool | None = None
    note: str | None = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def _at_least_one(self) -> "StockAdjustIn":
        if self.stock is None and self.unlimited_stock is None:
            raise ValueError("stock 与 unlimited_stock 至少提供一项")
        return self


class SkuAdminOut(ORMModel):
    id: int
    product_id: int
    sku_code: str | None = None
    spec_values: dict[str, str]
    specs_text: str
    price: int
    original_price: int | None = None
    stock: int
    unlimited_stock: bool
    available: bool
    image_url: str | None = None
    is_active: bool
    sort_order: int


class AdminProductListItem(BaseModel):
    id: int
    title: str
    subtitle: str | None = None
    cover_url: str
    product_type: ProductType
    sale_mode: SaleMode
    status: str
    category: CategoryBrief
    ip: IpBrief | None = None
    price_min: int
    price_max: int
    total_stock: int
    has_unlimited: bool
    low_stock: bool
    sold_out: bool
    sales_count: int
    is_featured: bool
    presale_end_at: UTCDTNullable = None
    presale_ended: bool = False
    updated_at: UTCDT


class AdminProductDetail(AdminProductListItem):
    character: CharacterBrief | None = None
    studio_name: str | None = None
    description: str | None = None
    purchase_notice: str | None = None
    estimated_ship_at: date | None = None
    sort_weight: int
    published_at: UTCDTNullable = None
    created_at: UTCDT
    tags: list[TagBrief] = Field(default_factory=list)
    images: list[str] = Field(default_factory=list)
    specs: list[ProductSpecOut] = Field(default_factory=list)
    skus: list[SkuAdminOut] = Field(default_factory=list)


class SettingsUpdateIn(BaseModel):
    settings: dict[str, Any]


# --------------------------------------------------------------------------
# 后台订单（API.md §3.3 / §4.7）
# --------------------------------------------------------------------------
TRACKING_NO_PATTERN = r"^[A-Za-z0-9-]+$"


class OrderShipIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    tracking_company: str = Field(min_length=1, max_length=30)
    tracking_no: str = Field(min_length=1, max_length=40, pattern=TRACKING_NO_PATTERN)


class RefundApproveIn(BaseModel):
    restock: bool = True


class RefundRejectIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    reason: str = Field(min_length=1, max_length=200)


class OrderCloseIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    reason: str = Field(min_length=1, max_length=200)


class OrderNoteIn(BaseModel):
    admin_note: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _check(self) -> "OrderNoteIn":
        if "admin_note" not in self.model_fields_set:
            raise ValueError("admin_note 字段必填，传 null 或空字符串表示清除")
        if isinstance(self.admin_note, str):
            stripped = self.admin_note.strip()
            self.admin_note = stripped or None
        return self


class AdminOrderUserOut(BaseModel):
    id: int
    email: str
    nickname: str | None = None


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


# --------------------------------------------------------------------------
# 后台库存流水（API.md A37）
# --------------------------------------------------------------------------
class InventoryLogProductOut(BaseModel):
    id: int
    title: str


class InventoryLogSkuOut(BaseModel):
    id: int
    specs_text: str
    product: InventoryLogProductOut


class InventoryLogOperatorOut(BaseModel):
    id: int
    username: str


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
