from __future__ import annotations

from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, String, false, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.timeutil import utcnow
from app.db.base import NOW_SQL, Base
from app.db.types import BoolType, IdType, UTCDateTime
from app.models.enums import UserRole, UserStatus


class User(Base):
    """账号表（v3.0：买家与管理员合并，按 role 区分）。

    - role = 'user'：买家，email 必填、username 为 NULL；
    - role = 'operator' / 'super_admin'：管理员，username 必填、email 可空；
    - 组合合法性由 ck_users_identity 保证（数据库文档 §4.1），其余列级 CHECK 与
      docs/sql/schema_sqlite.sql 逐条对应。
    """

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "(role = 'user' AND email IS NOT NULL AND username IS NULL) "
            "OR (role IN ('operator', 'super_admin') AND username IS NOT NULL)",
            name="ck_users_identity",
        ),
        Index(
            "uk_users_email",
            "email",
            unique=True,
            sqlite_where=text("email IS NOT NULL"),
            postgresql_where=text("email IS NOT NULL"),
        ),
        Index(
            "uk_users_username",
            "username",
            unique=True,
            sqlite_where=text("username IS NOT NULL"),
            postgresql_where=text("username IS NOT NULL"),
        ),
        Index("idx_users_role_status", "role", "status", "id"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    role: Mapped[str] = mapped_column(
        String(12),
        CheckConstraint("role IN ('user', 'operator', 'super_admin')"),
        nullable=False,
        default=UserRole.USER.value,
        server_default="user",
    )
    email: Mapped[str | None] = mapped_column(
        String(255),
        CheckConstraint("email IS NULL OR length(email) BETWEEN 3 AND 255"),
    )
    username: Mapped[str | None] = mapped_column(
        String(20),
        CheckConstraint("username IS NULL OR length(username) BETWEEN 3 AND 20"),
    )
    password_hash: Mapped[str] = mapped_column(
        String(255),
        CheckConstraint("length(password_hash) BETWEEN 20 AND 255"),
        nullable=False,
    )
    nickname: Mapped[str] = mapped_column(
        String(30),
        CheckConstraint("length(nickname) BETWEEN 1 AND 30"),
        nullable=False,
    )
    phone: Mapped[str | None] = mapped_column(
        String(20),
        CheckConstraint("phone IS NULL OR length(phone) <= 20"),
    )
    status: Mapped[str] = mapped_column(
        String(10),
        CheckConstraint("status IN ('active', 'disabled')"),
        nullable=False,
        default=UserStatus.ACTIVE.value,
        server_default="active",
    )
    token_version: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("token_version >= 0"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    last_login_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )

    addresses: Mapped[list["Address"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", lazy="selectin"
    )

    @property
    def is_active(self) -> bool:
        return self.status == UserStatus.ACTIVE.value

    @property
    def is_admin(self) -> bool:
        """是否后台账号（运营 / 超管）；买家为 False。"""
        return self.role in (UserRole.OPERATOR.value, UserRole.SUPER_ADMIN.value)

    @property
    def display_name(self) -> str:
        """v3.0 管理员显示名兼容属性：nickname 在管理员即显示名（数据库设计文档 §4.1）。"""
        return self.nickname


class Address(Base):
    """收货地址（每用户 ≤20 条由服务层校验；默认地址唯一由部分唯一索引 uk_addresses_default 保证）。"""

    __tablename__ = "addresses"
    __table_args__ = (
        Index(
            "uk_addresses_default",
            "user_id",
            unique=True,
            sqlite_where=text("is_default = 1"),
            postgresql_where=text("is_default"),
        ),
        Index("idx_addresses_user", "user_id", "id"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(IdType, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    receiver_name: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(receiver_name) BETWEEN 1 AND 30"), nullable=False
    )
    phone: Mapped[str] = mapped_column(
        String(20), CheckConstraint("length(phone) BETWEEN 7 AND 20"), nullable=False
    )
    province: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(province) BETWEEN 1 AND 30"), nullable=False
    )
    city: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(city) BETWEEN 1 AND 30"), nullable=False
    )
    district: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(district) BETWEEN 1 AND 30"), nullable=False
    )
    detail: Mapped[str] = mapped_column(
        String(120), CheckConstraint("length(detail) BETWEEN 1 AND 120"), nullable=False
    )
    postal_code: Mapped[str | None] = mapped_column(
        String(10), CheckConstraint("postal_code IS NULL OR length(postal_code) <= 10")
    )
    is_default: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=False, server_default=false()
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )

    user: Mapped[User] = relationship(back_populates="addresses")


class Favorite(Base):
    """商品收藏（v3.0 由 product_favorites 改名而来；复合主键，重复收藏幂等）。"""

    __tablename__ = "favorites"
    __table_args__ = (
        Index("idx_favorites_user_created", "user_id", text("created_at DESC"), "product_id"),
        Index("idx_favorites_product", "product_id"),
    )

    user_id: Mapped[int] = mapped_column(
        IdType, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    product_id: Mapped[int] = mapped_column(
        IdType, ForeignKey("products.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
