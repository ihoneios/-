from __future__ import annotations

from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import utcnow
from app.models.catalog import Product
from app.models.content import Announcement, Banner
from app.models.enums import ProductStatus, SaleMode
from app.services import product_service, settings_service, taxonomy_service


def list_banners(db: Session) -> list[Banner]:
    now = utcnow()
    return list(
        db.scalars(
            select(Banner)
            .where(
                Banner.is_active.is_(True),
                or_(Banner.start_at.is_(None), Banner.start_at <= now),
                or_(Banner.end_at.is_(None), Banner.end_at >= now),
            )
            .order_by(Banner.sort_order, Banner.id)
        ).all()
    )


def list_public_announcements(
    db: Session, page: int = 1, page_size: int = 20
) -> tuple[list[Announcement], int]:
    now = utcnow()
    conds = [Announcement.is_active.is_(True), Announcement.published_at <= now]
    total = int(db.scalar(select(func.count(Announcement.id)).where(*conds)) or 0)
    rows = list(
        db.scalars(
            select(Announcement)
            .where(*conds)
            .order_by(
                Announcement.is_pinned.desc(), Announcement.published_at.desc(), Announcement.id.desc()
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    return rows, total


def get_public_announcement(db: Session, announcement_id: int) -> Announcement:
    row = db.scalar(
        select(Announcement).where(
            Announcement.id == announcement_id,
            Announcement.is_active.is_(True),
            Announcement.published_at <= utcnow(),
        )
    )
    if row is None:
        raise AppError(404, "NOT_FOUND", "公告不存在或已下线")
    return row


def get_home(db: Session) -> dict[str, Any]:
    """首页聚合（6 个字段，对应 UI/UX S01 楼层）。"""
    on_sale = Product.status == ProductStatus.ON_SALE.value
    now = utcnow()
    new_rows = db.scalars(
        select(Product).where(on_sale).order_by(Product.published_at.desc(), Product.id.desc()).limit(8)
    ).unique().all()
    hot_rows = db.scalars(
        select(Product)
        .where(on_sale)
        .order_by(Product.sales_count.desc(), Product.published_at.desc(), Product.id.desc())
        .limit(8)
    ).unique().all()
    presale_rows = db.scalars(
        select(Product)
        .where(
            on_sale,
            Product.sale_mode == SaleMode.PRESALE.value,
            Product.presale_end_at > now,
        )
        .order_by(Product.presale_end_at.asc(), Product.id.asc())
        .limit(4)
    ).unique().all()
    return {
        "settings": settings_service.get_public_settings(db),
        "banners": list_banners(db),
        "categories": taxonomy_service.list_public_categories(db),
        "new_products": [product_service.product_card(row) for row in new_rows],
        "hot_products": [product_service.product_card(row) for row in hot_rows],
        "presale_products": [
            product_service.product_card(row) for row in presale_rows if not row.is_presale_ended(now)
        ],
    }
