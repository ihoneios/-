from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.auth import (
    LoginIn,
    PasswordChangeIn,
    RefreshIn,
    RefreshOut,
    RegisterIn,
    TokenPair,
    UserOut,
    UserUpdateIn,
)
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["前台 · 认证"])
users_router = APIRouter(prefix="/users", tags=["前台 · 账户"])


@router.post("/register", response_model=TokenPair, status_code=status.HTTP_201_CREATED)
def register(data: RegisterIn, request: Request, db: Session = Depends(get_db)):
    return auth_service.register_user(db, data, ip=client_ip(request))


@router.post("/login", response_model=TokenPair)
def login(data: LoginIn, request: Request, db: Session = Depends(get_db)):
    return auth_service.login_user(db, data, ip=client_ip(request))


@router.post("/refresh", response_model=RefreshOut)
def refresh(data: RefreshIn, db: Session = Depends(get_db)):
    return auth_service.refresh_user(db, data.refresh_token)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@users_router.patch("/me", response_model=UserOut)
def update_me(
    data: UserUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return auth_service.update_user_profile(db, user, data)


@users_router.put("/me/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    data: PasswordChangeIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    auth_service.change_user_password(db, user, data)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
