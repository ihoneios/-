"""购物车服务 U17–U22（API.md §2.3 / §4.3；数据库 v3.0 cart_items）。"""
from __future__ import annotations

from typing import NoReturn

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import iso_utc
from app.models.catalog import Product, ProductSku
from app.models.enums import ProductStatus
from app.models.trade import CartItem
from app.models.user import User
from app.schemas.trade import CartAddIn, CartMergeIn, CartUpdateIn
from app.services.pricing import calc_shipping_fee, get_pricing_config

MAX_CART_ITEMS = 200
MAX_QUANTITY = 99
ON_SALE = ProductStatus.ON_SALE.value

INVALID_OFF_SALE = "off_sale"
INVALID_SKU_DISABLED = "sku_disabled"
INVALID_SOLD_OUT = "sold_out"
INVALID_PRESALE_ENDED = "presale_ended"


def _invalid_reason(product: Product | None, sku: ProductSku | None) -> str | None:
    if product is None or product.status != ON_SALE:
        return INVALID_OFF_SALE
    if sku is None or not sku.is_active:
        return INVALID_SKU_DISABLED
    if product.is_presale_ended():
        return INVALID_PRESALE_ENDED
    if not sku.available:
        return INVALID_SOLD_OUT
    return None


def _raise_not_on_sale() -> NoReturn:
    raise AppError(409, "PRODUCT_NOT_ON_SALE", "商品已下架或规格已停用，无法购买")


def _raise_presale_ended(product: Product, sku: ProductSku) -> NoReturn:
    raise AppError(
        409,
        "PRESALE_ENDED",
        "该预售商品已截单，无法购买",
        details=[{"sku_id": sku.id, "presale_end_at": iso_utc(product.presale_end_at)}],
    )


def _sold_out_error(sku: ProductSku) -> AppError:
    available = 0 if sku.unlimited_stock else sku.stock
    return AppError(
        409, "SKU_OUT_OF_STOCK", "该规格已售罄", details={"sku_id": sku.id, "available": available}
    )


def _over_stock_error(sku: ProductSku) -> AppError:
    return AppError(
        409,
        "SKU_OUT_OF_STOCK",
        f"库存不足，当前最多可购买 {sku.stock} 件",
        details={"sku_id": sku.id, "available": sku.stock},
    )


def build_cart_view(db: Session, user: User) -> dict:
    """组装 CartView：失效项置底且不参与合计，仅统计有效且勾选的条目。"""
    rows = db.execute(
        select(CartItem, ProductSku, Product)
        .join(ProductSku, CartItem.sku_id == ProductSku.id)
        .join(Product, ProductSku.product_id == Product.id)
        .where(CartItem.user_id == user.id)
        .order_by(CartItem.created_at.desc(), CartItem.id.desc())
    ).all()

    config = get_pricing_config(db)
    items: list[dict] = []
    total_quantity = selected_quantity = selected_goods_amount = invalid_count = 0

    for cart_item, sku, product in rows:
        reason = _invalid_reason(product, sku)
        valid = reason is None
        subtotal = sku.price * cart_item.quantity
        selected = bool(cart_item.selected and valid)
        items.append(
            {
                "id": cart_item.id,
                "sku_id": sku.id,
                "product_id": product.id,
                "title": product.title,
                "cover_url": sku.image_url or product.cover_url or "",
                "specs_text": sku.specs_text,
                "price": sku.price,
                "quantity": cart_item.quantity,
                "subtotal": subtotal,
                "selected": selected,
                "stock": sku.stock,
                "unlimited_stock": sku.unlimited_stock,
                "sale_mode": product.sale_mode,
                "presale_end_at": product.presale_end_at,
                "estimated_ship_at": product.estimated_ship_at,
                "valid": valid,
                "invalid_reason": reason,
            }
        )
        if valid:
            total_quantity += cart_item.quantity
            if selected:
                selected_quantity += cart_item.quantity
                selected_goods_amount += subtotal
        else:
            invalid_count += 1

    # 稳定排序：有效项保持 created_at DESC，失效项整体排到末尾
    items.sort(key=lambda item: 0 if item["valid"] else 1)

    shipping_fee_rule = config.shipping_fee
    threshold = config.free_shipping_threshold
    estimated_shipping_fee = (
        0
        if selected_quantity == 0
        else calc_shipping_fee(selected_goods_amount, shipping_fee_rule, threshold)
    )
    return {
        "items": items,
        "total_quantity": total_quantity,
        "selected_quantity": selected_quantity,
        "selected_goods_amount": selected_goods_amount,
        "shipping_fee_rule": shipping_fee_rule,
        "free_shipping_threshold": threshold,
        "estimated_shipping_fee": estimated_shipping_fee,
        "invalid_count": invalid_count,
    }


def _count_items(db: Session, user_id: int) -> int:
    return int(db.scalar(select(func.count(CartItem.id)).where(CartItem.user_id == user_id)) or 0)


def add_item(db: Session, user: User, data: CartAddIn) -> dict:
    sku = db.get(ProductSku, data.sku_id)
    if sku is None:
        raise AppError(404, "SKU_NOT_FOUND", "商品规格不存在或已失效")
    product = sku.product
    if product is None or product.status != ON_SALE or not sku.is_active:
        _raise_not_on_sale()
    if product.is_presale_ended():
        _raise_presale_ended(product, sku)
    if not sku.unlimited_stock and sku.stock <= 0:
        raise _sold_out_error(sku)

    existing = db.scalar(
        select(CartItem).where(CartItem.user_id == user.id, CartItem.sku_id == sku.id)
    )
    if existing is None:
        if not sku.unlimited_stock and data.quantity > sku.stock:
            raise _over_stock_error(sku)
        if _count_items(db, user.id) >= MAX_CART_ITEMS:
            raise AppError(
                400,
                "CART_ITEM_LIMIT",
                f"购物车最多存放 {MAX_CART_ITEMS} 种商品，请先清理失效或不需要的商品",
            )
        db.add(CartItem(user_id=user.id, sku_id=sku.id, quantity=data.quantity, selected=True))
    else:
        new_quantity = existing.quantity + data.quantity
        if new_quantity > MAX_QUANTITY:
            raise AppError(
                400,
                "CART_QUANTITY_LIMIT",
                f"单件商品最多购买 {MAX_QUANTITY} 件",
                details={"sku_id": sku.id, "limit": MAX_QUANTITY},
            )
        if not sku.unlimited_stock and new_quantity > sku.stock:
            raise _over_stock_error(sku)
        existing.quantity = new_quantity
        existing.selected = True
    db.commit()
    return build_cart_view(db, user)


def update_item(db: Session, user: User, item_id: int, data: CartUpdateIn) -> dict:
    item = db.scalar(select(CartItem).where(CartItem.id == item_id, CartItem.user_id == user.id))
    if item is None:
        raise AppError(404, "CART_ITEM_NOT_FOUND", "购物车商品不存在")

    sku = db.get(ProductSku, item.sku_id)
    product = sku.product if sku is not None else None
    reason = _invalid_reason(product, sku)

    if data.quantity is not None:
        if reason in (INVALID_OFF_SALE, INVALID_SKU_DISABLED):
            _raise_not_on_sale()
        if reason == INVALID_PRESALE_ENDED:
            _raise_presale_ended(product, sku)  # type: ignore[arg-type]
        if reason == INVALID_SOLD_OUT:
            raise _sold_out_error(sku)  # type: ignore[arg-type]
        assert sku is not None
        if not sku.unlimited_stock and data.quantity > sku.stock:
            raise AppError(
                400,
                "CART_QUANTITY_LIMIT",
                f"库存不足，当前最多可购买 {sku.stock} 件",
                details={"sku_id": sku.id, "available": sku.stock},
            )
        item.quantity = data.quantity

    if data.selected is not None:
        if data.selected and reason is not None:
            if reason == INVALID_SOLD_OUT:
                raise _sold_out_error(sku)  # type: ignore[arg-type]
            if reason == INVALID_PRESALE_ENDED:
                _raise_presale_ended(product, sku)  # type: ignore[arg-type]
            _raise_not_on_sale()
        item.selected = data.selected

    db.commit()
    return build_cart_view(db, user)


def remove_item(db: Session, user: User, item_id: int) -> dict:
    item = db.scalar(select(CartItem).where(CartItem.id == item_id, CartItem.user_id == user.id))
    if item is None:
        raise AppError(404, "CART_ITEM_NOT_FOUND", "购物车商品不存在")
    db.delete(item)
    db.commit()
    return build_cart_view(db, user)


def clear_invalid(db: Session, user: User) -> dict:
    rows = db.execute(
        select(CartItem, ProductSku, Product)
        .join(ProductSku, CartItem.sku_id == ProductSku.id)
        .join(Product, ProductSku.product_id == Product.id)
        .where(CartItem.user_id == user.id)
    ).all()
    removed = 0
    for cart_item, sku, product in rows:
        if _invalid_reason(product, sku) is not None:
            db.delete(cart_item)
            removed += 1
    if removed:
        db.commit()
    return build_cart_view(db, user)


def merge_items(db: Session, user: User, data: CartMergeIn) -> dict:
    """合并游客购物车：同 SKU 数量相加，超 99 截断、超库存截到可售上限；失效项跳过。"""
    rows = {
        row.sku_id: row
        for row in db.scalars(select(CartItem).where(CartItem.user_id == user.id)).all()
    }
    skipped: list[dict] = []
    merged = 0

    for entry in data.items:
        sku = db.get(ProductSku, entry.sku_id)
        if sku is None:
            skipped.append({"sku_id": entry.sku_id, "reason": "not_found"})
            continue
        product = sku.product
        reason = _invalid_reason(product, sku)
        if reason == INVALID_SOLD_OUT:
            skipped.append({"sku_id": sku.id, "reason": INVALID_SOLD_OUT})
            continue
        if reason == INVALID_PRESALE_ENDED:
            skipped.append({"sku_id": sku.id, "reason": INVALID_PRESALE_ENDED})
            continue
        if reason is not None:
            skipped.append({"sku_id": sku.id, "reason": INVALID_OFF_SALE})
            continue

        cap = MAX_QUANTITY if sku.unlimited_stock else min(MAX_QUANTITY, sku.stock)
        row = rows.get(sku.id)
        if row is None:
            if len(rows) >= MAX_CART_ITEMS:
                skipped.append({"sku_id": sku.id, "reason": "cart_full"})
                continue
            quantity = min(entry.quantity, cap)
            if quantity <= 0:
                skipped.append({"sku_id": sku.id, "reason": INVALID_SOLD_OUT})
                continue
            row = CartItem(user_id=user.id, sku_id=sku.id, quantity=quantity, selected=True)
            db.add(row)
            rows[sku.id] = row
            merged += 1
        else:
            new_quantity = min(row.quantity + entry.quantity, cap)
            if new_quantity > row.quantity:
                row.quantity = new_quantity
                merged += 1
            else:
                skipped.append({"sku_id": sku.id, "reason": "limit"})

    db.commit()
    return {"cart": build_cart_view(db, user), "merged": merged, "skipped": skipped}
