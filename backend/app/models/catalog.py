from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    Computed,
    Date,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
    text,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.timeutil import ensure_utc, utcnow
from app.db.base import NOW_SQL, Base
from app.db.types import BoolType, IdType, JSONType, UTCDateTime
from app.models.enums import ProductStatus, SaleMode


class Category(Base):
    """商品分类（最多两级；level 为生成列，由 parent_id 派生，不可写入）。"""

    __tablename__ = "categories"
    __table_args__ = (
        CheckConstraint("parent_id IS NULL OR parent_id <> id", name="ck_categories_not_self"),
        Index(
            "uk_categories_root_name",
            "name",
            unique=True,
            sqlite_where=text("parent_id IS NULL"),
            postgresql_where=text("parent_id IS NULL"),
        ),
        Index(
            "uk_categories_child_name",
            "parent_id",
            "name",
            unique=True,
            sqlite_where=text("parent_id IS NOT NULL"),
            postgresql_where=text("parent_id IS NOT NULL"),
        ),
        Index("idx_categories_parent", "parent_id", "sort_order", "id"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    parent_id: Mapped[int | None] = mapped_column(IdType, ForeignKey("categories.id", ondelete="RESTRICT"))
    name: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(name) BETWEEN 1 AND 30"), nullable=False
    )
    # 生成列：一级（parent_id IS NULL）为 1，二级为 2；数据库派生，INSERT / UPDATE 均不可写
    level: Mapped[int | None] = mapped_column(
        Integer,
        Computed("CASE WHEN parent_id IS NULL THEN 1 ELSE 2 END", persisted=True),
        nullable=True,
    )
    sort_order: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("sort_order BETWEEN 0 AND 9999"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    is_active: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=True, server_default=true()
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )


class Product(Base):
    """商品 SPU（v3.0：去掉 ip_id / character_id / max_per_user；ip 相关能力整体移除）。

    price_min / price_max / stock_total / has_unlimited_stock / sales_count 为汇总冗余字段，
    由服务层在 SKU 写入 / 扣减 / 回补 / 调整的事务内同步维护（数据库文档 §4.6）。
    列级 CHECK 与 docs/sql/schema_sqlite.sql 逐条对应。
    """

    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("price_max >= price_min", name="ck_products_price_range"),
        CheckConstraint(
            "(sale_mode = 'presale' AND presale_end_at IS NOT NULL AND estimated_ship_at IS NOT NULL) "
            "OR (sale_mode = 'in_stock' AND presale_end_at IS NULL AND estimated_ship_at IS NULL)",
            name="ck_products_presale_fields",
        ),
        CheckConstraint("status <> 'on_sale' OR published_at IS NOT NULL", name="ck_products_published"),
        Index(
            "idx_products_category_default",
            "status",
            "category_id",
            text("sort_weight DESC"),
            text("published_at DESC"),
            text("id DESC"),
        ),
        Index("idx_products_latest", "status", text("published_at DESC"), text("id DESC")),
        Index("idx_products_price_min", "status", "price_min", "id"),
        Index("idx_products_price_max", "status", text("price_max DESC"), text("id DESC")),
        Index("idx_products_sales", "status", text("sales_count DESC"), text("id DESC")),
        Index("idx_products_presale", "status", "sale_mode", "presale_end_at"),
        Index(
            "idx_products_featured",
            "status",
            "is_featured",
            text("sort_weight DESC"),
            text("published_at DESC"),
        ),
        Index("idx_products_admin_updated", text("updated_at DESC"), text("id DESC")),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    category_id: Mapped[int] = mapped_column(
        IdType, ForeignKey("categories.id", ondelete="RESTRICT"), nullable=False
    )
    title: Mapped[str] = mapped_column(
        String(60), CheckConstraint("length(title) BETWEEN 1 AND 60"), nullable=False
    )
    subtitle: Mapped[str | None] = mapped_column(
        String(100), CheckConstraint("subtitle IS NULL OR length(subtitle) <= 100")
    )
    circle_name: Mapped[str | None] = mapped_column(
        String(50), CheckConstraint("circle_name IS NULL OR length(circle_name) <= 50")
    )
    product_type: Mapped[str] = mapped_column(
        String(10),
        CheckConstraint("product_type IN ('doujin', 'official')"),
        nullable=False,
        default="doujin",
        server_default="doujin",
    )
    sale_mode: Mapped[str] = mapped_column(
        String(10),
        CheckConstraint("sale_mode IN ('in_stock', 'presale')"),
        nullable=False,
        default="in_stock",
        server_default="in_stock",
    )
    status: Mapped[str] = mapped_column(
        String(10),
        CheckConstraint("status IN ('draft', 'on_sale', 'off_sale')"),
        nullable=False,
        default=ProductStatus.DRAFT.value,
        server_default="draft",
    )
    cover_url: Mapped[str] = mapped_column(
        String(500),
        CheckConstraint("length(cover_url) <= 500"),
        nullable=False,
        default="",
        server_default="",
    )
    detail_html: Mapped[str | None] = mapped_column(
        Text, CheckConstraint("detail_html IS NULL OR length(detail_html) <= 20000")
    )
    purchase_notice: Mapped[str | None] = mapped_column(
        Text, CheckConstraint("purchase_notice IS NULL OR length(purchase_notice) <= 1000")
    )
    presale_end_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    estimated_ship_at: Mapped[date | None] = mapped_column(
        Date,
        CheckConstraint("estimated_ship_at IS NULL OR date(estimated_ship_at) IS estimated_ship_at"),
    )
    price_min: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("price_min BETWEEN 0 AND 9999999"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    price_max: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("price_max BETWEEN 0 AND 9999999"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    stock_total: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("stock_total >= 0"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    has_unlimited_stock: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=False, server_default=false()
    )
    sales_count: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("sales_count >= 0"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    view_count: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("view_count >= 0"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    sort_weight: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("sort_weight BETWEEN 0 AND 9999"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    is_featured: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=False, server_default=false()
    )
    published_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )

    category: Mapped[Category] = relationship(lazy="joined")
    images: Mapped[list["ProductImage"]] = relationship(
        back_populates="product",
        order_by="ProductImage.sort_order, ProductImage.id",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    specs: Mapped[list["ProductSpec"]] = relationship(
        back_populates="product",
        order_by="ProductSpec.sort_order, ProductSpec.id",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    skus: Mapped[list["ProductSku"]] = relationship(
        back_populates="product",
        order_by="ProductSku.sort_order, ProductSku.id",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    # ---- 由 SKU / 图集派生的只读属性，供接口序列化直接读取 ----
    @property
    def active_skus(self) -> list["ProductSku"]:
        return [sku for sku in self.skus if sku.is_active]

    @property
    def public_skus(self) -> list["ProductSku"]:
        return [sku for sku in self.skus if sku.is_active]

    @property
    def sold_out(self) -> bool:
        return not any(sku.available for sku in self.active_skus)

    @property
    def original_price(self) -> int | None:
        prices = [sku.original_price for sku in self.active_skus if sku.original_price is not None]
        return max(prices) if prices else None

    @property
    def image_urls(self) -> list[str]:
        return [image.url for image in self.images]

    def is_presale_ended(self, now: datetime | None = None) -> bool:
        """预售截单判定（读时派生，不落库）；现货恒为 False。"""
        if self.sale_mode != SaleMode.PRESALE.value or self.presale_end_at is None:
            return False
        cutoff = ensure_utc(self.presale_end_at)
        assert cutoff is not None
        current = ensure_utc(now) if now is not None else utcnow()
        assert current is not None
        return cutoff <= current

    @property
    def presale_ended(self) -> bool:
        return self.is_presale_ended()


class ProductImage(Base):
    """商品图集（每商品 1–10 张由服务层校验，按 sort_order 升序）。"""

    __tablename__ = "product_images"
    __table_args__ = (Index("idx_product_images_product", "product_id", "sort_order", "id"),)

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        IdType, ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    url: Mapped[str] = mapped_column(
        String(500), CheckConstraint("length(url) BETWEEN 1 AND 500"), nullable=False
    )
    sort_order: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("sort_order BETWEEN 0 AND 999"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )

    product: Mapped[Product] = relationship(back_populates="images")


class ProductSpec(Base):
    """规格维度定义（如「尺寸」「版本」，每商品 0–2 维由服务层校验；无 created_at）。"""

    __tablename__ = "product_specs"
    __table_args__ = (
        UniqueConstraint("product_id", "name", name="uk_product_specs_name"),
        Index("idx_product_specs_product", "product_id", "sort_order", "id"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        IdType, ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(
        String(20), CheckConstraint("length(name) BETWEEN 1 AND 20"), nullable=False
    )
    values_json: Mapped[list[Any]] = mapped_column(
        JSONType,
        CheckConstraint(
            "json_valid(values_json) AND json_type(values_json) = 'array' "
            "AND json_array_length(values_json) BETWEEN 1 AND 20"
        ),
        nullable=False,
        default=list,
        server_default=text("'[]'"),
    )
    sort_order: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("sort_order BETWEEN 0 AND 99"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )

    product: Mapped[Product] = relationship(back_populates="specs")


class ProductSku(Base):
    """SKU（v3.0 由 skus 改名而来；规格组合 × 价格 × 库存）。

    无规格商品也写一条 SKU：spec_values_json = '{}'、specs_text = ''。
    启用 SKU 在同一商品内规格唯一由部分唯一索引 uk_skus_active_specs 保证；
    uk_skus_id_product (id, product_id) 是复合外键（order_items / inventory_logs）引用的超键。
    """

    __tablename__ = "product_skus"
    __table_args__ = (
        CheckConstraint("original_price IS NULL OR original_price > price", name="ck_skus_original_price"),
        UniqueConstraint("id", "product_id", name="uk_skus_id_product"),
        Index(
            "uk_skus_active_specs",
            "product_id",
            "specs_text",
            unique=True,
            sqlite_where=text("is_active = 1"),
            postgresql_where=text("is_active"),
        ),
        Index("idx_skus_product", "product_id", "is_active", "sort_order", "id"),
        Index(
            "idx_skus_code",
            "sku_code",
            sqlite_where=text("sku_code IS NOT NULL"),
            postgresql_where=text("sku_code IS NOT NULL"),
        ),
        Index(
            "idx_skus_low_stock",
            "stock",
            sqlite_where=text("is_active = 1 AND unlimited_stock = 0"),
            postgresql_where=text("is_active AND NOT unlimited_stock"),
        ),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(
        IdType, ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    sku_code: Mapped[str | None] = mapped_column(
        String(50), CheckConstraint("sku_code IS NULL OR length(sku_code) <= 50")
    )
    spec_values_json: Mapped[dict[str, Any]] = mapped_column(
        JSONType,
        CheckConstraint("json_valid(spec_values_json) AND json_type(spec_values_json) = 'object'"),
        nullable=False,
        default=dict,
        server_default=text("'{}'"),
    )
    specs_text: Mapped[str] = mapped_column(
        String(120),
        CheckConstraint("length(specs_text) <= 120"),
        nullable=False,
        default="",
        server_default="",
    )
    price: Mapped[int] = mapped_column(
        Integer, CheckConstraint("price BETWEEN 1 AND 9999999"), nullable=False
    )
    original_price: Mapped[int | None] = mapped_column(
        Integer, CheckConstraint("original_price IS NULL OR original_price BETWEEN 1 AND 9999999")
    )
    stock: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("stock BETWEEN 0 AND 999999"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    unlimited_stock: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=False, server_default=false()
    )
    image_url: Mapped[str | None] = mapped_column(
        String(500), CheckConstraint("image_url IS NULL OR length(image_url) <= 500")
    )
    is_active: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=True, server_default=true()
    )
    sort_order: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("sort_order BETWEEN 0 AND 9999"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )

    product: Mapped[Product] = relationship(back_populates="skus")

    @property
    def available(self) -> bool:
        return bool(self.unlimited_stock or self.stock > 0)
