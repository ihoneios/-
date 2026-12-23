from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.core.deps import client_ip, get_current_admin
from app.db.session import get_db
from app.models.admin import AdminUser
from app.models.enums import ProductType, SaleMode
from app.schemas.admin import (
    AdminProductDetail,
    AdminProductListItem,
    ProductStatusUpdate,
    ProductUpsert,
    SkuAdminOut,
    StockAdjustIn,
)
from app.schemas.common import Page
from app.services import product_service

router = APIRouter(prefix="/admin", tags=["后台 · 商品"])


@router.get("/products", response_model=Page[AdminProductListItem])
def admin_list_products(
    keyword: str | None = Query(None, max_length=60),
    status_filter: Literal["draft", "on_sale", "off_sale"] | None = Query(None, alias="status"),
    category_id: int | None = Query(None, ge=1),
    ip_id: int | None = Query(None, ge=1),
    product_type: ProductType | None = None,
    sale_mode: SaleMode | None = None,
    stock_warning: bool | None = None,
    page: int = Query(1, ge=1, le=10_000),
    page_size: int = Query(20, ge=1, le=100),
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    items, total = product_service.admin_list_products(
        db,
        keyword=keyword,
        status=status_filter,
        category_id=category_id,
        ip_id=ip_id,
        product_type=product_type.value if product_type else None,
        sale_mode=sale_mode.value if sale_mode else None,
        stock_warning=stock_warning,
        page=page,
        page_size=page_size,
    )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.post("/products", response_model=AdminProductDetail, status_code=status.HTTP_201_CREATED)
def admin_create_product(
    data: ProductUpsert,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return product_service.create_product(db, data, admin, ip=client_ip(request))


@router.get("/products/{product_id}", response_model=AdminProductDetail)
def admin_get_product(
    product_id: int,
    _: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return product_service.admin_get_product(db, product_id)


@router.put("/products/{product_id}", response_model=AdminProductDetail)
def admin_update_product(
    product_id: int,
    data: ProductUpsert,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return product_service.update_product(db, product_id, data, admin, ip=client_ip(request))


@router.patch("/products/{product_id}/status", response_model=AdminProductDetail)
def admin_update_product_status(
    product_id: int,
    data: ProductStatusUpdate,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return product_service.update_product_status(db, product_id, data, admin, ip=client_ip(request))


@router.delete("/products/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_product(
    product_id: int,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    product_service.delete_product(db, product_id, admin, ip=client_ip(request))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/skus/{sku_id}/stock", response_model=SkuAdminOut)
def admin_adjust_sku_stock(
    sku_id: int,
    data: StockAdjustIn,
    request: Request,
    admin: AdminUser = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return product_service.adjust_sku_stock(db, sku_id, data, admin, ip=client_ip(request))
