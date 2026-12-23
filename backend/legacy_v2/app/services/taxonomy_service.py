from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.timeutil import utcnow
from app.models.admin import AdminUser
from app.models.catalog import Character, Category, Ip, Product, Tag, product_tags
from app.schemas.admin import (
    CategoryCreate,
    CategoryUpdate,
    CharacterCreate,
    CharacterUpdate,
    IpCreate,
    IpUpdate,
    TagCreate,
    TagUpdate,
)
from app.services.audit import log_action

# --------------------------------------------------------------------------
# 公共查询（前台）
# --------------------------------------------------------------------------


def list_public_categories(db: Session) -> list[dict[str, Any]]:
    """前台分类列表（v2.0 一级平铺，仅启用项）。

    `parent_id` 恒为 None、`children` 恒为空数组，仅用于兼容 v1.0 响应结构。
    """
    rows = db.scalars(
        select(Category)
        .where(Category.is_active.is_(True))
        .order_by(Category.sort_order, Category.id)
    ).all()
    return [
        {"id": cat.id, "name": cat.name, "parent_id": None, "children": []}
        for cat in rows
    ]


def list_public_ips(db: Session) -> list[dict[str, Any]]:
    ips = db.scalars(
        select(Ip).where(Ip.is_active.is_(True)).order_by(Ip.sort_order, Ip.id)
    ).all()
    return [
        {
            "id": ip.id,
            "name": ip.name,
            "cover_url": ip.cover_url,
            "characters": [
                {"id": c.id, "name": c.name}
                for c in sorted(ip.characters, key=lambda c: (c.sort_order, c.id))
                if c.is_active
            ],
        }
        for ip in ips
    ]


def list_public_tags(db: Session) -> list[Tag]:
    return list(db.scalars(select(Tag).order_by(Tag.id)).all())


# --------------------------------------------------------------------------
# 分类管理
# --------------------------------------------------------------------------


def _product_counts_by_category(db: Session) -> dict[int, int]:
    rows = db.execute(select(Product.category_id, func.count(Product.id)).group_by(Product.category_id)).all()
    return {int(category_id): int(count) for category_id, count in rows}


def _category_out(cat: Category, product_count: int = 0) -> dict[str, Any]:
    return {
        "id": cat.id,
        "name": cat.name,
        "parent_id": None,
        "sort_order": cat.sort_order,
        "is_active": cat.is_active,
        "product_count": product_count,
        "created_at": cat.created_at,
        "updated_at": cat.updated_at,
    }


def _get_category(db: Session, category_id: int) -> Category:
    cat = db.get(Category, category_id)
    if cat is None:
        raise AppError(404, "CATEGORY_NOT_FOUND", "分类不存在")
    return cat


def _reject_parent_id(parent_id: int | None) -> None:
    """v2.0：分类一级平铺，接口不再接受非空 parent_id。"""
    if parent_id is not None:
        raise AppError(
            400,
            "VALIDATION_ERROR",
            "请求参数有误",
            details=[{"field": "parent_id", "msg": "分类为一级平铺，不支持 parent_id"}],
        )


def admin_list_categories(db: Session) -> list[dict[str, Any]]:
    cats = db.scalars(select(Category).order_by(Category.sort_order, Category.id)).all()
    counts = _product_counts_by_category(db)
    return [_category_out(cat, counts.get(cat.id, 0)) for cat in cats]


def _ensure_category_name_unique(db: Session, name: str, exclude_id: int | None = None) -> None:
    """v2.0：分类名称全局唯一（不再区分父级）。"""
    stmt = select(Category.id).where(Category.name == name)
    if exclude_id is not None:
        stmt = stmt.where(Category.id != exclude_id)
    if db.scalar(stmt.limit(1)) is not None:
        raise AppError(409, "CATEGORY_NAME_EXISTS", "已存在同名分类")


def create_category(db: Session, data: CategoryCreate, admin: AdminUser, ip: str | None = None) -> dict[str, Any]:
    _reject_parent_id(data.parent_id)
    _ensure_category_name_unique(db, data.name)
    cat = Category(name=data.name, parent_id=None, sort_order=data.sort_order, is_active=data.is_active)
    db.add(cat)
    db.flush()
    log_action(
        db, admin, "category.create", "category", cat.id,
        {"name": cat.name, "sort_order": cat.sort_order, "is_active": cat.is_active}, ip,
    )
    db.commit()
    db.refresh(cat)
    return _category_out(cat, 0)


def update_category(
    db: Session, category_id: int, data: CategoryUpdate, admin: AdminUser, ip: str | None = None
) -> dict[str, Any]:
    cat = _get_category(db, category_id)
    fields = data.model_fields_set
    changes: dict[str, Any] = {}

    if "parent_id" in fields:
        _reject_parent_id(data.parent_id)

    new_name = data.name if data.name is not None else cat.name
    if "name" in fields and data.name != cat.name:
        _ensure_category_name_unique(db, new_name, exclude_id=cat.id)

    if "name" in fields and data.name is not None and data.name != cat.name:
        changes["name"] = {"from": cat.name, "to": data.name}
        cat.name = data.name
    if data.sort_order is not None and data.sort_order != cat.sort_order:
        changes["sort_order"] = {"from": cat.sort_order, "to": data.sort_order}
        cat.sort_order = data.sort_order
    if data.is_active is not None and data.is_active != cat.is_active:
        changes["is_active"] = {"from": cat.is_active, "to": data.is_active}
        cat.is_active = data.is_active

    cat.updated_at = utcnow()
    if changes:
        log_action(db, admin, "category.update", "category", cat.id, changes, ip)
    db.commit()
    db.refresh(cat)
    counts = _product_counts_by_category(db)
    return _category_out(cat, counts.get(cat.id, 0))


def delete_category(db: Session, category_id: int, admin: AdminUser, ip: str | None = None) -> None:
    cat = _get_category(db, category_id)
    if db.scalar(select(Product.id).where(Product.category_id == cat.id).limit(1)) is not None:
        raise AppError(409, "CATEGORY_HAS_PRODUCTS", "该分类下还有商品（含下架商品），不能删除")
    log_action(db, admin, "category.delete", "category", cat.id, {"name": cat.name}, ip)
    db.delete(cat)
    db.commit()


# --------------------------------------------------------------------------
# IP 与角色管理
# --------------------------------------------------------------------------


def _ip_product_counts(db: Session) -> dict[int, int]:
    rows = db.execute(
        select(Product.ip_id, func.count(Product.id)).where(Product.ip_id.is_not(None)).group_by(Product.ip_id)
    ).all()
    return {int(ip_id): int(count) for ip_id, count in rows}


def _ip_admin_out(ip: Ip, product_count: int = 0) -> dict[str, Any]:
    return {
        "id": ip.id,
        "name": ip.name,
        "cover_url": ip.cover_url,
        "description": ip.description,
        "sort_order": ip.sort_order,
        "is_active": ip.is_active,
        "characters": [
            {
                "id": c.id,
                "ip_id": c.ip_id,
                "name": c.name,
                "sort_order": c.sort_order,
                "is_active": c.is_active,
            }
            for c in sorted(ip.characters, key=lambda c: (c.sort_order, c.id))
        ],
        "product_count": product_count,
        "created_at": ip.created_at,
        "updated_at": ip.updated_at,
    }


def _get_ip(db: Session, ip_id: int) -> Ip:
    ip_obj = db.get(Ip, ip_id)
    if ip_obj is None:
        raise AppError(404, "IP_NOT_FOUND", "IP 不存在")
    return ip_obj


def admin_list_ips(db: Session, keyword: str | None = None) -> list[dict[str, Any]]:
    stmt = select(Ip).order_by(Ip.sort_order, Ip.id)
    if keyword:
        stmt = stmt.where(Ip.name.ilike(f"%{keyword.strip()}%"))
    ips = db.scalars(stmt).all()
    counts = _ip_product_counts(db)
    return [_ip_admin_out(ip_obj, counts.get(ip_obj.id, 0)) for ip_obj in ips]


def create_ip(db: Session, data: IpCreate, admin: AdminUser, ip: str | None = None) -> dict[str, Any]:
    if db.scalar(select(Ip.id).where(Ip.name == data.name).limit(1)) is not None:
        raise AppError(409, "IP_NAME_EXISTS", "已存在同名 IP")
    ip_obj = Ip(
        name=data.name,
        cover_url=data.cover_url,
        description=data.description,
        sort_order=data.sort_order,
        is_active=True,
    )
    db.add(ip_obj)
    db.flush()
    log_action(db, admin, "ip.create", "ip", ip_obj.id, {"name": ip_obj.name}, ip)
    db.commit()
    db.refresh(ip_obj)
    return _ip_admin_out(ip_obj, 0)


def update_ip(db: Session, ip_id: int, data: IpUpdate, admin: AdminUser, ip: str | None = None) -> dict[str, Any]:
    ip_obj = _get_ip(db, ip_id)
    fields = data.model_fields_set
    changes: dict[str, Any] = {}

    if data.name is not None and data.name != ip_obj.name:
        dup = db.scalar(select(Ip.id).where(Ip.name == data.name, Ip.id != ip_obj.id).limit(1))
        if dup is not None:
            raise AppError(409, "IP_NAME_EXISTS", "已存在同名 IP")
        changes["name"] = {"from": ip_obj.name, "to": data.name}
        ip_obj.name = data.name
    if "cover_url" in fields and data.cover_url != ip_obj.cover_url:
        changes["cover_url"] = {"from": ip_obj.cover_url, "to": data.cover_url}
        ip_obj.cover_url = data.cover_url
    if "description" in fields:
        desc = data.description.strip() if isinstance(data.description, str) else None
        if desc != ip_obj.description:
            changes["description"] = {"to": "..." if desc else None}
            ip_obj.description = desc or None
    if data.sort_order is not None and data.sort_order != ip_obj.sort_order:
        changes["sort_order"] = {"from": ip_obj.sort_order, "to": data.sort_order}
        ip_obj.sort_order = data.sort_order
    if data.is_active is not None and data.is_active != ip_obj.is_active:
        changes["is_active"] = {"from": ip_obj.is_active, "to": data.is_active}
        ip_obj.is_active = data.is_active

    ip_obj.updated_at = utcnow()
    if changes:
        log_action(db, admin, "ip.update", "ip", ip_obj.id, changes, ip)
    db.commit()
    db.refresh(ip_obj)
    counts = _ip_product_counts(db)
    return _ip_admin_out(ip_obj, counts.get(ip_obj.id, 0))


def delete_ip(db: Session, ip_id: int, admin: AdminUser, ip: str | None = None) -> None:
    ip_obj = _get_ip(db, ip_id)
    if db.scalar(select(Character.id).where(Character.ip_id == ip_obj.id).limit(1)) is not None:
        raise AppError(409, "IP_IN_USE", "该 IP 下还有角色，请先移除角色")
    if db.scalar(select(Product.id).where(Product.ip_id == ip_obj.id).limit(1)) is not None:
        raise AppError(409, "IP_IN_USE", "该 IP 下还有商品，不能删除")
    log_action(db, admin, "ip.delete", "ip", ip_obj.id, {"name": ip_obj.name}, ip)
    db.delete(ip_obj)
    db.commit()


def _get_character(db: Session, character_id: int) -> Character:
    ch = db.get(Character, character_id)
    if ch is None:
        raise AppError(404, "CHARACTER_NOT_FOUND", "角色不存在")
    return ch


def create_character(db: Session, data: CharacterCreate, admin: AdminUser, ip: str | None = None) -> Character:
    ip_obj = _get_ip(db, data.ip_id)
    dup = db.scalar(
        select(Character.id).where(Character.ip_id == ip_obj.id, Character.name == data.name).limit(1)
    )
    if dup is not None:
        raise AppError(409, "CHARACTER_NAME_EXISTS", "该 IP 下已存在同名角色")
    ch = Character(ip_id=ip_obj.id, name=data.name, sort_order=data.sort_order, is_active=True)
    db.add(ch)
    db.flush()
    log_action(db, admin, "character.create", "character", ch.id, {"ip_id": ip_obj.id, "name": ch.name}, ip)
    db.commit()
    db.refresh(ch)
    return ch


def update_character(
    db: Session, character_id: int, data: CharacterUpdate, admin: AdminUser, ip: str | None = None
) -> Character:
    ch = _get_character(db, character_id)
    changes: dict[str, Any] = {}
    if data.name is not None and data.name != ch.name:
        dup = db.scalar(
            select(Character.id)
            .where(Character.ip_id == ch.ip_id, Character.name == data.name, Character.id != ch.id)
            .limit(1)
        )
        if dup is not None:
            raise AppError(409, "CHARACTER_NAME_EXISTS", "该 IP 下已存在同名角色")
        changes["name"] = {"from": ch.name, "to": data.name}
        ch.name = data.name
    if data.sort_order is not None and data.sort_order != ch.sort_order:
        changes["sort_order"] = {"from": ch.sort_order, "to": data.sort_order}
        ch.sort_order = data.sort_order
    if data.is_active is not None and data.is_active != ch.is_active:
        changes["is_active"] = {"from": ch.is_active, "to": data.is_active}
        ch.is_active = data.is_active
    ch.updated_at = utcnow()
    if changes:
        log_action(db, admin, "character.update", "character", ch.id, changes, ip)
    db.commit()
    db.refresh(ch)
    return ch


def delete_character(db: Session, character_id: int, admin: AdminUser, ip: str | None = None) -> None:
    ch = _get_character(db, character_id)
    if db.scalar(select(Product.id).where(Product.character_id == ch.id).limit(1)) is not None:
        raise AppError(409, "CHARACTER_IN_USE", "该角色已被商品引用，不能删除")
    log_action(db, admin, "character.delete", "character", ch.id, {"ip_id": ch.ip_id, "name": ch.name}, ip)
    db.delete(ch)
    db.commit()


# --------------------------------------------------------------------------
# 标签管理
# --------------------------------------------------------------------------


def _tag_product_counts(db: Session) -> dict[int, int]:
    rows = db.execute(select(product_tags.c.tag_id, func.count()).group_by(product_tags.c.tag_id)).all()
    return {int(tag_id): int(count) for tag_id, count in rows}


def admin_list_tags(db: Session) -> list[dict[str, Any]]:
    counts = _tag_product_counts(db)
    tags = db.scalars(select(Tag).order_by(Tag.id)).all()
    return [{"id": t.id, "name": t.name, "product_count": counts.get(t.id, 0)} for t in tags]


def _get_tag(db: Session, tag_id: int) -> Tag:
    tag = db.get(Tag, tag_id)
    if tag is None:
        raise AppError(404, "TAG_NOT_FOUND", "标签不存在")
    return tag


def create_tag(db: Session, data: TagCreate, admin: AdminUser, ip: str | None = None) -> dict[str, Any]:
    if db.scalar(select(Tag.id).where(Tag.name == data.name).limit(1)) is not None:
        raise AppError(409, "TAG_NAME_EXISTS", "已存在同名标签")
    tag = Tag(name=data.name)
    db.add(tag)
    db.flush()
    log_action(db, admin, "tag.create", "tag", tag.id, {"name": tag.name}, ip)
    db.commit()
    db.refresh(tag)
    return {"id": tag.id, "name": tag.name, "product_count": 0}


def update_tag(db: Session, tag_id: int, data: TagUpdate, admin: AdminUser, ip: str | None = None) -> dict[str, Any]:
    tag = _get_tag(db, tag_id)
    if data.name != tag.name:
        dup = db.scalar(select(Tag.id).where(Tag.name == data.name, Tag.id != tag.id).limit(1))
        if dup is not None:
            raise AppError(409, "TAG_NAME_EXISTS", "已存在同名标签")
        old = tag.name
        tag.name = data.name
        log_action(db, admin, "tag.update", "tag", tag.id, {"name": {"from": old, "to": tag.name}}, ip)
        db.commit()
    counts = _tag_product_counts(db)
    return {"id": tag.id, "name": tag.name, "product_count": counts.get(tag.id, 0)}


def delete_tag(db: Session, tag_id: int, admin: AdminUser, ip: str | None = None) -> None:
    tag = _get_tag(db, tag_id)
    log_action(db, admin, "tag.delete", "tag", tag.id, {"name": tag.name}, ip)
    db.delete(tag)
    db.commit()
