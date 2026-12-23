"""v2.0: presale cutoff, product favorites, flat unique categories

- products 新增 presale_end_at（预售截单时间）及索引 idx_products_presale，并为既有预售商品回填
- 新增 product_favorites（商品收藏）
- categories 去自引用外键，名称全局唯一（uk_categories_name）；
  既有分类数据按 v2.0 的 5 个一级分类（同人本 / 徽章挂件 / 色纸立牌 / 毛绒玩偶 / 其他周边）扁平化并重映射商品

Revision ID: c1f0a9b2d7e4
Revises: b4d7a243d624
Create Date: 2026-12-23 11:20:00.000000
"""
from __future__ import annotations

from datetime import datetime, time, timedelta, timezone
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

import app.db.types  # noqa: F401  (UTCDateTime 类型依赖)

revision: str = "c1f0a9b2d7e4"
down_revision: Union[str, None] = "b4d7a243d624"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# v2.0 默认一级分类（顺序即 sort_order = (index + 1) * 10）
TARGET_CATEGORIES = ["同人本", "徽章挂件", "色纸立牌", "毛绒玩偶", "其他周边"]

# v1.0 旧分类（一级 + 二级）→ v2.0 一级分类映射；未列出的名称：一级保留、二级归入「其他周边」
CATEGORY_NAME_MAP = {
    "同人本": "同人本",
    "同人本 / 画集": "同人本",
    "徽章挂件": "徽章挂件",
    "徽章 / 吧唧": "徽章挂件",
    "圆形吧唧": "徽章挂件",
    "方形徽章": "徽章挂件",
    "色纸立牌": "色纸立牌",
    "亚克力制品": "色纸立牌",
    "立牌": "色纸立牌",
    "挂件": "色纸立牌",
    "纸制品": "色纸立牌",
    "色纸": "色纸立牌",
    "毛绒玩偶": "毛绒玩偶",
    "其他周边": "其他周边",
    "文具 / 杂货": "其他周边",
    "文件夹": "其他周边",
    "贴纸": "其他周边",
    "明信片": "其他周边",
}

_meta = sa.MetaData()
categories_t = sa.Table(
    "categories",
    _meta,
    sa.Column("id", app.db.types.IdType),
    sa.Column("name", sa.String(30)),
    sa.Column("parent_id", app.db.types.IdType),
    sa.Column("sort_order", sa.Integer),
    sa.Column("is_active", sa.Boolean),
    sa.Column("created_at", app.db.types.UTCDateTime),
    sa.Column("updated_at", app.db.types.UTCDateTime),
)
products_t = sa.Table(
    "products",
    _meta,
    sa.Column("id", app.db.types.IdType),
    sa.Column("category_id", app.db.types.IdType),
    sa.Column("sale_mode", sa.String(10)),
    sa.Column("presale_end_at", app.db.types.UTCDateTime),
    sa.Column("estimated_ship_at", sa.Date),
)


def _flatten_categories(bind) -> None:
    """把旧的（可能含二级）分类收敛为一级平铺，并把商品指向收敛后的分类。"""
    rows = bind.execute(sa.select(categories_t).order_by(categories_t.c.id)).mappings().all()
    if not rows:
        return

    def target_of(row) -> str:
        name = row["name"].strip()
        if name in CATEGORY_NAME_MAP:
            return CATEGORY_NAME_MAP[name]
        if row["parent_id"] is None:
            return name  # 未收录的一级分类保留为一级
        return "其他周边"  # 未收录的二级分类归入其他周边

    groups: dict[str, list] = {}
    for row in rows:
        groups.setdefault(target_of(row), []).append(row)

    order = {name: idx for idx, name in enumerate(TARGET_CATEGORIES)}
    ordered_targets = sorted(
        groups, key=lambda n: (order.get(n, len(order)), min(r["id"] for r in groups[n]))
    )

    canonical_ids: list[int] = []
    for target in ordered_targets:
        members = groups[target]
        existing = sorted(
            (r for r in members if r["name"] == target), key=lambda r: (r["parent_id"] is not None, r["id"])
        )
        if existing:
            canonical = existing[0]
        else:
            canonical = sorted(members, key=lambda r: (r["parent_id"] is not None, r["id"]))[0]

        old_ids = [r["id"] for r in members]
        values = {
            "name": target,
            "parent_id": None,
            "is_active": any(bool(r["is_active"]) for r in members),
        }
        if target in order:
            values["sort_order"] = (order[target] + 1) * 10
        bind.execute(
            sa.update(categories_t).where(categories_t.c.id == canonical["id"]).values(**values)
        )
        bind.execute(
            sa.update(products_t)
            .where(products_t.c.category_id.in_(old_ids))
            .values(category_id=canonical["id"])
        )
        canonical_ids.append(canonical["id"])

    # 先解除自引用再删除被合并的旧分类（避免 RESTRICT 外键阻塞）
    bind.execute(sa.update(categories_t).values(parent_id=None))
    bind.execute(sa.delete(categories_t).where(categories_t.c.id.not_in(canonical_ids)))


def _backfill_presale_cutoff(bind) -> None:
    """为既有预售商品补齐截单时间（预计发货日前 15 天）；缺失预计发货日期的同时补齐。"""
    rows = bind.execute(
        sa.select(
            products_t.c.id,
            products_t.c.sale_mode,
            products_t.c.presale_end_at,
            products_t.c.estimated_ship_at,
        )
    ).mappings().all()
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    for row in rows:
        if row["sale_mode"] != "presale" or row["presale_end_at"] is not None:
            continue
        values: dict = {}
        ship = row["estimated_ship_at"]
        if ship is None:
            cutoff = now + timedelta(days=30)
            ship = (cutoff + timedelta(days=30)).date()
            values["estimated_ship_at"] = ship
        else:
            cutoff = datetime.combine(ship - timedelta(days=15), time(12, 0), tzinfo=timezone.utc)
        values["presale_end_at"] = cutoff
        bind.execute(sa.update(products_t).where(products_t.c.id == row["id"]).values(**values))


def upgrade() -> None:
    # 1. 商品：预售截单时间
    op.add_column(
        "products",
        sa.Column("presale_end_at", app.db.types.UTCDateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "idx_products_presale", "products", ["status", "sale_mode", "presale_end_at"], unique=False
    )

    # 2. 商品收藏
    op.create_table(
        "product_favorites",
        sa.Column("user_id", app.db.types.IdType, nullable=False),
        sa.Column("product_id", app.db.types.IdType, nullable=False),
        sa.Column(
            "created_at",
            app.db.types.UTCDateTime(timezone=True),
            server_default=sa.text("(CURRENT_TIMESTAMP)"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["product_id"], ["products.id"], name=op.f("fk_product_favorites_product_id_products"), ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_product_favorites_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("user_id", "product_id", name=op.f("pk_product_favorites")),
    )
    with op.batch_alter_table("product_favorites", schema=None) as batch_op:
        batch_op.create_index("idx_product_favorites_product", ["product_id"], unique=False)
        batch_op.create_index("idx_product_favorites_user", ["user_id", "created_at"], unique=False)

    # 3. 存量数据：分类扁平化 + 预售商品补齐截单时间（须在加唯一约束之前完成）
    bind = op.get_bind()
    _flatten_categories(bind)
    _backfill_presale_cutoff(bind)

    # 4. 分类：去自引用外键、parent_id 保留为普通可空列、名称全局唯一
    with op.batch_alter_table("categories", schema=None) as batch_op:
        batch_op.drop_index("idx_categories_parent")
        batch_op.drop_constraint("fk_categories_parent_id_categories", type_="foreignkey")
        batch_op.drop_column("parent_id")
        batch_op.add_column(sa.Column("parent_id", app.db.types.IdType, nullable=True))
        batch_op.create_index("uk_categories_name", ["name"], unique=True)


def downgrade() -> None:
    # 分类：恢复自引用外键与旧索引（被扁平化的分类数据无法自动还原）
    with op.batch_alter_table("categories", schema=None) as batch_op:
        batch_op.drop_index("uk_categories_name")
        batch_op.drop_column("parent_id")
        batch_op.add_column(sa.Column("parent_id", app.db.types.IdType, nullable=True))
        batch_op.create_foreign_key(
            "fk_categories_parent_id_categories", "categories", ["parent_id"], ["id"], ondelete="RESTRICT"
        )
        batch_op.create_index("idx_categories_parent", ["parent_id"], unique=False)

    op.drop_index("idx_product_favorites_user", table_name="product_favorites")
    op.drop_index("idx_product_favorites_product", table_name="product_favorites")
    op.drop_table("product_favorites")

    op.drop_index("idx_products_presale", table_name="products")
    op.drop_column("products", "presale_end_at")
