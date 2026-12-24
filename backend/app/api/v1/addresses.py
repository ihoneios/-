"""收货地址路由 U23–U27（API.md §2.4）。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.trade import AddressCreate, AddressOut, AddressUpdate
from app.services import address_service

router = APIRouter(prefix="/addresses", tags=["前台 · 收货地址"])


@router.get("", response_model=list[AddressOut])
def list_addresses(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return address_service.list_addresses(db, user)


@router.post("", response_model=AddressOut, status_code=status.HTTP_201_CREATED)
def create_address(
    data: AddressCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    return address_service.create_address(db, user, data)


@router.patch("/{address_id}", response_model=AddressOut)
def update_address(
    address_id: int,
    data: AddressUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return address_service.update_address(db, user, address_id, data)


@router.delete("/{address_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_address(
    address_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    address_service.delete_address(db, user, address_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{address_id}/default", response_model=AddressOut)
def set_default_address(
    address_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    return address_service.set_default_address(db, user, address_id)
