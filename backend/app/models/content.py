from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, String, Text, false, text, true
from sqlalchemy.orm import Mapped, mapped_column

from app.core.timeutil import utcnow
from app.db.base import NOW_SQL, Base
from app.db.types import BoolType, IdType, JSONType, UTCDateTime

__all__ = ["Banner", "Announcement", "SiteSetting"]


class Banner(Base):
    """首页轮播（v3.0：去掉 image_url，改为占位图主题 theme A/B/C + eyebrow / sub_copy 文案）。

    生效 ≤5、总数 ≤10 由服务层校验；ck_banners_link 约束站内路径以 / 开头、外链必须 https://。
    列级 CHECK 与 docs/sql/schema_sqlite.sql 逐条对应。
    """

    __tablename__ = "banners"
    __table_args__ = (
        CheckConstraint("start_at IS NULL OR end_at IS NULL OR end_at > start_at", name="ck_banners_window"),
        CheckConstraint(
            "(link_type = 'external' AND link_url LIKE 'https://%') "
            "OR (link_type <> 'external' AND link_url LIKE '/%')",
            name="ck_banners_link",
        ),
        Index("idx_banners_active_sort", "is_active", "sort_order", "id"),
        Index("idx_banners_window", "is_active", "start_at", "end_at"),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(
        String(60), CheckConstraint("length(title) BETWEEN 1 AND 60"), nullable=False
    )
    eyebrow: Mapped[str | None] = mapped_column(
        String(40), CheckConstraint("eyebrow IS NULL OR length(eyebrow) <= 40")
    )
    sub_copy: Mapped[str | None] = mapped_column(
        String(80), CheckConstraint("sub_copy IS NULL OR length(sub_copy) <= 80")
    )
    theme: Mapped[str] = mapped_column(
        String(2),
        CheckConstraint("theme IN ('A', 'B', 'C')"),
        nullable=False,
        default="A",
        server_default="A",
    )
    link_type: Mapped[str] = mapped_column(
        String(10),
        CheckConstraint("link_type IN ('product', 'category', 'presale', 'page', 'external')"),
        nullable=False,
        default="page",
        server_default="page",
    )
    link_url: Mapped[str] = mapped_column(
        String(200), CheckConstraint("length(link_url) BETWEEN 1 AND 200"), nullable=False
    )
    sort_order: Mapped[int] = mapped_column(
        Integer,
        CheckConstraint("sort_order BETWEEN 0 AND 9999"),
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    start_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    end_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    is_active: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=True, server_default=true()
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )


class Announcement(Base):
    """商城公告（表与后台扩展页保留；前台 S01–S14 不展示入口，见实施方案 §5 #4）。"""

    __tablename__ = "announcements"
    __table_args__ = (
        Index(
            "idx_announcements_feed",
            "is_active",
            text("is_pinned DESC"),
            text("published_at DESC"),
            text("id DESC"),
        ),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(
        String(60), CheckConstraint("length(title) BETWEEN 1 AND 60"), nullable=False
    )
    content: Mapped[str] = mapped_column(
        Text, CheckConstraint("length(content) BETWEEN 1 AND 5000"), nullable=False
    )
    is_pinned: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=False, server_default=false()
    )
    is_active: Mapped[bool] = mapped_column(
        BoolType, nullable=False, default=True, server_default=true()
    )
    published_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )


class SiteSetting(Base):
    """站点设置（key-value，共 10 个约定键，见数据库文档 §7.5；updated_by 指向 users）。"""

    __tablename__ = "site_settings"

    key: Mapped[str] = mapped_column(
        String(64), CheckConstraint('length("key") BETWEEN 1 AND 64'), primary_key=True
    )
    value_json: Mapped[Any] = mapped_column(
        JSONType, CheckConstraint("json_valid(value_json)"), nullable=False
    )
    updated_by: Mapped[int | None] = mapped_column(IdType, ForeignKey("users.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow, server_default=NOW_SQL
    )
