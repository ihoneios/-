from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import get_optional_user
from app.db.session import get_db
from app.models.enums import ProductType, SaleMode
from app.models.user import ProductFavorite, User
from app.schemas.catalog import (
    AnnouncementBrief,
    AnnouncementDetail,
    BannerOut,
    CategoryNode,
    HomeOut,
    IpOut,
    ProductCard,
    ProductDetail,
    PublicSettings,
    TagBrief,
)
from app.schemas.common import Page
from app.services import catalog_service, product_service, settings_service, taxonomy_service

router = APIRouter(tags=["前台 · 商品与内容"])

PAGE_SIZE = Query(20, ge=1, le=100)


@router.get("/home", response_model=HomeOut)
def home(db: Session = Depends(get_db)):
    return catalog_service.get_home(db)


@router.get("/settings/public", response_model=PublicSettings)
def public_settings(db: Session = Depends(get_db)):
    return settings_service.get_public_settings(db)


@router.get("/categories", response_model=list[CategoryNode])
def categories(db: Session = Depends(get_db)):
    return taxonomy_service.list_public_categories(db)


@router.get("/ips", response_model=list[IpOut])
def ips(db: Session = Depends(get_db)):
    return taxonomy_service.list_public_ips(db)


@router.get("/tags", response_model=list[TagBrief])
def tags(db: Session = Depends(get_db)):
    return taxonomy_service.list_public_tags(db)


@router.get("/banners", response_model=list[BannerOut])
def banners(db: Session = Depends(get_db)):
    return catalog_service.list_banners(db)


@router.get("/products", response_model=Page[ProductCard])
def list_products(
    keyword: str | None = Query(None, max_length=60),
    category_id: int | None = Query(None, ge=1),
    ip_id: int | None = Query(None, ge=1),
    character_id: int | None = Query(None, ge=1),
    tag_id: int | None = Query(None, ge=1),
    product_type: ProductType | None = None,
    sale_mode: SaleMode | None = None,
    is_featured: bool | None = None,
    sort: Literal["default", "latest", "price_asc", "price_desc", "sales"] = "default",
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = PAGE_SIZE,
    db: Session = Depends(get_db),
):
    items, total = product_service.list_public_products(
        db,
        keyword=keyword,
        category_id=category_id,
        ip_id=ip_id,
        character_id=character_id,
        tag_id=tag_id,
        product_type=product_type.value if product_type else None,
        sale_mode=sale_mode.value if sale_mode else None,
        is_featured=is_featured,
        sort=sort,
        page=page,
        page_size=page_size,
    )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/products/{product_id}", response_model=ProductDetail)
def product_detail(
    product_id: int,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    product = product_service.get_public_product(db, product_id)
    related = product_service.get_related_products(db, product, limit=4)
    detail = ProductDetail.model_validate(product)
    detail.related_products = [ProductCard.model_validate(item) for item in related]
    if user is not None:
        detail.is_favorited = (
            db.scalar(
                select(ProductFavorite.product_id).where(
                    ProductFavorite.user_id == user.id, ProductFavorite.product_id == product.id
                )
            )
            is not None
        )
    return detail


@router.get("/announcements", response_model=Page[AnnouncementBrief])
def list_announcements(
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = PAGE_SIZE,
    db: Session = Depends(get_db),
):
    items, total = catalog_service.list_public_announcements(db, page=page, page_size=page_size)
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/announcements/{announcement_id}", response_model=AnnouncementDetail)
def announcement_detail(announcement_id: int, db: Session = Depends(get_db)):
    return catalog_service.get_public_announcement(db, announcement_id)
