from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_admin
from app.db.session import get_db
from app.models.admin import AdminUser
from app.schemas.admin import (
    AdminOrderDetailOut,
    AdminOrderListOut,
    InventoryLogItemOut,
    OrderCloseIn,
    OrderNoteIn,
    OrderShipIn,
    RefundApproveIn,
    RefundRejectIn,
)
from app.schemas.common import Page
from app.services import admin_order_service

router = APIRouter(prefix="/admin", tags=["后台 · 订单"])

OrderStatusFilter = Literal[
    "all", "pending_payment", "paid", "shipped", "completed", "cancelled", "refunded", "closed"
]
RefundStatusFilter = Literal["all", "none", "requested", "rejected", "completed"]
InventoryLogTypeFilter = Literal["order_deduct", "order_release", "refund_restock", "admin_adjust"]


@router.get("/orders", response_model=AdminOrderListOut)
def admin_list_orders(
    keyword: str | None = Query(None, max_length=60),
    status_filter: OrderStatusFilter | None = Query(None, alias="status"),
    refund_status: RefundStatusFilter | None = Query(None),
    user_id: int | None = Query(None, ge=1),
    product_keyword: str | None = Query(None, max_length=60),
    created_from: datetime | None = Query(None),
    created_to: datetime | None = Query(None),
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(20, ge=1, le=100),
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_order_service.admin_list_orders(
        db,
        keyword=keyword,
        status=status_filter,
        refund_status=refund_status,
        user_id=user_id,
        product_keyword=product_keyword,
        created_from=created_from,
        created_to=created_to,
        page=page,
        page_size=page_size,
    )


@router.get("/orders/{order_no}", response_model=AdminOrderDetailOut)
def admin_get_order(
    order_no: str,
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_order_service.admin_get_order(db, order_no)


@router.post("/orders/{order_no}/ship", response_model=AdminOrderDetailOut)
def admin_ship_order(
    order_no: str,
    data: OrderShipIn,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_order_service.ship_order(db, order_no, data, admin, ip=client_ip(request))


@router.post("/orders/{order_no}/refund/approve", response_model=AdminOrderDetailOut)
def admin_approve_refund(
    order_no: str,
    request: Request,
    data: RefundApproveIn | None = None,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_order_service.approve_refund(
        db, order_no, data or RefundApproveIn(), admin, ip=client_ip(request)
    )


@router.post("/orders/{order_no}/refund/reject", response_model=AdminOrderDetailOut)
def admin_reject_refund(
    order_no: str,
    data: RefundRejectIn,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_order_service.reject_refund(db, order_no, data, admin, ip=client_ip(request))


@router.post("/orders/{order_no}/close", response_model=AdminOrderDetailOut)
def admin_close_order(
    order_no: str,
    data: OrderCloseIn,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_order_service.close_order(db, order_no, data, admin, ip=client_ip(request))


@router.post("/orders/{order_no}/complete", response_model=AdminOrderDetailOut)
def admin_complete_order(
    order_no: str,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_order_service.complete_order(db, order_no, admin, ip=client_ip(request))


@router.patch("/orders/{order_no}/note", response_model=AdminOrderDetailOut)
def admin_update_order_note(
    order_no: str,
    data: OrderNoteIn,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return admin_order_service.update_note(db, order_no, data, admin, ip=client_ip(request))


@router.get("/inventory-logs", response_model=Page[InventoryLogItemOut])
def admin_list_inventory_logs(
    sku_id: int | None = Query(None, ge=1),
    product_id: int | None = Query(None, ge=1),
    order_no: str | None = Query(None, max_length=32),
    type_filter: InventoryLogTypeFilter | None = Query(None, alias="type"),
    date_from: datetime | None = Query(None),
    date_to: datetime | None = Query(None),
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(20, ge=1, le=100),
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    items, total = admin_order_service.list_inventory_logs(
        db,
        sku_id=sku_id,
        product_id=product_id,
        order_no=order_no,
        log_type=type_filter,
        date_from=date_from,
        date_to=date_to,
        page=page,
        page_size=page_size,
    )
    return {"items": items, "total": total, "page": page, "page_size": page_size}
