"""购物车路由 U17–U22（API.md §2.3）。"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.trade import CartAddIn, CartMergeIn, CartMergeOut, CartUpdateIn, CartView
from app.services import cart_service

router = APIRouter(prefix="/cart", tags=["前台 · 购物车"])


@router.get("", response_model=CartView)
def get_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return cart_service.build_cart_view(db, user)


@router.post("/items", response_model=CartView)
def add_cart_item(
    data: CartAddIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    return cart_service.add_item(db, user, data)


@router.patch("/items/{item_id}", response_model=CartView)
def update_cart_item(
    item_id: int,
    data: CartUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return cart_service.update_item(db, user, item_id, data)


@router.delete("/items/{item_id}", response_model=CartView)
def remove_cart_item(
    item_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    return cart_service.remove_item(db, user, item_id)


@router.delete("/invalid", response_model=CartView)
def clear_invalid_items(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return cart_service.clear_invalid(db, user)


@router.post("/merge", response_model=CartMergeOut)
def merge_cart(
    data: CartMergeIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    return cart_service.merge_items(db, user, data)
