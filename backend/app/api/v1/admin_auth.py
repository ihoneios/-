from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_admin
from app.db.session import get_db
from app.models.user import User
from app.schemas.auth import (
    AdminLoginIn,
    AdminOut,
    AdminTokenPair,
    PasswordChangeIn,
    RefreshIn,
    RefreshOut,
)
from app.services import auth_service

router = APIRouter(prefix="/admin/auth", tags=["后台 · 认证"])


@router.post("/login", response_model=AdminTokenPair)
def admin_login(data: AdminLoginIn, request: Request, db: Session = Depends(get_db)):
    return auth_service.admin_login(db, data, ip=client_ip(request))


@router.post("/refresh", response_model=RefreshOut)
def admin_refresh(data: RefreshIn, db: Session = Depends(get_db)):
    return auth_service.refresh_admin(db, data.refresh_token)


@router.get("/me", response_model=AdminOut)
def admin_me(admin: User = Depends(get_current_admin)):
    return admin


@router.put("/password", status_code=status.HTTP_204_NO_CONTENT)
def admin_change_password(
    data: PasswordChangeIn,
    request: Request,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    auth_service.change_admin_password(db, admin, data, ip=client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
