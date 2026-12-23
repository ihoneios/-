from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.timeutil import iso_utc
from app.models.enums import ProductStatus, ProductType, SaleMode
from app.schemas.common import ORMModel, UTCDT, UTCDTNullable

# 对外字段名沿用 API.md / 前端契约：
#   studio_name -> DB products.circle_name，description -> DB products.detail_html
# v3.0 已移除 ip / character / tags，分类支持两级（level 为生成列，只读）。


class CategoryBrief(BaseModel):
    id: int
    name: str
    level: int | None = None
    parent_id: int | None = None


class CategoryNode(BaseModel):
    id: int
    name: str
    parent_id: int | None = None
    level: int | None = None
    sort_order: int = 0
    is_active: bool = True
    children: list["CategoryNode"] = Field(default_factory=list)


CategoryNode.model_rebuild()


class CategoryAdminOut(ORMModel):
    id: int
    name: str
    parent_id: int | None = None
    level: int | None = None
    sort_order: int
    is_active: bool
    product_count: int = 0
    created_at: UTCDT
    updated_at: UTCDT


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    parent_id: int | None = None
    sort_order: int = Field(default=0, ge=0, le=9999)
    is_active: bool = True


class CategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=30)
    parent_id: int | None = None
    sort_order: int | None = Field(default=None, ge=0, le=9999)
    is_active: bool | None = None


class ProductCard(BaseModel):
    id: int
    title: str
    subtitle: str | None = None
    product_type: ProductType
    sale_mode: SaleMode
    cover_url: str
    price_min: int
    price_max: int
    original_price: int | None = None
    category: CategoryBrief
    sold_out: bool
    sales_count: int
    presale_end_at: UTCDTNullable = None
    presale_ended: bool = False
    estimated_ship_at: date | None = None
    is_featured: bool
    created_at: UTCDT


class SkuPublic(BaseModel):
    id: int
    product_id: int | None = None
    spec_values: dict[str, str]
    specs_text: str
    price: int
    original_price: int | None = None
    stock: int
    unlimited_stock: bool
    available: bool
    image_url: str | None = None
    sku_code: str | None = None
    is_active: bool = True
    sort_order: int = 0


class ProductSpecOut(ORMModel):
    id: int
    name: str
    values: list[str]
    sort_order: int


class ProductDetail(ProductCard):
    images: list[str] = Field(default_factory=list)
    description: str | None = None
    purchase_notice: str | None = None
    studio_name: str | None = None
    is_favorited: bool = False
    view_count: int
    specs: list[ProductSpecOut] = Field(default_factory=list)
    skus: list[SkuPublic] = Field(default_factory=list)
    related_products: list[ProductCard] = Field(default_factory=list)


class AdminProductListItem(BaseModel):
    id: int
    title: str
    subtitle: str | None = None
    cover_url: str
    product_type: ProductType
    sale_mode: SaleMode
    status: ProductStatus
    category: CategoryBrief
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
    studio_name: str | None = None
    description: str | None = None
    purchase_notice: str | None = None
    estimated_ship_at: date | None = None
    sort_weight: int
    published_at: UTCDTNullable = None
    created_at: UTCDT
    images: list[str] = Field(default_factory=list)
    specs: list[ProductSpecOut] = Field(default_factory=list)
    skus: list[SkuPublic] = Field(default_factory=list)
    stock_warning: str | None = None


class ProductImageIn(BaseModel):
    url: str = Field(min_length=1, max_length=500)
    sort_order: int = Field(default=0, ge=0, le=999)


class ProductSpecIn(BaseModel):
    id: int | None = None
    name: str = Field(min_length=1, max_length=20)
    values: list[str] = Field(min_length=1, max_length=10)
    sort_order: int = Field(default=0, ge=0, le=99)


class ProductSkuIn(BaseModel):
    id: int | None = None
    spec_values: dict[str, str] = Field(default_factory=dict)
    price: int = Field(ge=1, le=9_999_999)
    original_price: int | None = Field(default=None, ge=1, le=9_999_999)
    stock: int = Field(default=0, ge=0, le=999_999)
    unlimited_stock: bool = False
    image_url: str | None = Field(default=None, max_length=500)
    sku_code: str | None = Field(default=None, max_length=50)
    is_active: bool = True
    sort_order: int = Field(default=0, ge=0, le=9999)


class ProductUpsert(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=False)

    title: str = Field(min_length=1, max_length=60)
    subtitle: str | None = Field(default=None, max_length=100)
    studio_name: str | None = Field(default=None, max_length=50)
    product_type: ProductType = ProductType.DOUJIN
    sale_mode: SaleMode = SaleMode.IN_STOCK
    category_id: int = Field(ge=1)
    images: list[ProductImageIn] = Field(default_factory=list, max_length=10)
    description: str | None = Field(default=None, max_length=20_000)
    purchase_notice: str | None = Field(default=None, max_length=1000)
    presale_end_at: UTCDTNullable = None
    estimated_ship_at: date | None = None
    sort_weight: int = Field(default=0, ge=0, le=9999)
    is_featured: bool = False
    specs: list[ProductSpecIn] = Field(default_factory=list, max_length=2)
    skus: list[ProductSkuIn] = Field(default_factory=list, min_length=1, max_length=100)
    status: Literal["draft", "on_sale"] | None = None  # 仅 A23 新建时可指定

    @model_validator(mode="after")
    def _check_prices(self) -> "ProductUpsert":
        for idx, sku in enumerate(self.skus):
            if sku.original_price is not None and sku.original_price <= sku.price:
                raise ValueError(f"skus.{idx}.original_price 必须高于 price")
        return self


class ProductStatusUpdate(BaseModel):
    status: Literal["on_sale", "off_sale"]


class StockAdjustIn(BaseModel):
    stock: int | None = Field(default=None, ge=0, le=999_999)
    unlimited_stock: bool | None = None
    note: str | None = Field(default=None, max_length=200)

    @model_validator(mode="after")
    def _require_change(self) -> "StockAdjustIn":
        if self.stock is None and self.unlimited_stock is None:
            raise ValueError("stock 与 unlimited_stock 至少提供一项")
        return self


class FavoriteItem(BaseModel):
    product: ProductCard
    favored_at: UTCDT
    state: Literal["on_sale", "off_sale", "sold_out", "presale_ended"]


class FavoriteOut(BaseModel):
    product_id: int
    favored_at: UTCDT


class FavoriteCreateIn(BaseModel):
    product_id: int = Field(ge=1)


def utc_str(value: Any) -> str | None:
    """供服务层组装审计 detail 时使用。"""
    return iso_utc(value)
