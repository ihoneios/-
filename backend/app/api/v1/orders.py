"""前台订单与支付路由 U28–U35（API.md §2.5）。"""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import Page
from app.schemas.trade import (
    OrderCancelIn,
    OrderCreateIn,
    OrderDetailOut,
    OrderListItemOut,
    OrderPreviewIn,
    OrderPreviewOut,
    OrderRefundIn,
)
from app.services import order_service

router = APIRouter(prefix="/orders", tags=["前台 · 订单"])

OrderListStatus = Literal["all", "pending_payment", "paid", "shipped", "completed", "closed"]


@router.post("/preview", response_model=OrderPreviewOut)
def preview_order(
    data: OrderPreviewIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    """结算试算：不落库、不占库，金额一律以服务端返回为准。"""
    return order_service.preview_order(db, user, data)


@router.post("", response_model=OrderDetailOut, status_code=status.HTTP_201_CREATED)
def create_order(
    data: OrderCreateIn,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    detail, replayed = order_service.submit_order(db, user, data)
    if replayed:
        # 幂等命中：返回已创建订单，状态码 200
        response.status_code = status.HTTP_200_OK
    return detail


@router.get("", response_model=Page[OrderListItemOut])
def list_orders(
    order_status: OrderListStatus = Query("all", alias="status"),
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items, total = order_service.list_orders(db, user, order_status, page, page_size)
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/{order_no}", response_model=OrderDetailOut)
def order_detail(
    order_no: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    return order_service.get_order_detail(db, user, order_no)


@router.post("/{order_no}/pay", response_model=OrderDetailOut)
def pay_order(
    order_no: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    """模拟支付：成功即生成支付单并置为已支付。"""
    return order_service.pay_order(db, user, order_no)


@router.post("/{order_no}/cancel", response_model=OrderDetailOut)
def cancel_order(
    order_no: str,
    data: OrderCancelIn | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return order_service.cancel_order(db, user, order_no, data.reason if data is not None else None)


@router.post("/{order_no}/confirm-receipt", response_model=OrderDetailOut)
def confirm_receipt(
    order_no: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    return order_service.confirm_receipt(db, user, order_no)


@router.post("/{order_no}/refund", response_model=OrderDetailOut)
def apply_refund(
    order_no: str,
    data: OrderRefundIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return order_service.apply_refund(db, user, order_no, data.reason)
