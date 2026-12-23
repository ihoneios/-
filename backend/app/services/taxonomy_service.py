from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.catalog import Category, Product
from app.models.user import User
from app.schemas.catalog import CategoryCreate, CategoryUpdate
from app.services.audit import log_action


def _validation_error(field: str, msg: str) -> AppError:
    return AppError(422, "VALIDATION_ERROR", "请求参数有误", details=[{"field": field, "msg": msg}])


def _get_category(db: Session, category_id: int) -> Category:
    row = db.get(Category, category_id)
    if row is None:
        raise AppError(404, "CATEGORY_NOT_FOUND", "分类不存在")
    return row


def list_public_categories(db: Session) -> list[dict[str, Any]]:
    """启用分类两级树：一级在其下启用二级之前，按 sort_order, id 排序。"""
    rows = list(
        db.scalars(
            select(Category)
            .where(Category.is_active.is_(True))
            .order_by(Category.parent_id.is_not(None), Category.sort_order, Category.id)
        ).all()
    )
    roots: dict[int, dict[str, Any]] = {}
    for row in rows:
        node = {
            "id": row.id,
            "name": row.name,
            "parent_id": row.parent_id,
            "level": row.level,
            "sort_order": row.sort_order,
            "is_active": row.is_active,
            "children": [],
        }
        if row.parent_id is None:
            roots[row.id] = node
    for row in rows:
        if row.parent_id is not None and row.parent_id in roots:
            roots[row.parent_id]["children"].append(
                {
                    "id": row.id,
                    "name": row.name,
                    "parent_id": row.parent_id,
                    "level": row.level,
                    "sort_order": row.sort_order,
                    "is_active": row.is_active,
                    "children": [],
                }
            )
    return list(roots.values())


def category_leaf_ids(db: Session, category_id: int) -> list[int]:
    """按一级筛选时展开其下启用二级；二级直接返回自身。不存在返回空列表。"""
    row = db.get(Category, category_id)
    if row is None:
        return []
    if row.level == 1:
        children = list(
            db.scalars(
                select(Category.id).where(
                    Category.parent_id == category_id, Category.is_active.is_(True)
                )
            ).all()
        )
        return [category_id, *children]
    return [category_id]


def _check_parent(db: Session, parent_id: int | None) -> Category | None:
    if parent_id is None:
        return None
    parent = db.get(Category, parent_id)
    if parent is None:
        raise AppError(404, "CATEGORY_NOT_FOUND", "上级分类不存在")
    if parent.level != 1:
        raise _validation_error("parent_id", "最多支持两级分类，上级分类必须是一级分类")
    if not parent.is_active:
        raise _validation_error("parent_id", "上级分类已停用，请先启用")
    return parent


def _check_name_unique(
    db: Session, name: str, parent_id: int | None, *, exclude_id: int | None = None
) -> None:
    stmt = select(Category.id).where(Category.name == name)
    if parent_id is None:
        stmt = stmt.where(Category.parent_id.is_(None))
    else:
        stmt = stmt.where(Category.parent_id == parent_id)
    if exclude_id is not None:
        stmt = stmt.where(Category.id != exclude_id)
    if db.scalar(stmt) is not None:
        raise AppError(409, "CATEGORY_NAME_EXISTS", "同级分类名称已存在")


def admin_list_categories(db: Session) -> list[dict[str, Any]]:
    """后台全部分类（含停用），平铺并带商品数，按树形阅读顺序排序。"""
    rows = list(
        db.scalars(
            select(Category).order_by(
                Category.parent_id.is_not(None), Category.parent_id, Category.sort_order, Category.id
            )
        ).all()
    )
    counts = dict(
        db.execute(
            select(Product.category_id, func.count(Product.id)).group_by(Product.category_id)
        ).all()
    )
    return [
        {
            "id": row.id,
            "name": row.name,
            "parent_id": row.parent_id,
            "level": row.level,
            "sort_order": row.sort_order,
            "is_active": row.is_active,
            "product_count": int(counts.get(row.id, 0)),
            "created_at": row.created_at,
            "updated_at": row.updated_at,
        }
        for row in rows
    ]


def create_category(
    db: Session, data: CategoryCreate, admin: User, ip: str | None = None
) -> dict[str, Any]:
    _check_parent(db, data.parent_id)
    _check_name_unique(db, data.name.strip(), data.parent_id)
    row = Category(
        name=data.name.strip(),
        parent_id=data.parent_id,
        sort_order=data.sort_order,
        is_active=data.is_active,
    )
    db.add(row)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(409, "CATEGORY_NAME_EXISTS", "同级分类名称已存在") from exc
    log_action(
        db,
        admin,
        "category.create",
        "category",
        row.id,
        {"name": row.name, "parent_id": row.parent_id, "level": row.level, "is_active": row.is_active},
        ip,
    )
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "name": row.name,
        "parent_id": row.parent_id,
        "level": row.level,
        "sort_order": row.sort_order,
        "is_active": row.is_active,
        "product_count": 0,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def update_category(
    db: Session, category_id: int, data: CategoryUpdate, admin: User, ip: str | None = None
) -> dict[str, Any]:
    row = _get_category(db, category_id)
    fields = data.model_fields_set
    new_name = data.name.strip() if data.name is not None else row.name
    new_parent = data.parent_id if "parent_id" in fields else row.parent_id
    new_sort = data.sort_order if data.sort_order is not None else row.sort_order
    new_active = data.is_active if data.is_active is not None else row.is_active

    if new_parent == row.id:
        raise _validation_error("parent_id", "分类不能把自己设为上级")
    if "parent_id" in fields or "is_active" in fields:
        _check_parent(db, new_parent)
    if new_name != row.name or new_parent != row.parent_id:
        _check_name_unique(db, new_name, new_parent, exclude_id=row.id)

    before = {
        "name": row.name,
        "parent_id": row.parent_id,
        "level": row.level,
        "sort_order": row.sort_order,
        "is_active": row.is_active,
    }
    row.name = new_name
    row.parent_id = new_parent
    row.sort_order = new_sort
    row.is_active = new_active
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise AppError(409, "CATEGORY_NAME_EXISTS", "同级分类名称已存在") from exc
    after = {
        "name": row.name,
        "parent_id": row.parent_id,
        "level": row.level,
        "sort_order": row.sort_order,
        "is_active": row.is_active,
    }
    changes = {key: {"from": before[key], "to": after[key]} for key in before if before[key] != after[key]}
    if changes:
        log_action(db, admin, "category.update", "category", row.id, changes, ip)
    db.commit()
    db.refresh(row)
    product_count = int(
        db.scalar(select(func.count(Product.id)).where(Product.category_id == row.id)) or 0
    )
    return {
        "id": row.id,
        "name": row.name,
        "parent_id": row.parent_id,
        "level": row.level,
        "sort_order": row.sort_order,
        "is_active": row.is_active,
        "product_count": product_count,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def delete_category(db: Session, category_id: int, admin: User, ip: str | None = None) -> None:
    row = _get_category(db, category_id)
    if db.scalar(select(Category.id).where(Category.parent_id == row.id).limit(1)) is not None:
        raise AppError(409, "CATEGORY_HAS_CHILDREN", "该分类下还有子分类，请先删除或迁走子分类")
    if db.scalar(select(Product.id).where(Product.category_id == row.id).limit(1)) is not None:
        raise AppError(409, "CATEGORY_HAS_PRODUCTS", "该分类下还有商品，请先迁移商品")
    log_action(db, admin, "category.delete", "category", row.id, {"name": row.name}, ip)
    db.delete(row)
    db.commit()
