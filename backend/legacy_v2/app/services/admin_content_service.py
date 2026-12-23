from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import ensure_utc, iso_utc, utcnow
from app.models.admin import AdminUser
from app.models.content import Announcement, Banner
from app.schemas.admin_ops import (
    AnnouncementCreate,
    AnnouncementUpdate,
    BannerCreate,
    BannerUpdate,
)
from app.services.audit import log_action

MAX_ACTIVE_BANNERS = 10


def _validation_error(field: str, msg: str) -> AppError:
    return AppError(422, "VALIDATION_ERROR", "请求参数有误", details=[{"field": field, "msg": msg}])


def _diff(before: dict[str, Any], after: dict[str, Any]) -> dict[str, Any]:
    """生成审计用的字段级变更（时间转为 ISO UTC 字符串，便于 JSON 序列化）。"""
    changes: dict[str, Any] = {}
    for key, new in after.items():
        old = before.get(key)
        if isinstance(new, datetime) or isinstance(old, datetime):
            old_cmp, new_cmp = iso_utc(old), iso_utc(new)
        else:
            old_cmp, new_cmp = old, new
        if old_cmp != new_cmp:
            changes[key] = {"from": old_cmp, "to": new_cmp}
    return changes


# ==========================================================================
# 轮播图（A41–A44 / A52）
# ==========================================================================
def _get_banner(db: Session, banner_id: int) -> Banner:
    banner = db.get(Banner, banner_id)
    if banner is None:
        raise AppError(404, "BANNER_NOT_FOUND", "轮播图不存在")
    return banner


def _validate_time_window(start_at: datetime | None, end_at: datetime | None) -> None:
    if start_at is not None and end_at is not None and start_at >= end_at:
        raise _validation_error("end_at", "结束时间必须晚于开始时间")


def _check_banner_limit(db: Session, *, exclude_id: int | None = None) -> None:
    stmt = select(func.count(Banner.id)).where(Banner.is_active.is_(True))
    if exclude_id is not None:
        stmt = stmt.where(Banner.id != exclude_id)
    active = int(db.scalar(stmt) or 0)
    if active >= MAX_ACTIVE_BANNERS:
        raise AppError(
            409,
            "BANNER_LIMIT_EXCEEDED",
            f"启用中的轮播图不能超过 {MAX_ACTIVE_BANNERS} 个，请先停用或删除多余的轮播图",
        )


def list_admin_banners(db: Session) -> list[Banner]:
    return list(db.scalars(select(Banner).order_by(Banner.sort_order.asc(), Banner.id.asc())).all())


def get_admin_banner(db: Session, banner_id: int) -> Banner:
    return _get_banner(db, banner_id)


def create_banner(db: Session, data: BannerCreate, admin: AdminUser, ip: str | None) -> Banner:
    start_at = ensure_utc(data.start_at)
    end_at = ensure_utc(data.end_at)
    _validate_time_window(start_at, end_at)
    if data.is_active:
        _check_banner_limit(db)

    banner = Banner(
        title=data.title,
        image_url=data.image_url,
        link_url=data.link_url,
        sort_order=data.sort_order,
        is_active=data.is_active,
        start_at=start_at,
        end_at=end_at,
    )
    db.add(banner)
    db.flush()
    log_action(
        db,
        admin,
        "banner.create",
        "banner",
        banner.id,
        {"title": banner.title, "is_active": banner.is_active, "sort_order": banner.sort_order},
        ip,
    )
    db.commit()
    db.refresh(banner)
    return banner


def update_banner(
    db: Session, banner_id: int, data: BannerUpdate, admin: AdminUser, ip: str | None
) -> Banner:
    banner = _get_banner(db, banner_id)
    payload: dict[str, Any] = data.model_dump(exclude_unset=True)
    for key in ("start_at", "end_at"):
        if key in payload:
            payload[key] = ensure_utc(payload[key])

    before = {
        "title": banner.title,
        "image_url": banner.image_url,
        "link_url": banner.link_url,
        "sort_order": banner.sort_order,
        "is_active": banner.is_active,
        "start_at": banner.start_at,
        "end_at": banner.end_at,
    }
    after = {**before, **payload}
    _validate_time_window(after["start_at"], after["end_at"])
    if after["is_active"]:
        _check_banner_limit(db, exclude_id=banner.id)

    changes = _diff(before, after)
    if not changes:
        return banner
    for key, value in after.items():
        setattr(banner, key, value)
    log_action(db, admin, "banner.update", "banner", banner.id, changes, ip)
    db.commit()
    db.refresh(banner)
    return banner


def delete_banner(db: Session, banner_id: int, admin: AdminUser, ip: str | None) -> None:
    banner = _get_banner(db, banner_id)
    log_action(db, admin, "banner.delete", "banner", banner.id, {"title": banner.title}, ip)
    db.delete(banner)
    db.commit()


# ==========================================================================
# 公告（A45–A48 / A51）
# ==========================================================================
def _get_announcement(db: Session, announcement_id: int) -> Announcement:
    row = db.get(Announcement, announcement_id)
    if row is None:
        raise AppError(404, "ANNOUNCEMENT_NOT_FOUND", "公告不存在")
    return row


def list_admin_announcements(
    db: Session,
    *,
    keyword: str | None,
    is_active: bool | None,
    page: int,
    page_size: int,
) -> tuple[list[Announcement], int]:
    conditions = []
    kw = (keyword or "").strip()
    if kw:
        pattern = f"%{kw}%"
        conditions.append(or_(Announcement.title.ilike(pattern), Announcement.content.ilike(pattern)))
    if is_active is not None:
        conditions.append(Announcement.is_active.is_(is_active))

    total = int(db.scalar(select(func.count(Announcement.id)).where(*conditions)) or 0)
    rows = list(
        db.scalars(
            select(Announcement)
            .where(*conditions)
            .order_by(
                Announcement.is_pinned.desc(),
                Announcement.published_at.desc(),
                Announcement.id.desc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    return rows, total


def get_admin_announcement(db: Session, announcement_id: int) -> Announcement:
    return _get_announcement(db, announcement_id)


def create_announcement(
    db: Session, data: AnnouncementCreate, admin: AdminUser, ip: str | None
) -> Announcement:
    published_at = ensure_utc(data.published_at) or utcnow()
    row = Announcement(
        title=data.title,
        content=data.content,
        is_pinned=data.is_pinned,
        is_active=data.is_active,
        published_at=published_at,
    )
    db.add(row)
    db.flush()
    log_action(
        db,
        admin,
        "announcement.create",
        "announcement",
        row.id,
        {
            "title": row.title,
            "is_pinned": row.is_pinned,
            "is_active": row.is_active,
            "published_at": iso_utc(row.published_at),
        },
        ip,
    )
    db.commit()
    db.refresh(row)
    return row


def update_announcement(
    db: Session,
    announcement_id: int,
    data: AnnouncementUpdate,
    admin: AdminUser,
    ip: str | None,
) -> Announcement:
    row = _get_announcement(db, announcement_id)
    payload: dict[str, Any] = data.model_dump(exclude_unset=True)
    if "published_at" in payload:
        payload["published_at"] = ensure_utc(payload["published_at"])

    before = {
        "title": row.title,
        "content": row.content,
        "is_pinned": row.is_pinned,
        "is_active": row.is_active,
        "published_at": row.published_at,
    }
    after = {**before, **payload}
    changes = _diff(before, after)
    if not changes:
        return row
    # 正文可能很长，审计只记录字数变化
    if "content" in changes:
        changes["content"] = {
            "from_length": len(before["content"]),
            "to_length": len(after["content"]),
        }
    for key, value in after.items():
        setattr(row, key, value)
    log_action(db, admin, "announcement.update", "announcement", row.id, changes, ip)
    db.commit()
    db.refresh(row)
    return row


def delete_announcement(db: Session, announcement_id: int, admin: AdminUser, ip: str | None) -> None:
    row = _get_announcement(db, announcement_id)
    log_action(
        db, admin, "announcement.delete", "announcement", row.id, {"title": row.title}, ip
    )
    db.delete(row)
    db.commit()
