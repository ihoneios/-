from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import ensure_utc, iso_utc, utcnow
from app.models.catalog import Category, Product, ProductImage, ProductSku, ProductSpec
from app.models.enums import InventoryLogType, ProductStatus, SaleMode
from app.models.trade import InventoryLog, OrderItem
from app.models.user import User
from app.schemas.catalog import (
    ProductStatusUpdate,
    ProductUpsert,
    StockAdjustIn,
)
from app.services import settings_service, taxonomy_service
from app.services.audit import log_action

ON_SALE = ProductStatus.ON_SALE.value
DRAFT = ProductStatus.DRAFT.value
OFF_SALE = ProductStatus.OFF_SALE.value
PRESALE = SaleMode.PRESALE.value
SHANGHAI_TZ = timezone(timedelta(hours=8))
PUBLIC_SORTS = ("default", "latest", "price_asc", "price_desc", "sales")
MAX_PRODUCT_IMAGES = 10
MAX_SPEC_DIMS = 2
MAX_SPEC_VALUES = 10
MAX_SKUS = 100
FAVORITE_LIMIT = 500


def _validation_error(field: str, msg: str) -> AppError:
    return AppError(422, "VALIDATION_ERROR", "请求参数有误", details=[{"field": field, "msg": msg}])


def _shanghai_date(value: datetime) -> date:
    normalized = ensure_utc(value)
    assert normalized is not None
    return normalized.astimezone(SHANGHAI_TZ).date()


def _min_ship_date(cutoff: datetime) -> date:
    return _shanghai_date(cutoff) + timedelta(days=1)


def _normalize_cutoff(value: datetime | None) -> datetime | None:
    normalized = ensure_utc(value)
    return normalized.replace(microsecond=0) if normalized is not None else None


def _plain_text(html: str | None) -> str:
    return re.sub(r"<[^>]+>", "", html or "").strip()


# ==========================================================================
# SPU 汇总与序列化（数据库设计文档 §4.6）
# ==========================================================================


def recalc_product_summary(db: Session, product_id: int, *, touch_updated_at: bool = False) -> None:
    """按启用 SKU 重算 4 个汇总字段，同一事务末尾调用。

    不通过 ORM 属性赋值，避免 Core/ORM 的 onupdate 刷新 updated_at（库存类变更不刷榜）；
    touch_updated_at=True 仅用于内容/状态变更的调用方。
    """
    row = db.get(Product, product_id)
    if row is None:
        return
    active = list(
        db.scalars(
            select(ProductSku).where(
                ProductSku.product_id == product_id, ProductSku.is_active.is_(True)
            )
        ).all()
    )
    prices = [sku.price for sku in active]
    stock_total = sum(sku.stock for sku in active if not sku.unlimited_stock)
    has_unlimited = any(sku.unlimited_stock for sku in active)
    updated_at = utcnow() if touch_updated_at else row.updated_at
    db.execute(
        update(Product.__table__)
        .where(Product.__table__.c.id == product_id)
        .values(
            price_min=min(prices) if prices else 0,
            price_max=max(prices) if prices else 0,
            stock_total=stock_total,
            has_unlimited_stock=has_unlimited,
            updated_at=updated_at,
        )
    )
    db.expire(
        row,
        ["price_min", "price_max", "stock_total", "has_unlimited_stock", "updated_at"],
    )


def _category_brief(category: Category) -> dict[str, Any]:
    return {"id": category.id, "name": category.name, "level": category.level, "parent_id": category.parent_id}


def _sku_out(sku: ProductSku, *, include_product_id: bool = True) -> dict[str, Any]:
    return {
        "id": sku.id,
        "product_id": sku.product_id if include_product_id else None,
        "spec_values": sku.spec_values_json,
        "specs_text": sku.specs_text,
        "price": sku.price,
        "original_price": sku.original_price,
        "stock": sku.stock,
        "unlimited_stock": sku.unlimited_stock,
        "available": sku.available,
        "image_url": sku.image_url,
        "sku_code": sku.sku_code,
        "is_active": sku.is_active,
        "sort_order": sku.sort_order,
    }


def product_card(product: Product) -> dict[str, Any]:
    return {
        "id": product.id,
        "title": product.title,
        "subtitle": product.subtitle,
        "product_type": product.product_type,
        "sale_mode": product.sale_mode,
        "cover_url": product.cover_url,
        "price_min": product.price_min,
        "price_max": product.price_max,
        "original_price": product.original_price,
        "category": _category_brief(product.category),
        "sold_out": product.sold_out,
        "sales_count": product.sales_count,
        "presale_end_at": product.presale_end_at,
        "presale_ended": product.presale_ended,
        "estimated_ship_at": product.estimated_ship_at,
        "is_featured": product.is_featured,
        "created_at": product.created_at,
    }


def product_detail(
    product: Product, *, is_favorited: bool = False, related: list[Product] | None = None
) -> dict[str, Any]:
    return {
        **product_card(product),
        "images": product.image_urls,
        "description": product.detail_html,
        "purchase_notice": product.purchase_notice,
        "studio_name": product.circle_name,
        "is_favorited": is_favorited,
        "view_count": product.view_count,
        "specs": [
            {
                "id": spec.id,
                "name": spec.name,
                "values": spec.values_json,
                "sort_order": spec.sort_order,
            }
            for spec in product.specs
        ],
        "skus": [_sku_out(sku, include_product_id=False) for sku in product.public_skus],
        "related_products": [product_card(item) for item in (related or [])],
    }


def low_stock_threshold(db: Session) -> int:
    return int(settings_service.get_all_settings(db)["shop.low_stock_threshold"])


def stock_stats(product: Product, threshold: int) -> dict[str, Any]:
    active = [sku for sku in product.skus if sku.is_active]
    total_stock = sum(sku.stock for sku in active if not sku.unlimited_stock)
    has_unlimited = any(sku.unlimited_stock for sku in active)
    low_stock = any((not sku.unlimited_stock) and sku.stock <= threshold for sku in active)
    sold_out = not any(sku.available for sku in active)
    return {
        "total_stock": total_stock,
        "has_unlimited": has_unlimited,
        "low_stock": low_stock,
        "sold_out": sold_out,
    }


def admin_product_list_item(product: Product, threshold: int) -> dict[str, Any]:
    return {
        "id": product.id,
        "title": product.title,
        "subtitle": product.subtitle,
        "cover_url": product.cover_url,
        "product_type": product.product_type,
        "sale_mode": product.sale_mode,
        "status": product.status,
        "category": _category_brief(product.category),
        "price_min": product.price_min,
        "price_max": product.price_max,
        "sales_count": product.sales_count,
        "is_featured": product.is_featured,
        "presale_end_at": product.presale_end_at,
        "presale_ended": product.presale_ended,
        "updated_at": product.updated_at,
        **stock_stats(product, threshold),
    }


def admin_product_detail(product: Product, threshold: int) -> dict[str, Any]:
    stats = stock_stats(product, threshold)
    warnings: list[str] = []
    if stats["sold_out"]:
        warnings.append("已售罄")
    elif stats["low_stock"]:
        warnings.append("低库存")
    return {
        "id": product.id,
        "title": product.title,
        "subtitle": product.subtitle,
        "cover_url": product.cover_url,
        "product_type": product.product_type,
        "sale_mode": product.sale_mode,
        "status": product.status,
        "category": _category_brief(product.category),
        "price_min": product.price_min,
        "price_max": product.price_max,
        "sales_count": product.sales_count,
        "is_featured": product.is_featured,
        "presale_end_at": product.presale_end_at,
        "presale_ended": product.presale_ended,
        "updated_at": product.updated_at,
        "studio_name": product.circle_name,
        "description": product.detail_html,
        "purchase_notice": product.purchase_notice,
        "estimated_ship_at": product.estimated_ship_at,
        "sort_weight": product.sort_weight,
        "published_at": product.published_at,
        "created_at": product.created_at,
        "images": product.image_urls,
        "specs": [
            {
                "id": spec.id,
                "name": spec.name,
                "values": spec.values_json,
                "sort_order": spec.sort_order,
            }
            for spec in product.specs
        ],
        "skus": [_sku_out(sku) for sku in product.skus],
        "stock_warning": "；".join(warnings) or None,
        **stats,
    }


# ==========================================================================
# 前台查询
# ==========================================================================


def _public_order_by(sort: str):
    if sort == "latest":
        return (Product.published_at.desc(), Product.id.desc())
    if sort == "price_asc":
        return (Product.price_min.asc(), Product.id.desc())
    if sort == "price_desc":
        return (Product.price_max.desc(), Product.id.desc())
    if sort == "sales":
        return (Product.sales_count.desc(), Product.id.desc())
    return (Product.sort_weight.desc(), Product.published_at.desc(), Product.id.desc())


def list_public_products(
    db: Session,
    *,
    keyword: str | None = None,
    category_id: int | None = None,
    product_type: str | None = None,
    sale_mode: str | None = None,
    is_featured: bool | None = None,
    sort: str = "default",
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[dict[str, Any]], int]:
    conds: list[Any] = [Product.status == ON_SALE]
    if keyword and keyword.strip():
        pattern = f"%{keyword.strip()}%"
        conds.append(
            or_(
                Product.title.ilike(pattern),
                Product.subtitle.ilike(pattern),
                Product.circle_name.ilike(pattern),
            )
        )
    if category_id is not None:
        leaf_ids = taxonomy_service.category_leaf_ids(db, category_id)
        conds.append(Product.category_id.in_(leaf_ids) if leaf_ids else Product.id == -1)
    if product_type is not None:
        conds.append(Product.product_type == product_type)
    if sale_mode is not None:
        conds.append(Product.sale_mode == sale_mode)
    if is_featured is not None:
        conds.append(Product.is_featured.is_(is_featured))

    total = int(db.scalar(select(func.count(Product.id)).where(*conds)) or 0)
    order_by = _public_order_by(sort if sort in PUBLIC_SORTS else "default")
    rows = db.scalars(
        select(Product).where(*conds).order_by(*order_by).offset((page - 1) * page_size).limit(page_size)
    ).unique().all()
    return [product_card(row) for row in rows], total


def get_public_product(db: Session, product_id: int, *, count_view: bool = True) -> Product:
    product = db.get(Product, product_id)
    if product is None or product.status != ON_SALE:
        raise AppError(404, "PRODUCT_NOT_FOUND", "商品不存在或已下架")
    if count_view:
        try:
            product.view_count += 1
            db.commit()
        except Exception:  # pragma: no cover - 浏览计数尽力而为，不影响响应
            db.rollback()
    return product


def get_related_products(db: Session, product: Product, limit: int = 4) -> list[Product]:
    return list(
        db.scalars(
            select(Product)
            .where(
                Product.status == ON_SALE,
                Product.id != product.id,
                Product.category_id == product.category_id,
            )
            .order_by(Product.sales_count.desc(), Product.id.desc())
            .limit(limit)
        ).unique().all()
    )


def presale_zone(
    db: Session, *, tab: str = "presale", page: int = 1, page_size: int = 20
) -> dict[str, Any]:
    now = utcnow()
    if tab == "presale":
        conds = [
            Product.status == ON_SALE,
            Product.sale_mode == PRESALE,
            Product.presale_end_at > now,
        ]
        order_by = (Product.presale_end_at.asc(), Product.id.asc())
    else:
        conds = [
            Product.status == ON_SALE,
            Product.sale_mode == SaleMode.IN_STOCK.value,
            Product.published_at >= now - timedelta(days=30),
        ]
        order_by = (Product.published_at.desc(), Product.id.desc())

    total = int(db.scalar(select(func.count(Product.id)).where(*conds)) or 0)
    rows = db.scalars(
        select(Product).where(*conds).order_by(*order_by).offset((page - 1) * page_size).limit(page_size)
    ).unique().all()
    return {
        "tab": tab,
        "notice": settings_service.get_all_settings(db)["shop.presale_notice"],
        "items": [product_card(row) for row in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


# ==========================================================================
# 后台：列表 / 详情
# ==========================================================================


def _stock_warning_condition(threshold: int):
    low = (
        select(ProductSku.id)
        .where(
            ProductSku.product_id == Product.id,
            ProductSku.is_active.is_(True),
            ProductSku.unlimited_stock.is_(False),
            ProductSku.stock <= threshold,
        )
        .exists()
    )
    sold_out = ~(
        select(ProductSku.id)
        .where(
            ProductSku.product_id == Product.id,
            ProductSku.is_active.is_(True),
            or_(ProductSku.unlimited_stock.is_(True), ProductSku.stock > 0),
        )
        .exists()
    )
    return or_(low, sold_out)


def admin_list_products(
    db: Session,
    *,
    keyword: str | None = None,
    status: str | None = None,
    category_id: int | None = None,
    product_type: str | None = None,
    sale_mode: str | None = None,
    stock_warning: bool | None = None,
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[dict[str, Any]], int]:
    threshold = low_stock_threshold(db)
    conds: list[Any] = []
    if keyword and keyword.strip():
        pattern = f"%{keyword.strip()}%"
        conds.append(
            or_(
                Product.title.ilike(pattern),
                Product.subtitle.ilike(pattern),
                Product.circle_name.ilike(pattern),
            )
        )
    if status:
        conds.append(Product.status == status)
    if category_id is not None:
        leaf_ids = taxonomy_service.category_leaf_ids(db, category_id)
        conds.append(Product.category_id.in_(leaf_ids) if leaf_ids else Product.id == -1)
    if product_type:
        conds.append(Product.product_type == product_type)
    if sale_mode:
        conds.append(Product.sale_mode == sale_mode)
    if stock_warning:
        conds.append(_stock_warning_condition(threshold))

    total = int(db.scalar(select(func.count(Product.id)).where(*conds)) or 0)
    rows = db.scalars(
        select(Product)
        .where(*conds)
        .order_by(Product.updated_at.desc(), Product.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).unique().all()
    return [admin_product_list_item(row, threshold) for row in rows], total


def get_admin_product(db: Session, product_id: int) -> Product:
    product = db.get(Product, product_id)
    if product is None:
        raise AppError(404, "PRODUCT_NOT_FOUND", "商品不存在")
    return product


def admin_get_product(db: Session, product_id: int) -> dict[str, Any]:
    return admin_product_detail(get_admin_product(db, product_id), low_stock_threshold(db))


# ==========================================================================
# 后台：保存商品
# ==========================================================================


def _prepare_skus(data: ProductUpsert) -> list[dict[str, Any]]:
    spec_names = [spec.name.strip() for spec in data.specs]
    if len(set(spec_names)) != len(spec_names):
        raise _validation_error("specs", "规格维度名称不能重复")
    values_by_dim: dict[str, list[str]] = {}
    for spec in data.specs:
        name = spec.name.strip()
        values = [str(v).strip() for v in spec.values]
        if len(set(values)) != len(values):
            raise _validation_error("specs", f"规格维度「{name}」的取值不能重复")
        values_by_dim[name] = values

    prepared: list[dict[str, Any]] = []
    seen: dict[tuple[str, ...], int] = {}
    for idx, sku in enumerate(data.skus):
        field = f"skus.{idx}.spec_values"
        for key in sku.spec_values:
            if key not in values_by_dim:
                raise _validation_error(field, f"存在未定义的规格维度「{key}」")
        values: dict[str, str] = {}
        for name in spec_names:
            if name not in sku.spec_values:
                raise _validation_error(field, f"缺少规格维度「{name}」的取值")
            value = str(sku.spec_values[name]).strip()
            if value not in values_by_dim[name]:
                raise _validation_error(field, f"规格值「{value}」不在维度「{name}」的可选范围内")
            values[name] = value
        combo = tuple(values[name] for name in spec_names)
        specs_text = " / ".join(combo)
        if len(specs_text) > 120:
            raise _validation_error(field, "规格组合文本过长")
        if combo in seen:
            raise _validation_error(field, f"规格组合与第 {seen[combo] + 1} 行重复")
        seen[combo] = idx
        prepared.append({"sku": sku, "index": idx, "spec_values": values, "specs_text": specs_text})
    return prepared


def _assert_save_rules(
    data: ProductUpsert,
    category: Category,
    prepared: list[dict[str, Any]],
    *,
    publish: bool,
    is_create: bool,
    existing: Product | None = None,
) -> None:
    now = utcnow()
    tomorrow = now.astimezone(SHANGHAI_TZ).date() + timedelta(days=1)
    if data.sale_mode == SaleMode.PRESALE:
        cutoff = _normalize_cutoff(data.presale_end_at)
        if cutoff is None:
            raise _validation_error("presale_end_at", "预售商品必须填写截单时间")
        if is_create and cutoff <= now:
            raise _validation_error("presale_end_at", "截单时间必须晚于当前时间")
        ship_at = data.estimated_ship_at
        if ship_at is None:
            raise _validation_error("estimated_ship_at", "预售商品必须填写预计发货日期")
        if ship_at < _min_ship_date(cutoff):
            raise _validation_error("estimated_ship_at", "预计发货日期不能早于截单日次日")
        date_changed = existing is None or ship_at != existing.estimated_ship_at
        if (publish or is_create or date_changed) and ship_at < tomorrow:
            raise _validation_error("estimated_ship_at", "预计发货日期不能早于明天")
    else:
        if data.presale_end_at is not None:
            raise _validation_error("presale_end_at", "现货商品不能填写截单时间")
        if data.estimated_ship_at is not None:
            raise _validation_error("estimated_ship_at", "现货商品不能填写预计发货日期")

    if publish:
        if not data.images:
            raise _validation_error("images", "上架至少需要 1 张商品图")
        if not any(item["sku"].is_active for item in prepared):
            raise _validation_error("skus", "上架至少需要 1 个启用的 SKU")
        if not category.is_active:
            raise _validation_error("category_id", "所属分类已停用，请先启用分类")
        if not _plain_text(data.description):
            raise _validation_error("description", "上架需要填写商品详情")


def _validate_category_leaf(
    db: Session, category_id: int, *, existing: Product | None = None
) -> Category:
    category = db.get(Category, category_id)
    if category is None:
        raise AppError(404, "CATEGORY_NOT_FOUND", "所属分类不存在")
    if category.level == 1 and db.scalar(
        select(Category.id).where(Category.parent_id == category.id).limit(1)
    ) is not None:
        # 迁移库保留了旧商品挂在一级分类的历史归属：允许「未改分类」保存，禁止新挂到非叶子分类
        if existing is None or existing.category_id != category_id:
            raise _validation_error("category_id", "商品只能挂在叶子分类，请选择二级分类")
    return category


def _log_stock_change(
    db: Session,
    *,
    sku_id: int,
    product_id: int,
    delta: int,
    stock_after: int,
    admin: User,
    note: str,
) -> None:
    if delta == 0:  # delta <> 0 为数据库 CHECK，不限库存切换不伪造流水
        return
    db.add(
        InventoryLog(
            sku_id=sku_id,
            product_id=product_id,
            type=InventoryLogType.ADMIN_ADJUST.value,
            delta=delta,
            stock_after=stock_after,
            operator_id=admin.id,
            note=note[:200],
        )
    )


def create_product(
    db: Session, data: ProductUpsert, admin: User, ip: str | None = None
) -> dict[str, Any]:
    status = data.status if data.status in (DRAFT, ON_SALE) else DRAFT
    publish = status == ON_SALE
    prepared = _prepare_skus(data)
    category = _validate_category_leaf(db, data.category_id)
    _assert_save_rules(data, category, prepared, publish=publish, is_create=True)

    images = list(data.images)
    now = utcnow()
    product = Product(
        title=data.title.strip(),
        subtitle=data.subtitle,
        circle_name=data.studio_name,
        product_type=data.product_type.value,
        sale_mode=data.sale_mode.value,
        status=status,
        category_id=category.id,
        cover_url=images[0].url if images else "",
        detail_html=data.description,
        purchase_notice=data.purchase_notice,
        price_min=0,
        price_max=0,
        stock_total=0,
        has_unlimited_stock=False,
        presale_end_at=_normalize_cutoff(data.presale_end_at) if data.sale_mode == PRESALE else None,
        estimated_ship_at=data.estimated_ship_at if data.sale_mode == PRESALE else None,
        sort_weight=data.sort_weight,
        is_featured=data.is_featured,
        published_at=now if publish else None,
    )
    db.add(product)
    db.flush()

    for idx, image in enumerate(images):
        db.add(ProductImage(product_id=product.id, url=image.url, sort_order=idx))
    for spec in data.specs:
        db.add(
            ProductSpec(
                product_id=product.id,
                name=spec.name.strip(),
                values_json=[str(v).strip() for v in spec.values],
                sort_order=spec.sort_order,
            )
        )
    for item in prepared:
        sku = item["sku"]
        db.add(
            ProductSku(
                product_id=product.id,
                sku_code=sku.sku_code,
                spec_values_json=item["spec_values"],
                specs_text=item["specs_text"],
                price=sku.price,
                original_price=sku.original_price,
                stock=sku.stock,
                unlimited_stock=sku.unlimited_stock,
                image_url=sku.image_url,
                is_active=sku.is_active,
                sort_order=sku.sort_order,
            )
        )
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise _validation_error("skus", "启用 SKU 的规格组合重复") from exc

    recalc_product_summary(db, product.id, touch_updated_at=True)
    log_action(
        db, admin, "product.create", "product", product.id, {"title": product.title, "status": status}, ip
    )
    db.commit()
    return admin_get_product(db, product.id)


def update_product(
    db: Session, product_id: int, data: ProductUpsert, admin: User, ip: str | None = None
) -> dict[str, Any]:
    product = get_admin_product(db, product_id)
    prepared = _prepare_skus(data)
    category = _validate_category_leaf(db, data.category_id, existing=product)
    _assert_save_rules(data, category, prepared, publish=False, is_create=False, existing=product)

    changes: dict[str, Any] = {}
    simple_fields = ("title", "subtitle", "is_featured", "sort_weight", "category_id")
    for field in simple_fields:
        new_value = data.title.strip() if field == "title" else getattr(data, field)
        old_value = getattr(product, field)
        if new_value != old_value:
            changes[field] = {"from": old_value, "to": new_value}
            setattr(product, field, new_value)

    mapped_fields = (
        ("studio_name", "circle_name"),
        ("description", "detail_html"),
        ("purchase_notice", "purchase_notice"),
        ("product_type", "product_type"),
        ("sale_mode", "sale_mode"),
    )
    for api_field, db_field in mapped_fields:
        incoming = getattr(data, api_field)
        new_value = incoming.value if isinstance(incoming, (ProductStatus,)) or hasattr(incoming, "value") else incoming
        old_value = getattr(product, db_field)
        if new_value != old_value:
            changes[api_field] = {"from": old_value, "to": new_value}
            setattr(product, db_field, new_value)

    new_presale_end_at = _normalize_cutoff(data.presale_end_at) if data.sale_mode == PRESALE else None
    if new_presale_end_at != _normalize_cutoff(product.presale_end_at):
        changes["presale_end_at"] = {
            "from": iso_utc(product.presale_end_at),
            "to": iso_utc(new_presale_end_at),
        }
        product.presale_end_at = new_presale_end_at
    new_ship_at = data.estimated_ship_at if data.sale_mode == PRESALE else None
    if new_ship_at != product.estimated_ship_at:
        changes["estimated_ship_at"] = {
            "from": product.estimated_ship_at.isoformat() if product.estimated_ship_at else None,
            "to": new_ship_at.isoformat() if new_ship_at else None,
        }
        product.estimated_ship_at = new_ship_at

    # 图集整体替换，首张为封面
    old_urls = product.image_urls
    new_urls = [image.url for image in data.images]
    if old_urls != new_urls:
        changes["images"] = {"from": len(old_urls), "to": len(new_urls)}
        product.images.clear()
        db.flush()
        for idx, image in enumerate(data.images):
            product.images.append(ProductImage(url=image.url, sort_order=idx))
        product.cover_url = new_urls[0] if new_urls else ""

    # 规格维度整体替换（无外部引用）
    old_specs = [(spec.name, list(spec.values_json)) for spec in product.specs]
    new_specs = [(spec.name.strip(), [str(v).strip() for v in spec.values]) for spec in data.specs]
    if old_specs != new_specs:
        changes["specs"] = {"from": [s[0] for s in old_specs], "to": [s[0] for s in new_specs]}
        product.specs.clear()
        db.flush()
        for spec in data.specs:
            product.specs.append(
                ProductSpec(
                    name=spec.name.strip(),
                    values_json=[str(v).strip() for v in spec.values],
                    sort_order=spec.sort_order,
                )
            )

    existing = {sku.id: sku for sku in product.skus}
    incoming_ids: set[int] = set()
    for item in prepared:
        sku_in = item["sku"]
        if sku_in.id is not None:
            if sku_in.id not in existing:
                raise AppError(404, "SKU_NOT_FOUND", f"SKU {sku_in.id} 不存在或不属于该商品")
            incoming_ids.add(sku_in.id)

    removed = [sku for sku in product.skus if sku.id not in incoming_ids]
    referenced: set[int] = set()
    if removed:
        removed_ids = [sku.id for sku in removed]
        referenced = set(
            db.scalars(select(OrderItem.sku_id).where(OrderItem.sku_id.in_(removed_ids)).distinct()).all()
        )
        referenced |= set(
            db.scalars(
                select(InventoryLog.sku_id).where(InventoryLog.sku_id.in_(removed_ids)).distinct()
            ).all()
        )
    sku_stats = {"added": 0, "updated": 0, "deactivated": 0, "deleted": 0}
    for sku in removed:
        if sku.id in referenced:
            sku.is_active = False
            sku_stats["deactivated"] += 1
        else:
            product.skus.remove(sku)
            sku_stats["deleted"] += 1
    if removed:
        db.flush()

    for item in prepared:
        sku_in = item["sku"]
        if sku_in.id is not None:
            row = existing[sku_in.id]
            old_stock = row.stock
            row.sku_code = sku_in.sku_code
            row.spec_values_json = item["spec_values"]
            row.specs_text = item["specs_text"]
            row.price = sku_in.price
            row.original_price = sku_in.original_price
            row.stock = sku_in.stock
            row.unlimited_stock = sku_in.unlimited_stock
            row.image_url = sku_in.image_url
            row.is_active = sku_in.is_active
            row.sort_order = sku_in.sort_order
            row.updated_at = utcnow()
            _log_stock_change(
                db,
                sku_id=row.id,
                product_id=product.id,
                delta=sku_in.stock - old_stock,
                stock_after=sku_in.stock,
                admin=admin,
                note="商品编辑调整库存",
            )
            sku_stats["updated"] += 1
        else:
            product.skus.append(
                ProductSku(
                    product_id=product.id,
                    sku_code=sku_in.sku_code,
                    spec_values_json=item["spec_values"],
                    specs_text=item["specs_text"],
                    price=sku_in.price,
                    original_price=sku_in.original_price,
                    stock=sku_in.stock,
                    unlimited_stock=sku_in.unlimited_stock,
                    image_url=sku_in.image_url,
                    is_active=sku_in.is_active,
                    sort_order=sku_in.sort_order,
                )
            )
            sku_stats["added"] += 1
    if any(sku_stats.values()):
        changes["skus"] = sku_stats

    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise _validation_error("skus", "启用 SKU 的规格组合重复") from exc

    product.updated_at = utcnow()
    recalc_product_summary(db, product.id, touch_updated_at=True)
    if changes:
        log_action(db, admin, "product.update", "product", product.id, changes, ip)
    db.commit()
    return admin_get_product(db, product.id)


def update_product_status(
    db: Session, product_id: int, data: ProductStatusUpdate, admin: User, ip: str | None = None
) -> dict[str, Any]:
    product = get_admin_product(db, product_id)
    target = data.status
    if target == product.status:
        return admin_product_detail(product, low_stock_threshold(db))

    if target == OFF_SALE:
        if product.status != ON_SALE:
            raise AppError(409, "PRODUCT_STATUS_NOT_ALLOWED", "仅已上架的商品可以下架")
        old = product.status
        product.status = OFF_SALE
        product.updated_at = utcnow()
        log_action(db, admin, "product.status", "product", product.id, {"from": old, "to": target}, ip)
        db.commit()
        return admin_get_product(db, product.id)

    errors: list[dict[str, str]] = []
    category = db.get(Category, product.category_id)
    if category is None or not category.is_active:
        errors.append({"field": "category_id", "msg": "所属分类不存在或已停用，请先启用分类"})
    if not product.images:
        errors.append({"field": "images", "msg": "上架至少需要 1 张商品图"})
    if not any(sku.is_active for sku in product.skus):
        errors.append({"field": "skus", "msg": "上架至少需要 1 个启用的 SKU"})
    if not _plain_text(product.detail_html):
        errors.append({"field": "description", "msg": "上架需要填写商品详情"})
    if product.sale_mode == PRESALE:
        now = utcnow()
        tomorrow = now.astimezone(SHANGHAI_TZ).date() + timedelta(days=1)
        cutoff = ensure_utc(product.presale_end_at)
        if cutoff is None:
            errors.append({"field": "presale_end_at", "msg": "预售商品必须填写截单时间"})
        elif cutoff <= now:
            errors.append({"field": "presale_end_at", "msg": "截单时间必须晚于当前时间，请先修改截单时间"})
        ship_at = product.estimated_ship_at
        if ship_at is None:
            errors.append({"field": "estimated_ship_at", "msg": "预售商品必须填写预计发货日期"})
        elif ship_at < tomorrow:
            errors.append({"field": "estimated_ship_at", "msg": "预计发货日期不能早于明天"})
        elif cutoff is not None and ship_at < _min_ship_date(cutoff):
            errors.append({"field": "estimated_ship_at", "msg": "预计发货日期不能早于截单日次日"})
    if errors:
        raise AppError(422, "VALIDATION_ERROR", "商品不满足上架条件", details=errors)

    old = product.status
    product.status = ON_SALE
    if product.published_at is None:
        product.published_at = utcnow()
    product.updated_at = utcnow()
    log_action(db, admin, "product.status", "product", product.id, {"from": old, "to": target}, ip)
    db.commit()
    return admin_get_product(db, product.id)


def delete_product(db: Session, product_id: int, admin: User, ip: str | None = None) -> None:
    product = get_admin_product(db, product_id)
    if db.scalar(select(OrderItem.id).where(OrderItem.product_id == product.id).limit(1)) is not None:
        raise AppError(409, "PRODUCT_HAS_ORDERS", "该商品已有订单记录，不能删除，请改为下架")
    if db.scalar(
        select(InventoryLog.id).where(InventoryLog.product_id == product.id).limit(1)
    ) is not None:
        raise AppError(409, "PRODUCT_HAS_ORDERS", "该商品已有库存流水记录，不能删除")
    if product.status != DRAFT:
        raise AppError(409, "PRODUCT_DELETE_NOT_ALLOWED", "仅草稿状态的商品可以删除，已上架过的商品请下架处理")
    log_action(db, admin, "product.delete", "product", product.id, {"title": product.title}, ip)
    db.delete(product)
    db.commit()


def adjust_sku_stock(
    db: Session, sku_id: int, data: StockAdjustIn, admin: User, ip: str | None = None
) -> dict[str, Any]:
    sku = db.get(ProductSku, sku_id)
    if sku is None:
        raise AppError(404, "SKU_NOT_FOUND", "SKU 不存在")
    changed = False
    if data.stock is not None and data.stock != sku.stock:
        old_stock = sku.stock
        sku.stock = data.stock
        _log_stock_change(
            db,
            sku_id=sku.id,
            product_id=sku.product_id,
            delta=data.stock - old_stock,
            stock_after=data.stock,
            admin=admin,
            note=(data.note or "").strip() or "后台调整库存",
        )
        changed = True
    if data.unlimited_stock is not None and data.unlimited_stock != sku.unlimited_stock:
        sku.unlimited_stock = data.unlimited_stock
        changed = True

    if changed:
        sku.updated_at = utcnow()
        recalc_product_summary(db, sku.product_id, touch_updated_at=False)
        log_action(
            db,
            admin,
            "sku.stock_adjust",
            "sku",
            sku.id,
            {"stock": data.stock, "unlimited_stock": data.unlimited_stock, "note": data.note},
            ip,
        )
        db.commit()
        db.refresh(sku)
    return _sku_out(sku)
