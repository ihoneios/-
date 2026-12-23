from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.timeutil import utcnow
from app.db.base import NOW_SQL, Base
from app.db.types import IdType, JSONType, UTCDateTime

__all__ = ["AdminAuditLog"]


class AdminAuditLog(Base):
    """后台操作日志（v3.0：admin_id 指向 users.id，管理员删除后置空、admin_username 快照保留）。"""

    __tablename__ = "admin_audit_logs"
    __table_args__ = (
        Index("idx_audit_created", text("created_at DESC"), text("id DESC")),
        Index("idx_audit_admin", "admin_id", text("created_at DESC")),
        Index("idx_audit_action", "action", text("created_at DESC")),
        Index("idx_audit_target", "target_type", "target_id", text("created_at DESC")),
    )

    id: Mapped[int] = mapped_column(IdType, primary_key=True, autoincrement=True)
    admin_id: Mapped[int | None] = mapped_column(IdType, ForeignKey("users.id", ondelete="SET NULL"))
    admin_username: Mapped[str] = mapped_column(
        String(20), CheckConstraint("length(admin_username) BETWEEN 3 AND 20"), nullable=False
    )
    action: Mapped[str] = mapped_column(
        String(50), CheckConstraint("length(action) BETWEEN 1 AND 50"), nullable=False
    )
    target_type: Mapped[str] = mapped_column(
        String(30), CheckConstraint("length(target_type) BETWEEN 1 AND 30"), nullable=False
    )
    target_id: Mapped[str] = mapped_column(
        String(64), CheckConstraint("length(target_id) BETWEEN 1 AND 64"), nullable=False
    )
    detail_json: Mapped[dict[str, Any]] = mapped_column(
        JSONType,
        CheckConstraint("json_valid(detail_json) AND json_type(detail_json) = 'object'"),
        nullable=False,
        default=dict,
        server_default=text("'{}'"),
    )
    ip: Mapped[str | None] = mapped_column(
        String(45), CheckConstraint("ip IS NULL OR length(ip) <= 45")
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, server_default=NOW_SQL
    )
