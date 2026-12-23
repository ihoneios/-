from __future__ import annotations

from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import utcnow
from app.models.content import Announcement, Banner
from app.services import product_service, settings_service, taxonomy_service


def list_banners(db: Session) -> list[Banner]:
    now = utcnow()
    stmt = (
        select(Banner)
        .where(
            Banner.is_active.is_(True),
            or_(Banner.start_at.is_(None), Banner.start_at <= now),
            or_(Banner.end_at.is_(None), Banner.end_at >= now),
        )
        .order_by(Banner.sort_order, Banner.id)
    )
    return list(db.scalars(stmt).all())


def list_public_announcements(db: Session, page: int = 1, page_size: int = 20) -> tuple[list[Announcement], int]:
    now = utcnow()
    conds = [Announcement.is_active.is_(True), Announcement.published_at <= now]
    total = db.scalar(select(func.count(Announcement.id)).where(*conds)) or 0
    stmt = (
        select(Announcement)
        .where(*conds)
        .order_by(Announcement.is_pinned.desc(), Announcement.published_at.desc(), Announcement.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return list(db.scalars(stmt).all()), int(total)


def get_public_announcement(db: Session, announcement_id: int) -> Announcement:
    now = utcnow()
    row = db.scalar(
        select(Announcement).where(
            Announcement.id == announcement_id,
            Announcement.is_active.is_(True),
            Announcement.published_at <= now,
        )
    )
    if row is None:
        raise AppError(404, "NOT_FOUND", "公告不存在或已下线")
    return row


def get_home(db: Session) -> dict[str, Any]:
    now = utcnow()
    announcements = db.scalars(
        select(Announcement)
        .where(Announcement.is_active.is_(True), Announcement.published_at <= now)
        .order_by(Announcement.is_pinned.desc(), Announcement.published_at.desc(), Announcement.id.desc())
        .limit(3)
    ).all()
    featured, _ = product_service.list_public_products(
        db, is_featured=True, sort="default", page=1, page_size=8
    )
    presale, _ = product_service.list_public_products(
        db, sale_mode="presale", sort="default", page=1, page_size=8
    )
    return {
        "settings": settings_service.get_public_settings(db),
        "banners": list_banners(db),
        "announcements": list(announcements),
        "categories": taxonomy_service.list_public_categories(db),
        "ips": taxonomy_service.list_public_ips(db),
        "featured_products": featured,
        "presale_products": presale,
    }
