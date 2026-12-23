from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.errors import AppError
from app.core.timeutil import iso_utc
from app.models.catalog import Product
from app.models.enums import ProductStatus
from app.models.user import Favorite, User
from app.services import product_service

FAVORITE_LIMIT = 500


def _favorite_state(product: Product | None) -> str:
    if product is None or product.status != ProductStatus.ON_SALE.value:
        return "off_sale"
    if product.presale_ended:
        return "presale_ended"
    if product.sold_out:
        return "sold_out"
    return "on_sale"


def list_favorites(
    db: Session, user_id: int, *, page: int = 1, page_size: int = 20
) -> dict[str, Any]:
    total = int(db.scalar(select(func.count(Favorite.product_id)).where(Favorite.user_id == user_id)) or 0)
    rows = list(
        db.scalars(
            select(Favorite)
            .where(Favorite.user_id == user_id)
            .order_by(Favorite.created_at.desc(), Favorite.product_id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    product_ids = [row.product_id for row in rows]
    products: dict[int, Product] = {}
    if product_ids:
        loaded = db.scalars(
            select(Product)
            .where(Product.id.in_(product_ids))
            .options(
                selectinload(Product.images),
                selectinload(Product.specs),
                selectinload(Product.skus),
            )
        ).unique().all()
        products = {item.id: item for item in loaded}
    return {
        "items": [
            {
                "product": product_service.product_card(products[row.product_id])
                if row.product_id in products
                else None,
                "favored_at": row.created_at,
                "state": _favorite_state(products.get(row.product_id)),
            }
            for row in rows
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def add_favorite(db: Session, user: User, product_id: int) -> tuple[dict[str, Any], int]:
    product = db.get(Product, product_id)
    if product is None or product.status != ProductStatus.ON_SALE.value:
        raise AppError(404, "PRODUCT_NOT_FOUND", "商品不存在或已下架")
    existing = db.get(Favorite, (user.id, product_id))
    if existing is not None:
        return {"product_id": product_id, "favored_at": existing.created_at}, 200

    count = int(
        db.scalar(select(func.count(Favorite.product_id)).where(Favorite.user_id == user.id)) or 0
    )
    if count >= FAVORITE_LIMIT:
        raise AppError(400, "FAVORITE_LIMIT_EXCEEDED", f"最多收藏 {FAVORITE_LIMIT} 个商品")
    row = Favorite(user_id=user.id, product_id=product_id)
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.get(Favorite, (user.id, product_id))
        if existing is not None:
            return {"product_id": product_id, "favored_at": existing.created_at}, 200
        raise
    return {"product_id": product_id, "favored_at": row.created_at}, 201


def remove_favorite(db: Session, user_id: int, product_id: int) -> None:
    row = db.get(Favorite, (user_id, product_id))
    if row is not None:
        db.delete(row)
        db.commit()


def is_favorited(db: Session, user_id: int, product_id: int) -> bool:
    return db.get(Favorite, (user_id, product_id)) is not None
