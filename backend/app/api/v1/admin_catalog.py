from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_admin
from app.db.session import get_db
from app.models.admin import AdminUser
from app.schemas.admin import (
    CategoryAdminOut,
    CategoryCreate,
    CategoryUpdate,
    CharacterAdminOut,
    CharacterCreate,
    CharacterUpdate,
    IpAdminOut,
    IpCreate,
    IpUpdate,
    TagAdminOut,
    TagCreate,
    TagUpdate,
)
from app.services import taxonomy_service

router = APIRouter(prefix="/admin", tags=["后台 · 商品中心"])


# ----------------------------- 分类 -----------------------------
@router.get("/categories", response_model=list[CategoryAdminOut])
def admin_list_categories(
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.admin_list_categories(db)


@router.post("/categories", response_model=CategoryAdminOut, status_code=status.HTTP_201_CREATED)
def admin_create_category(
    data: CategoryCreate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.create_category(db, data, admin, ip=client_ip(request))


@router.patch("/categories/{category_id}", response_model=CategoryAdminOut)
def admin_update_category(
    category_id: int,
    data: CategoryUpdate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.update_category(db, category_id, data, admin, ip=client_ip(request))


@router.delete("/categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_category(
    category_id: int,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    taxonomy_service.delete_category(db, category_id, admin, ip=client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----------------------------- IP 与角色 -----------------------------
@router.get("/ips", response_model=list[IpAdminOut])
def admin_list_ips(
    keyword: str | None = Query(None, max_length=60),
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.admin_list_ips(db, keyword=keyword)


@router.post("/ips", response_model=IpAdminOut, status_code=status.HTTP_201_CREATED)
def admin_create_ip(
    data: IpCreate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.create_ip(db, data, admin, ip=client_ip(request))


@router.patch("/ips/{ip_id}", response_model=IpAdminOut)
def admin_update_ip(
    ip_id: int,
    data: IpUpdate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.update_ip(db, ip_id, data, admin, ip=client_ip(request))


@router.delete("/ips/{ip_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_ip(
    ip_id: int,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    taxonomy_service.delete_ip(db, ip_id, admin, ip=client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/characters", response_model=CharacterAdminOut, status_code=status.HTTP_201_CREATED)
def admin_create_character(
    data: CharacterCreate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.create_character(db, data, admin, ip=client_ip(request))


@router.patch("/characters/{character_id}", response_model=CharacterAdminOut)
def admin_update_character(
    character_id: int,
    data: CharacterUpdate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.update_character(db, character_id, data, admin, ip=client_ip(request))


@router.delete("/characters/{character_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_character(
    character_id: int,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    taxonomy_service.delete_character(db, character_id, admin, ip=client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ----------------------------- 标签 -----------------------------
@router.get("/tags", response_model=list[TagAdminOut])
def admin_list_tags(
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.admin_list_tags(db)


@router.post("/tags", response_model=TagAdminOut, status_code=status.HTTP_201_CREATED)
def admin_create_tag(
    data: TagCreate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.create_tag(db, data, admin, ip=client_ip(request))


@router.patch("/tags/{tag_id}", response_model=TagAdminOut)
def admin_update_tag(
    tag_id: int,
    data: TagUpdate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.update_tag(db, tag_id, data, admin, ip=client_ip(request))


@router.delete("/tags/{tag_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_tag(
    tag_id: int,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    taxonomy_service.delete_tag(db, tag_id, admin, ip=client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
