from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_admin
from app.db.session import get_db
from app.models.user import User
from app.schemas.catalog import CategoryAdminOut, CategoryCreate, CategoryUpdate
from app.services import taxonomy_service

router = APIRouter(prefix="/admin/categories", tags=["后台 · 分类"])


@router.get("", response_model=list[CategoryAdminOut])
def admin_list_categories(
    _: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.admin_list_categories(db)


@router.post("", response_model=CategoryAdminOut, status_code=status.HTTP_201_CREATED)
def admin_create_category(
    data: CategoryCreate,
    request: Request,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.create_category(db, data, admin, ip=client_ip(request))


@router.patch("/{category_id}", response_model=CategoryAdminOut)
def admin_update_category(
    category_id: int,
    data: CategoryUpdate,
    request: Request,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return taxonomy_service.update_category(db, category_id, data, admin, ip=client_ip(request))


@router.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_category(
    category_id: int,
    request: Request,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    taxonomy_service.delete_category(db, category_id, admin, ip=client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
