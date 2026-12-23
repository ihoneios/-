from __future__ import annotations

from datetime import date

from pydantic import BaseModel, Field, computed_field

from app.models.enums import ProductType, SaleMode
from app.schemas.common import ORMModel, UTCDT, UTCDTNullable


class CategoryBrief(ORMModel):
    id: int
    name: str


class CategoryNode(BaseModel):
    id: int
    name: str
    parent_id: int | None = None
    children: list["CategoryNode"] = Field(default_factory=list)


class CharacterBrief(ORMModel):
    id: int
    name: str


class IpBrief(ORMModel):
    id: int
    name: str


class IpOut(ORMModel):
    id: int
    name: str
    cover_url: str | None = None
    characters: list[CharacterBrief] = Field(default_factory=list)


class TagBrief(ORMModel):
    id: int
    name: str


class ProductCard(ORMModel):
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
    ip: IpBrief | None = None
    character: CharacterBrief | None = None
    tags: list[TagBrief] = Field(default_factory=list)
    sold_out: bool
    sales_count: int
    presale_end_at: UTCDTNullable = None
    presale_ended: bool = False
    estimated_ship_at: date | None = None
    is_featured: bool
    created_at: UTCDT


class SkuPublic(ORMModel):
    id: int
    spec_values: dict[str, str]
    specs_text: str
    price: int
    original_price: int | None = None
    stock: int
    unlimited_stock: bool
    available: bool
    image_url: str | None = None
    sku_code: str | None = None


class ProductSpecOut(ORMModel):
    id: int
    name: str
    values: list[str]
    sort_order: int


class ProductDetail(ProductCard):
    images: list[str] = Field(validation_alias="image_urls")
    description: str | None = None
    purchase_notice: str | None = None
    studio_name: str | None = None
    is_favorited: bool = False
    view_count: int
    specs: list[ProductSpecOut] = Field(default_factory=list)
    skus: list[SkuPublic] = Field(default_factory=list, validation_alias="public_skus")
    related_products: list[ProductCard] = Field(default_factory=list)


class BannerOut(ORMModel):
    id: int
    title: str
    image_url: str
    link_url: str | None = None


class AnnouncementBrief(ORMModel):
    id: int
    title: str
    is_pinned: bool
    published_at: UTCDT


class AnnouncementDetail(AnnouncementBrief):
    content: str


class PublicSettings(BaseModel):
    site_name: str
    logo_url: str | None = None
    shipping_fee: int
    free_shipping_threshold: int
    contact: str
    disclaimer: str
    icp_no: str
    presale_notice: str = ""


class HomeOut(BaseModel):
    settings: PublicSettings
    banners: list[BannerOut]
    announcements: list[AnnouncementBrief]
    categories: list[CategoryNode]
    ips: list[IpOut]
    featured_products: list[ProductCard]
    presale_products: list[ProductCard]
