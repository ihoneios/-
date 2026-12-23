from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.deps import client_ip, require_super_admin
from app.db.session import get_db
from app.models.admin import AdminUser
from app.schemas.admin_ops import (
    AdminAccountCreate,
    AdminAccountOut,
    AdminAccountUpdate,
    AdminPasswordResetIn,
)
from app.services import admin_account_service

router = APIRouter(prefix="/admin/accounts", tags=["后台 · 管理员账号"])


@router.get("", response_model=list[AdminAccountOut])
def admin_list_accounts(
    _: AdminUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    return admin_account_service.list_accounts(db)


@router.post("", response_model=AdminAccountOut, status_code=status.HTTP_201_CREATED)
def admin_create_account(
    data: AdminAccountCreate,
    request: Request,
    admin: AdminUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    return admin_account_service.create_account(db, data, admin, ip=client_ip(request))


@router.patch("/{account_id}", response_model=AdminAccountOut)
def admin_update_account(
    account_id: int,
    data: AdminAccountUpdate,
    request: Request,
    admin: AdminUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    return admin_account_service.update_account(
        db, account_id, data, admin, ip=client_ip(request)
    )


@router.put("/{account_id}/password", status_code=status.HTTP_204_NO_CONTENT)
def admin_reset_account_password(
    account_id: int,
    data: AdminPasswordResetIn,
    request: Request,
    admin: AdminUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    admin_account_service.reset_account_password(
        db, account_id, data, admin, ip=client_ip(request)
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
