"""收货地址服务 U23–U27（API.md §2.4；数据库 v3.0 addresses）。"""
from __future__ import annotations

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import utcnow
from app.models.user import Address, User
from app.schemas.trade import AddressCreate, AddressUpdate

MAX_ADDRESSES = 20


def _get_owned_address(db: Session, user: User, address_id: int) -> Address:
    address = db.scalar(select(Address).where(Address.id == address_id, Address.user_id == user.id))
    if address is None:
        # 不存在与越权统一按不存在处理
        raise AppError(404, "ADDRESS_NOT_FOUND", "收货地址不存在")
    return address


def _unset_other_defaults(db: Session, user_id: int, keep_id: int | None = None) -> None:
    stmt = update(Address).where(Address.user_id == user_id, Address.is_default.is_(True))
    if keep_id is not None:
        stmt = stmt.where(Address.id != keep_id)
    db.execute(stmt.values(is_default=False).execution_options(synchronize_session=False))


def _sort_addresses(rows: list[Address]) -> list[Address]:
    """默认地址置顶，其余按 updated_at DESC（时间相同按 id DESC）。"""
    ordered = sorted(rows, key=lambda a: a.id, reverse=True)
    ordered.sort(key=lambda a: a.updated_at or a.created_at, reverse=True)
    ordered.sort(key=lambda a: 0 if a.is_default else 1)
    return ordered


def list_addresses(db: Session, user: User) -> list[Address]:
    rows = list(db.scalars(select(Address).where(Address.user_id == user.id)).all())
    return _sort_addresses(rows)


def create_address(db: Session, user: User, data: AddressCreate) -> Address:
    count = db.scalar(select(func.count(Address.id)).where(Address.user_id == user.id)) or 0
    if count >= MAX_ADDRESSES:
        raise AppError(400, "ADDRESS_LIMIT_EXCEEDED", f"最多保存 {MAX_ADDRESSES} 条收货地址")

    is_default = bool(data.is_default) or count == 0
    if is_default:
        _unset_other_defaults(db, user.id)

    address = Address(
        user_id=user.id,
        receiver_name=data.receiver_name,
        phone=data.phone,
        province=data.province,
        city=data.city,
        district=data.district,
        detail=data.detail,
        postal_code=data.postal_code,
        is_default=is_default,
    )
    db.add(address)
    db.commit()
    db.refresh(address)
    return address


def update_address(db: Session, user: User, address_id: int, data: AddressUpdate) -> Address:
    address = _get_owned_address(db, user, address_id)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("is_default") is False:
        # 「默认地址」只能切换不能取消：只要有地址就始终保留一条默认
        changes.pop("is_default")
    if not changes:
        return address
    if changes.get("is_default") is True:
        _unset_other_defaults(db, user.id, keep_id=address.id)
    for field, value in changes.items():
        setattr(address, field, value)
    address.updated_at = utcnow()
    db.commit()
    db.refresh(address)
    return address


def delete_address(db: Session, user: User, address_id: int) -> None:
    address = _get_owned_address(db, user, address_id)
    was_default = address.is_default
    db.delete(address)
    db.flush()

    if was_default:
        rest = list(db.scalars(select(Address).where(Address.user_id == user.id)).all())
        if rest:
            rest.sort(key=lambda a: a.id, reverse=True)
            rest.sort(key=lambda a: a.updated_at or a.created_at, reverse=True)
            rest[0].is_default = True
            rest[0].updated_at = utcnow()
    db.commit()


def set_default_address(db: Session, user: User, address_id: int) -> Address:
    address = _get_owned_address(db, user, address_id)
    _unset_other_defaults(db, user.id, keep_id=address.id)
    address.is_default = True
    address.updated_at = utcnow()
    db.commit()
    db.refresh(address)
    return address
