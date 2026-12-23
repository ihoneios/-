from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    ForeignKey,
    Index,
    Integer,
    String,
    Table,
    Text,
    UniqueConstraint,
    false,
    text,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.timeutil import ensure_utc, utcnow
from app.db.base import ActiveFlagMixin, Base, CreatedAtMixin, TimestampMixin
from app.db.types import IdType, JSONType, UTCDateTime
from app.models.enums import ProductStatus, SaleMode


class Category(Base, ActiveFlagMixin, TimestampMixin):
    """商品分类（v2.0 起一级平铺：parent_id 保留字段但恒为 NULL，名称全局唯一）。"""

    __tablename__ = "categories"
    __table_args__ = (Index("uk_categories_name", "name", unique=True),)

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(30), nullable=False)
    parent_id: Mapped[int | None] = mapped_column(IdType)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class Ip(Base, ActiveFlagMixin, TimestampMixin):
    __tablename__ = "ips"

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(60), nullable=False, unique=True)
    cover_url: Mapped[str | None] = mapped_column(String(500))
    description: Mapped[str | None] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    characters: Mapped[list["Character"]] = relationship(
        back_populates="ip", order_by="Character.sort_order, Character.id", lazy="selectin"
    )


class Character(Base, ActiveFlagMixin, TimestampMixin):
    __tablename__ = "characters"
    __table_args__ = (
        UniqueConstraint("ip_id", "name", name="uk_characters_ip_name"),
        Index("idx_characters_ip", "ip_id"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    ip_id: Mapped[int] = mapped_column(IdType, ForeignKey("ips.id", ondelete="RESTRICT"), nullable=False)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    ip: Mapped[Ip] = relationship(back_populates="characters")


class Tag(Base, CreatedAtMixin):
    __tablename__ = "tags"

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(20), nullable=False, unique=True)


product_tags = Table(
    "product_tags",
    Base.metadata,
    Column("product_id", IdType, ForeignKey("products.id", ondelete="CASCADE"), primary_key=True),
    Column("tag_id", IdType, ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True),
    Index("idx_product_tags_tag", "tag_id"),
)


class Product(Base, TimestampMixin):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("product_type IN ('doujin','official')", name="product_type_valid"),
        CheckConstraint("sale_mode IN ('in_stock','presale')", name="sale_mode_valid"),
        CheckConstraint("status IN ('draft','on_sale','off_sale')", name="status_valid"),
        CheckConstraint("price_min >= 0 AND price_max >= 0", name="price_range_valid"),
        CheckConstraint("sales_count >= 0", name="sales_count_non_negative"),
        Index("idx_products_status_category", "status", "category_id"),
        Index("idx_products_status_ip", "status", "ip_id"),
        Index("idx_products_status_sale", "status", "sale_mode"),
        Index("idx_products_presale", "status", "sale_mode", "presale_end_at"),
        Index(
            "idx_products_featured",
            "is_featured",
            postgresql_where=text("status = 'on_sale'"),
            sqlite_where=text("status = 'on_sale'"),
        ),
        Index("idx_products_published", "published_at"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(60), nullable=False)
    subtitle: Mapped[str | None] = mapped_column(String(100))
    product_type: Mapped[str] = mapped_column(String(10), nullable=False)
    sale_mode: Mapped[str] = mapped_column(String(10), nullable=False)
    status: Mapped[str] = mapped_column(
        String(10), nullable=False, default=ProductStatus.DRAFT.value, server_default="draft"
    )
    category_id: Mapped[int] = mapped_column(IdType, ForeignKey("categories.id", ondelete="RESTRICT"), nullable=False)
    ip_id: Mapped[int | None] = mapped_column(IdType, ForeignKey("ips.id", ondelete="SET NULL"))
    character_id: Mapped[int | None] = mapped_column(
        IdType, ForeignKey("characters.id", ondelete="SET NULL")
    )
    studio_name: Mapped[str | None] = mapped_column(String(50))
    cover_url: Mapped[str] = mapped_column(String(500), nullable=False, default="", server_default="")
    description: Mapped[str | None] = mapped_column(Text)
    purchase_notice: Mapped[str | None] = mapped_column(Text)
    price_min: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    price_max: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    presale_end_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    estimated_ship_at: Mapped[date | None] = mapped_column(Date)
    max_per_user: Mapped[int | None] = mapped_column(Integer)
    sales_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    view_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    sort_weight: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    is_featured: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())
    published_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    category: Mapped[Category] = relationship(lazy="joined")
    ip: Mapped[Ip | None] = relationship(lazy="joined")
    character: Mapped[Character | None] = relationship(lazy="joined")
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
    skus: Mapped[list["Sku"]] = relationship(
        back_populates="product",
        order_by="Sku.sort_order, Sku.id",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    tags: Mapped[list[Tag]] = relationship(secondary=product_tags, order_by="Tag.id", lazy="selectin")

    # ---- 由 SKU / 图集派生的只读属性，供接口序列化直接读取 ----
    @property
    def active_skus(self) -> list["Sku"]:
        return [sku for sku in self.skus if sku.is_active]

    @property
    def sold_out(self) -> bool:
        return not any(sku.available for sku in self.skus if sku.is_active)

    @property
    def original_price(self) -> int | None:
        prices = [sku.original_price for sku in self.active_skus if sku.original_price is not None]
        return max(prices) if prices else None

    @property
    def image_urls(self) -> list[str]:
        return [image.url for image in self.images]

    @property
    def public_skus(self) -> list["Sku"]:
        return [sku for sku in self.skus if sku.is_active]

    def is_presale_ended(self, now: datetime | None = None) -> bool:
        """预售截单判定（v2.0：读时派生，不落库）；现货恒为 False。"""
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


class ProductImage(Base, CreatedAtMixin):
    __tablename__ = "product_images"
    __table_args__ = (Index("idx_product_images_product", "product_id", "sort_order"),)

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(IdType, ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    product: Mapped[Product] = relationship(back_populates="images")


class ProductSpec(Base):
    __tablename__ = "product_specs"
    __table_args__ = (UniqueConstraint("product_id", "name", name="uk_product_specs_product_name"),)

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(IdType, ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(20), nullable=False)
    values: Mapped[list[str]] = mapped_column(JSONType, nullable=False, default=list)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    product: Mapped[Product] = relationship(back_populates="specs")


class Sku(Base, TimestampMixin):
    __tablename__ = "skus"
    __table_args__ = (
        CheckConstraint("stock >= 0", name="stock_non_negative"),
        Index(
            "uk_skus_product_specs",
            "product_id",
            "specs_text",
            unique=True,
            postgresql_where=text("is_active"),
            sqlite_where=text("is_active"),
        ),
        Index("idx_skus_product", "product_id", "is_active"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    product_id: Mapped[int] = mapped_column(IdType, ForeignKey("products.id", ondelete="CASCADE"), nullable=False)
    sku_code: Mapped[str | None] = mapped_column(String(50))
    spec_values: Mapped[dict[str, Any]] = mapped_column(JSONType, nullable=False, default=dict)
    specs_text: Mapped[str] = mapped_column(String(120), nullable=False, default="", server_default="")
    price: Mapped[int] = mapped_column(Integer, nullable=False)
    original_price: Mapped[int | None] = mapped_column(Integer)
    stock: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    unlimited_stock: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())
    image_url: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=true())
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    product: Mapped[Product] = relationship(back_populates="skus")

    @property
    def available(self) -> bool:
        return bool(self.unlimited_stock or self.stock > 0)
