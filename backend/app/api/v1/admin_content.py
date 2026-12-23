from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_admin
from app.db.session import get_db
from app.models.admin import AdminUser
from app.schemas.admin_ops import (
    AnnouncementAdminOut,
    AnnouncementCreate,
    AnnouncementUpdate,
    BannerAdminOut,
    BannerCreate,
    BannerUpdate,
)
from app.schemas.common import Page
from app.services import admin_content_service

router = APIRouter(prefix="/admin", tags=["后台 · 内容"])


# --------------------------------------------------------------------------
# 轮播图（A41–A44 / A52）
# --------------------------------------------------------------------------
@router.get("/banners", response_model=list[BannerAdminOut])
def admin_list_banners(
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_content_service.list_admin_banners(db)


@router.post("/banners", response_model=BannerAdminOut, status_code=status.HTTP_201_CREATED)
def admin_create_banner(
    data: BannerCreate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_content_service.create_banner(db, data, admin, ip=client_ip(request))


@router.get("/banners/{banner_id}", response_model=BannerAdminOut)
def admin_get_banner(
    banner_id: int,
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_content_service.get_admin_banner(db, banner_id)


@router.patch("/banners/{banner_id}", response_model=BannerAdminOut)
def admin_update_banner(
    banner_id: int,
    data: BannerUpdate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_content_service.update_banner(db, banner_id, data, admin, ip=client_ip(request))


@router.delete("/banners/{banner_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_banner(
    banner_id: int,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    admin_content_service.delete_banner(db, banner_id, admin, ip=client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --------------------------------------------------------------------------
# 公告（A45–A48 / A51）
# --------------------------------------------------------------------------
@router.get("/announcements", response_model=Page[AnnouncementAdminOut])
def admin_list_announcements(
    keyword: str | None = Query(None, max_length=60),
    is_active: bool | None = Query(None),
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(20, ge=1, le=100),
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    items, total = admin_content_service.list_admin_announcements(
        db, keyword=keyword, is_active=is_active, page=page, page_size=page_size
    )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.post(
    "/announcements", response_model=AnnouncementAdminOut, status_code=status.HTTP_201_CREATED
)
def admin_create_announcement(
    data: AnnouncementCreate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_content_service.create_announcement(db, data, admin, ip=client_ip(request))


@router.get("/announcements/{announcement_id}", response_model=AnnouncementAdminOut)
def admin_get_announcement(
    announcement_id: int,
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_content_service.get_admin_announcement(db, announcement_id)


@router.patch("/announcements/{announcement_id}", response_model=AnnouncementAdminOut)
def admin_update_announcement(
    announcement_id: int,
    data: AnnouncementUpdate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_content_service.update_announcement(
        db, announcement_id, data, admin, ip=client_ip(request)
    )


@router.delete("/announcements/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_announcement(
    announcement_id: int,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    admin_content_service.delete_announcement(db, announcement_id, admin, ip=client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
