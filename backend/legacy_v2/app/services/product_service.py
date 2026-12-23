from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import ensure_utc, iso_utc, utcnow
from app.models.admin import AdminUser
from app.models.catalog import Category, Character, Ip, Product, ProductImage, ProductSpec, Sku, Tag
from app.models.enums import (
    InventoryLogType,
    OrderStatus,
    ProductStatus,
    ProductType,
    SaleMode,
)
from app.models.trade import InventoryLog, OrderItem
from app.schemas.admin import ProductStatusUpdate, ProductUpsert, StockAdjustIn
from app.services.audit import log_action
from app.services.settings_service import get_all_settings

ON_SALE = ProductStatus.ON_SALE.value
DRAFT = ProductStatus.DRAFT.value
OFF_SALE = ProductStatus.OFF_SALE.value
PRESALE = SaleMode.PRESALE.value
SHANGHAI_TZ = timezone(timedelta(hours=8))

PUBLIC_SORTS = ("default", "latest", "price_asc", "price_desc", "sales")


def _shanghai_date(value: datetime) -> date:
    """把 UTC 时间折算为 Asia/Shanghai 自然日（用于截单日口径）。"""
    normalized = ensure_utc(value)
    assert normalized is not None
    return normalized.astimezone(SHANGHAI_TZ).date()


def _min_ship_date(cutoff: datetime) -> date:
    """预计发货日期不得早于截单时间所在自然日（Asia/Shanghai）的次日。"""
    return _shanghai_date(cutoff) + timedelta(days=1)


def _normalize_cutoff(value: datetime | None) -> datetime | None:
    """截单时间统一为 UTC、精确到秒（接口同样按秒序列化，避免比较时精度不一致）。"""
    normalized = ensure_utc(value)
    return normalized.replace(microsecond=0) if normalized is not None else None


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
    ip_id: int | None = None,
    character_id: int | None = None,
    tag_id: int | None = None,
    product_type: str | None = None,
    sale_mode: str | None = None,
    is_featured: bool | None = None,
    sort: str = "default",
    page: int = 1,
    page_size: int = 20,
) -> tuple[list[Product], int]:
    conds: list[Any] = [Product.status == ON_SALE]
    if keyword and keyword.strip():
        pattern = f"%{keyword.strip()}%"
        conds.append(
            or_(
                Product.title.ilike(pattern),
                Product.subtitle.ilike(pattern),
                Product.studio_name.ilike(pattern),
                Product.ip.has(Ip.name.ilike(pattern)),
                Product.character.has(Character.name.ilike(pattern)),
            )
        )
    if category_id is not None:
        conds.append(Product.category_id == category_id)
    if ip_id is not None:
        conds.append(Product.ip_id == ip_id)
    if character_id is not None:
        conds.append(Product.character_id == character_id)
    if tag_id is not None:
        conds.append(Product.tags.any(Tag.id == tag_id))
    if product_type is not None:
        conds.append(Product.product_type == product_type)
    if sale_mode is not None:
        conds.append(Product.sale_mode == sale_mode)
    if is_featured is not None:
        conds.append(Product.is_featured.is_(is_featured))

    total = db.scalar(select(func.count(Product.id)).where(*conds)) or 0
    order_by = _public_order_by(sort if sort in PUBLIC_SORTS else "default")
    stmt = (
        select(Product)
        .where(*conds)
        .order_by(*order_by)
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = db.scalars(stmt).unique().all()
    return list(rows), int(total)


def get_public_product(db: Session, product_id: int, *, count_view: bool = True) -> Product:
    product = db.get(Product, product_id)
    if product is None or product.status != ON_SALE:
        raise AppError(404, "PRODUCT_NOT_FOUND", "商品不存在或已下架")
    if count_view:
        product.view_count += 1
        db.commit()
    return product


def get_related_products(db: Session, product: Product, limit: int = 4) -> list[Product]:
    same_scope = [Product.category_id == product.category_id]
    if product.ip_id is not None:
        same_scope.append(Product.ip_id == product.ip_id)
    stmt = (
        select(Product)
        .where(Product.status == ON_SALE, Product.id != product.id, or_(*same_scope))
        .order_by(Product.sales_count.desc(), Product.id.desc())
        .limit(limit)
    )
    return list(db.scalars(stmt).unique().all())


# ==========================================================================
# 后台：序列化辅助
# ==========================================================================


def low_stock_threshold(db: Session) -> int:
    return int(get_all_settings(db)["shop.low_stock_threshold"])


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
    stats = stock_stats(product, threshold)
    return {
        "id": product.id,
        "title": product.title,
        "subtitle": product.subtitle,
        "cover_url": product.cover_url,
        "product_type": product.product_type,
        "sale_mode": product.sale_mode,
        "status": product.status,
        "category": product.category,
        "ip": product.ip,
        "price_min": product.price_min,
        "price_max": product.price_max,
        "sales_count": product.sales_count,
        "is_featured": product.is_featured,
        "presale_end_at": product.presale_end_at,
        "presale_ended": product.presale_ended,
        "updated_at": product.updated_at,
        **stats,
    }


def admin_product_detail(product: Product, threshold: int) -> dict[str, Any]:
    stats = stock_stats(product, threshold)
    return {
        "id": product.id,
        "title": product.title,
        "subtitle": product.subtitle,
        "cover_url": product.cover_url,
        "product_type": product.product_type,
        "sale_mode": product.sale_mode,
        "status": product.status,
        "category": product.category,
        "ip": product.ip,
        "character": product.character,
        "studio_name": product.studio_name,
        "description": product.description,
        "purchase_notice": product.purchase_notice,
        "price_min": product.price_min,
        "price_max": product.price_max,
        "presale_end_at": product.presale_end_at,
        "presale_ended": product.presale_ended,
        "estimated_ship_at": product.estimated_ship_at,
        "sort_weight": product.sort_weight,
        "sales_count": product.sales_count,
        "is_featured": product.is_featured,
        "published_at": product.published_at,
        "created_at": product.created_at,
        "updated_at": product.updated_at,
        "tags": list(product.tags),
        "images": [image.url for image in product.images],
        "specs": list(product.specs),
        "skus": list(product.skus),
        **stats,
    }


# ==========================================================================
# 后台：列表 / 详情
# ==========================================================================


def _stock_warning_condition(threshold: int):
    low = exists().where(
        Sku.product_id == Product.id,
        Sku.is_active.is_(True),
        Sku.unlimited_stock.is_(False),
        Sku.stock <= threshold,
    )
    sold_out = ~exists().where(
        Sku.product_id == Product.id,
        Sku.is_active.is_(True),
        or_(Sku.unlimited_stock.is_(True), Sku.stock > 0),
    )
    return or_(low, sold_out)


def admin_list_products(
    db: Session,
    *,
    keyword: str | None = None,
    status: str | None = None,
    category_id: int | None = None,
    ip_id: int | None = None,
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
                Product.studio_name.ilike(pattern),
            )
        )
    if status:
        conds.append(Product.status == status)
    if category_id is not None:
        conds.append(Product.category_id == category_id)
    if ip_id is not None:
        conds.append(Product.ip_id == ip_id)
    if product_type:
        conds.append(Product.product_type == product_type)
    if sale_mode:
        conds.append(Product.sale_mode == sale_mode)
    if stock_warning:
        conds.append(_stock_warning_condition(threshold))

    total = db.scalar(select(func.count(Product.id)).where(*conds)) or 0
    stmt = (
        select(Product)
        .where(*conds)
        .order_by(Product.updated_at.desc(), Product.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = db.scalars(stmt).unique().all()
    return [admin_product_list_item(p, threshold) for p in rows], int(total)


def get_admin_product(db: Session, product_id: int) -> Product:
    product = db.get(Product, product_id)
    if product is None:
        raise AppError(404, "PRODUCT_NOT_FOUND", "商品不存在")
    return product


def admin_get_product(db: Session, product_id: int) -> dict[str, Any]:
    product = get_admin_product(db, product_id)
    return admin_product_detail(product, low_stock_threshold(db))


# ==========================================================================
# 后台：保存商品
# ==========================================================================


def _validation_error(field: str, msg: str) -> AppError:
    return AppError(422, "VALIDATION_ERROR", "请求参数有误", details=[{"field": field, "msg": msg}])


def _prepare_skus(data: ProductUpsert) -> list[dict[str, Any]]:
    """校验规格维度与 SKU 组合，返回带 specs_text 的预处理列表。"""
    spec_names = [spec.name for spec in data.specs]
    if len(set(spec_names)) != len(spec_names):
        raise _validation_error("specs", "规格维度名称不能重复")
    value_map = {spec.name: list(spec.values) for spec in data.specs}

    prepared: list[dict[str, Any]] = []
    seen: dict[tuple[str, ...], int] = {}
    for idx, sku in enumerate(data.skus):
        field = f"skus.{idx}.spec_values"
        for key in sku.spec_values:
            if key not in value_map:
                raise _validation_error(field, f"存在未定义的规格维度「{key}」")
        values: dict[str, str] = {}
        for name in spec_names:
            if name not in sku.spec_values:
                raise _validation_error(field, f"缺少规格维度「{name}」的取值")
            value = str(sku.spec_values[name]).strip()
            if value not in value_map[name]:
                raise _validation_error(field, f"规格值「{value}」不在维度「{name}」的可选范围内")
            values[name] = value
        combo = tuple(values[name] for name in spec_names)
        if combo in seen:
            raise _validation_error(field, f"规格组合与第 {seen[combo] + 1} 行重复")
        seen[combo] = idx
        prepared.append(
            {
                "sku": sku,
                "index": idx,
                "spec_values": values,
                "specs_text": " / ".join(combo),
            }
        )
    return prepared


def _validate_taxonomy(db: Session, data: ProductUpsert) -> Category:
    category = db.get(Category, data.category_id)
    if category is None:
        raise AppError(404, "CATEGORY_NOT_FOUND", "所属分类不存在")
    if data.ip_id is not None and db.get(Ip, data.ip_id) is None:
        raise AppError(404, "IP_NOT_FOUND", "所属 IP 不存在")
    if data.character_id is not None:
        if data.ip_id is None:
            raise _validation_error("character_id", "选择角色前需先选择所属 IP")
        character = db.get(Character, data.character_id)
        if character is None:
            raise AppError(404, "CHARACTER_NOT_FOUND", "角色不存在")
        if character.ip_id != data.ip_id:
            raise _validation_error("character_id", "所选角色不属于当前 IP")
    tag_ids = list(dict.fromkeys(data.tag_ids))
    if tag_ids:
        found = set(db.scalars(select(Tag.id).where(Tag.id.in_(tag_ids))).all())
        missing = [tid for tid in tag_ids if tid not in found]
        if missing:
            raise AppError(404, "TAG_NOT_FOUND", f"标签不存在：{missing}")
    return category


def _assert_save_rules(
    data: ProductUpsert,
    category: Category,
    prepared: list[dict[str, Any]],
    *,
    publish: bool,
    is_create: bool,
    existing_ship_at: date | None = None,
) -> None:
    now = utcnow()
    tomorrow = now.astimezone(SHANGHAI_TZ).date() + timedelta(days=1)
    if data.sale_mode == SaleMode.PRESALE:
        cutoff = _normalize_cutoff(data.presale_end_at)
        if cutoff is None:
            raise _validation_error("presale_end_at", "预售商品必须填写截单时间")
        # 新建预售商品时截单时间须晚于当前时刻；编辑已有商品可改为过去时刻（即提前截单），
        # 是否可售由读时派生的 presale_ended 判定，重新上架时另行校验必须为未来时间
        if is_create and cutoff <= now:
            raise _validation_error("presale_end_at", "截单时间必须晚于当前时间")
        ship_at = data.estimated_ship_at
        if ship_at is None:
            raise _validation_error("estimated_ship_at", "预售商品必须填写预计发货日期")
        if ship_at < _min_ship_date(cutoff):
            raise _validation_error("estimated_ship_at", "预计发货日期不能早于截单日次日")
        date_changed = existing_ship_at is None or ship_at != existing_ship_at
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


def _price_range(prepared: list[dict[str, Any]]) -> tuple[int, int]:
    prices = [item["sku"].price for item in prepared if item["sku"].is_active]
    if not prices:
        return 0, 0
    return min(prices), max(prices)


def create_product(db: Session, data: ProductUpsert, admin: AdminUser, ip: str | None = None) -> dict[str, Any]:
    status = (data.status or DRAFT) if data.status in (DRAFT, ProductStatus.ON_SALE.value) else DRAFT
    publish = status == ON_SALE
    prepared = _prepare_skus(data)
    category = _validate_taxonomy(db, data)
    _assert_save_rules(data, category, prepared, publish=publish, is_create=True)

    price_min, price_max = _price_range(prepared)
    images = list(data.images)
    now = utcnow()
    presale_end_at = _normalize_cutoff(data.presale_end_at) if data.sale_mode == SaleMode.PRESALE else None
    product = Product(
        title=data.title,
        subtitle=data.subtitle,
        product_type=data.product_type.value,
        sale_mode=data.sale_mode.value,
        status=status,
        category_id=category.id,
        ip_id=data.ip_id,
        character_id=data.character_id,
        studio_name=data.studio_name,
        cover_url=images[0].url if images else "",
        description=data.description,
        purchase_notice=data.purchase_notice,
        price_min=price_min,
        price_max=price_max,
        presale_end_at=presale_end_at,
        estimated_ship_at=data.estimated_ship_at if data.sale_mode == SaleMode.PRESALE else None,
        sort_weight=data.sort_weight,
        is_featured=data.is_featured,
        published_at=now if publish else None,
    )
    db.add(product)
    db.flush()

    for idx, image in enumerate(images):
        db.add(ProductImage(product_id=product.id, url=image.url, sort_order=idx))
    for spec in data.specs:
        db.add(ProductSpec(product_id=product.id, name=spec.name, values=list(spec.values), sort_order=spec.sort_order))
    for item in prepared:
        sku = item["sku"]
        db.add(
            Sku(
                product_id=product.id,
                sku_code=sku.sku_code,
                spec_values=item["spec_values"],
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
    tag_ids = list(dict.fromkeys(data.tag_ids))
    if tag_ids:
        product.tags = list(db.scalars(select(Tag).where(Tag.id.in_(tag_ids))).all())

    log_action(db, admin, "product.create", "product", product.id, {"title": product.title, "status": status}, ip)
    db.commit()
    db.refresh(product)
    return admin_product_detail(product, low_stock_threshold(db))


def update_product(
    db: Session, product_id: int, data: ProductUpsert, admin: AdminUser, ip: str | None = None
) -> dict[str, Any]:
    product = get_admin_product(db, product_id)
    prepared = _prepare_skus(data)
    category = _validate_taxonomy(db, data)
    _assert_save_rules(
        data,
        category,
        prepared,
        publish=False,
        is_create=False,
        existing_ship_at=product.estimated_ship_at,
    )

    changes: dict[str, Any] = {}
    simple_fields = (
        "title",
        "subtitle",
        "studio_name",
        "description",
        "purchase_notice",
        "is_featured",
        "sort_weight",
        "character_id",
        "ip_id",
        "category_id",
    )
    for field in simple_fields:
        new_value = getattr(data, field)
        old_value = getattr(product, field)
        if new_value != old_value:
            changes[field] = {"from": old_value, "to": new_value}
            setattr(product, field, new_value)

    if data.product_type.value != product.product_type:
        changes["product_type"] = {"from": product.product_type, "to": data.product_type.value}
        product.product_type = data.product_type.value
    if data.sale_mode.value != product.sale_mode:
        changes["sale_mode"] = {"from": product.sale_mode, "to": data.sale_mode.value}
        product.sale_mode = data.sale_mode.value

    new_ship_at = data.estimated_ship_at if data.sale_mode == SaleMode.PRESALE else None
    if new_ship_at != product.estimated_ship_at:
        changes["estimated_ship_at"] = {
            "from": product.estimated_ship_at.isoformat() if product.estimated_ship_at else None,
            "to": new_ship_at.isoformat() if new_ship_at else None,
        }
        product.estimated_ship_at = new_ship_at

    new_presale_end_at = _normalize_cutoff(data.presale_end_at) if data.sale_mode == SaleMode.PRESALE else None
    if new_presale_end_at != _normalize_cutoff(product.presale_end_at):
        changes["presale_end_at"] = {
            "from": iso_utc(product.presale_end_at),
            "to": iso_utc(new_presale_end_at),
        }
        product.presale_end_at = new_presale_end_at

    # 图集：整体替换，首张为封面
    old_urls = [image.url for image in product.images]
    new_urls = [image.url for image in data.images]
    if old_urls != new_urls:
        changes["images"] = {"from": len(old_urls), "to": len(new_urls)}
        product.images.clear()
        db.flush()
        for idx, image in enumerate(data.images):
            product.images.append(ProductImage(url=image.url, sort_order=idx))
        product.cover_url = new_urls[0] if new_urls else ""

    # 规格维度：整体替换（无外部引用，先删后插避免唯一约束冲突）
    old_specs = [(spec.name, list(spec.values)) for spec in product.specs]
    new_specs = [(spec.name, list(spec.values)) for spec in data.specs]
    if old_specs != new_specs:
        changes["specs"] = {"from": [s[0] for s in old_specs], "to": [s[0] for s in new_specs]}
        product.specs.clear()
        db.flush()
        for spec in data.specs:
            product.specs.append(ProductSpec(name=spec.name, values=list(spec.values), sort_order=spec.sort_order))

    # SKU：按 id 匹配更新，缺席者按是否被订单引用决定物理删除或停用
    existing = {sku.id: sku for sku in product.skus}
    incoming_ids: set[int] = set()
    for item in prepared:
        sku_in = item["sku"]
        if sku_in.id is not None:
            if sku_in.id not in existing:
                raise AppError(404, "SKU_NOT_FOUND", f"SKU {sku_in.id} 不存在或不属于该商品")
            incoming_ids.add(sku_in.id)

    removed = [sku for sku in product.skus if sku.id not in incoming_ids]
    removed_ids = [sku.id for sku in removed]
    referenced: set[int] = set()
    if removed_ids:
        referenced = set(
            db.scalars(select(OrderItem.sku_id).where(OrderItem.sku_id.in_(removed_ids)).distinct()).all()
        )
    sku_stats = {"added": 0, "updated": 0, "deactivated": 0, "deleted": 0}
    for sku in removed:
        if sku.id in referenced:
            sku.is_active = False
            sku.updated_at = utcnow()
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
            row.spec_values = item["spec_values"]
            row.specs_text = item["specs_text"]
            row.price = sku_in.price
            row.original_price = sku_in.original_price
            row.stock = sku_in.stock
            row.unlimited_stock = sku_in.unlimited_stock
            row.image_url = sku_in.image_url
            row.is_active = sku_in.is_active
            row.sort_order = sku_in.sort_order
            row.updated_at = utcnow()
            if old_stock != sku_in.stock:
                db.add(
                    InventoryLog(
                        sku_id=row.id,
                        product_id=product.id,
                        type=InventoryLogType.ADMIN_ADJUST.value,
                        delta=sku_in.stock - old_stock,
                        stock_after=sku_in.stock,
                        operator_admin_id=admin.id,
                        note="商品编辑调整库存",
                    )
                )
            sku_stats["updated"] += 1
        else:
            product.skus.append(
                Sku(
                    product_id=product.id,
                    sku_code=sku_in.sku_code,
                    spec_values=item["spec_values"],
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

    # 标签
    tag_ids = list(dict.fromkeys(data.tag_ids))
    old_tag_ids = sorted(tag.id for tag in product.tags)
    if sorted(tag_ids) != old_tag_ids:
        changes["tags"] = {"from": old_tag_ids, "to": sorted(tag_ids)}
        product.tags = list(db.scalars(select(Tag).where(Tag.id.in_(tag_ids))).all()) if tag_ids else []

    # 价格区间由启用 SKU 重算
    price_min, price_max = _price_range(prepared)
    if (price_min, price_max) != (product.price_min, product.price_max):
        changes["price_range"] = {"from": [product.price_min, product.price_max], "to": [price_min, price_max]}
        product.price_min = price_min
        product.price_max = price_max

    product.updated_at = utcnow()
    if changes:
        log_action(db, admin, "product.update", "product", product.id, changes, ip)
    db.commit()
    db.refresh(product)
    return admin_product_detail(product, low_stock_threshold(db))


def update_product_status(
    db: Session, product_id: int, data: ProductStatusUpdate, admin: AdminUser, ip: str | None = None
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
        db.refresh(product)
        return admin_product_detail(product, low_stock_threshold(db))

    # 目标：on_sale（来自 draft / off_sale）
    errors: list[dict[str, str]] = []
    category = db.get(Category, product.category_id)
    if category is None or not category.is_active:
        errors.append({"field": "category_id", "msg": "所属分类不存在或已停用，请先启用分类"})
    if not product.images:
        errors.append({"field": "images", "msg": "上架至少需要 1 张商品图"})
    if not any(sku.is_active for sku in product.skus):
        errors.append({"field": "skus", "msg": "上架至少需要 1 个启用的 SKU"})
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
    db.refresh(product)
    return admin_product_detail(product, low_stock_threshold(db))


def delete_product(db: Session, product_id: int, admin: AdminUser, ip: str | None = None) -> None:
    product = get_admin_product(db, product_id)
    if db.scalar(select(OrderItem.id).where(OrderItem.product_id == product.id).limit(1)) is not None:
        raise AppError(409, "PRODUCT_HAS_ORDERS", "该商品已有订单记录，不能删除，请改为下架")
    if product.status != DRAFT:
        raise AppError(409, "PRODUCT_DELETE_NOT_ALLOWED", "仅草稿状态的商品可以删除，已上架过的商品请下架处理")
    log_action(db, admin, "product.delete", "product", product.id, {"title": product.title}, ip)
    db.delete(product)
    db.commit()


def adjust_sku_stock(
    db: Session, sku_id: int, data: StockAdjustIn, admin: AdminUser, ip: str | None = None
) -> Sku:
    sku = db.get(Sku, sku_id)
    if sku is None:
        raise AppError(404, "SKU_NOT_FOUND", "SKU 不存在")
    now = utcnow()
    changed = False

    if data.stock is not None and data.stock != sku.stock:
        old_stock = sku.stock
        sku.stock = data.stock
        db.add(
            InventoryLog(
                sku_id=sku.id,
                product_id=sku.product_id,
                type=InventoryLogType.ADMIN_ADJUST.value,
                delta=data.stock - old_stock,
                stock_after=data.stock,
                operator_admin_id=admin.id,
                note=(data.note or "").strip() or "后台调整库存",
            )
        )
        changed = True
    if data.unlimited_stock is not None and data.unlimited_stock != sku.unlimited_stock:
        sku.unlimited_stock = data.unlimited_stock
        db.add(
            InventoryLog(
                sku_id=sku.id,
                product_id=sku.product_id,
                type=InventoryLogType.ADMIN_ADJUST.value,
                delta=0,
                stock_after=sku.stock,
                operator_admin_id=admin.id,
                note=(data.note or "").strip() or ("切换为不限库存" if data.unlimited_stock else "切换为限量库存"),
            )
        )
        changed = True

    if changed:
        sku.updated_at = now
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
    return sku


def count_order_items_for_product(db: Session, product_id: int) -> int:
    return int(db.scalar(select(func.count(OrderItem.id)).where(OrderItem.product_id == product_id)) or 0)


__all__ = [
    "PUBLIC_SORTS",
    "ON_SALE",
    "DRAFT",
    "OFF_SALE",
    "OrderStatus",
    "ProductType",
    "list_public_products",
    "get_public_product",
    "get_related_products",
    "low_stock_threshold",
    "stock_stats",
    "admin_product_list_item",
    "admin_product_detail",
    "admin_list_products",
    "get_admin_product",
    "admin_get_product",
    "create_product",
    "update_product",
    "update_product_status",
    "delete_product",
    "adjust_sku_stock",
]
