from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field, field_validator

from app.models.enums import BannerLinkType, BannerTheme
from app.schemas.catalog import ProductCard
from app.schemas.common import ORMModel, UTCDT, UTCDTNullable


class BannerOut(ORMModel):
    """前台轮播（v3.0 无 image_url，由 theme 决定占位图方案）。"""

    id: int
    title: str
    eyebrow: str | None = None
    sub_copy: str | None = None
    theme: BannerTheme
    link_type: BannerLinkType
    link_url: str


class BannerAdminOut(BannerOut):
    sort_order: int
    start_at: UTCDTNullable = None
    end_at: UTCDTNullable = None
    is_active: bool
    created_at: UTCDT
    updated_at: UTCDT


class BannerCreate(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    eyebrow: str | None = Field(default=None, max_length=40)
    sub_copy: str | None = Field(default=None, max_length=80)
    theme: BannerTheme = BannerTheme.A
    link_type: BannerLinkType = BannerLinkType.PAGE
    link_url: str = Field(min_length=1, max_length=200)
    sort_order: int = Field(default=0, ge=0, le=9999)
    start_at: UTCDTNullable = None
    end_at: UTCDTNullable = None
    is_active: bool = True


class BannerUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=60)
    eyebrow: str | None = Field(default=None, max_length=40)
    sub_copy: str | None = Field(default=None, max_length=80)
    theme: BannerTheme | None = None
    link_type: BannerLinkType | None = None
    link_url: str | None = Field(default=None, min_length=1, max_length=200)
    sort_order: int | None = Field(default=None, ge=0, le=9999)
    start_at: UTCDTNullable = None
    end_at: UTCDTNullable = None
    is_active: bool | None = None


class AnnouncementBrief(ORMModel):
    id: int
    title: str
    is_pinned: bool
    published_at: UTCDT


class AnnouncementDetail(AnnouncementBrief):
    content: str


class AnnouncementAdminOut(AnnouncementDetail):
    is_active: bool
    created_at: UTCDT
    updated_at: UTCDT


class AnnouncementCreate(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    content: str = Field(min_length=1, max_length=5000)
    is_pinned: bool = False
    is_active: bool = True
    published_at: UTCDTNullable = None


class AnnouncementUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=60)
    content: str | None = Field(default=None, min_length=1, max_length=5000)
    is_pinned: bool | None = None
    is_active: bool | None = None
    published_at: UTCDTNullable = None


class PublicSettings(BaseModel):
    site_name: str
    logo_url: str | None = None
    shipping_fee: int
    free_shipping_threshold: int
    contact: str
    disclaimer: str
    icp_no: str
    presale_notice: str = ""


class SettingsUpdateIn(BaseModel):
    settings: dict[str, Any]


class HomeOut(BaseModel):
    settings: PublicSettings
    banners: list[BannerOut]
    categories: list[dict[str, Any]]
    new_products: list[ProductCard]
    hot_products: list[ProductCard]
    presale_products: list[ProductCard]


class PresaleZone(BaseModel):
    tab: str
    notice: str
    items: list[ProductCard]
    total: int
    page: int
    page_size: int


class UploadOut(BaseModel):
    url: str
    width: int
    height: int
    size: int
