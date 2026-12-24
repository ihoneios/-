"""后台用户运营路由 A38–A40（API.md §3.4）。"""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_admin
from app.db.session import get_db
from app.models.user import User
from app.schemas.admin_trade import CustomerDetailOut, CustomerListItemOut, CustomerStatusIn
from app.schemas.common import Page
from app.services import customer_service

router = APIRouter(prefix="/admin/customers", tags=["后台 · 用户"])

CustomerStatusFilter = Literal["all", "active", "disabled"]


@router.get("", response_model=Page[CustomerListItemOut])
def admin_list_customers(
    keyword: str | None = Query(None, max_length=60),
    status_filter: CustomerStatusFilter | None = Query(None, alias="status"),
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(20, ge=1, le=100),
    _: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    items, total = customer_service.list_customers(
        db, keyword=keyword, status=status_filter, page=page, page_size=page_size
    )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/{user_id}", response_model=CustomerDetailOut)
def admin_get_customer(
    user_id: int,
    _: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return customer_service.get_customer(db, user_id)


@router.put("/{user_id}/status", response_model=CustomerDetailOut)
def admin_update_customer_status(
    user_id: int,
    data: CustomerStatusIn,
    request: Request,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return customer_service.update_customer_status(
        db, user_id, data, admin, ip=client_ip(request)
    )
