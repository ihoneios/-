from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import JSON, BigInteger, Boolean, DateTime, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Dialect
from sqlalchemy.types import TypeDecorator

# SQLite 的自增主键必须是 INTEGER，PostgreSQL 用 BIGINT；统一用一个可切换类型
IdType = BigInteger().with_variant(Integer, "sqlite")

# 布尔：SQLite 无原生布尔，带 create_constraint=True 时渲染为 `BOOLEAN ... CHECK (col IN (0, 1))`
# （与 DDL 一致）；PostgreSQL 原生 BOOLEAN，不再生成 CHECK（与 schema_postgres.sql 一致）。
BoolType = Boolean(create_constraint=True)

# JSON：PostgreSQL 用 JSONB，SQLite 用 TEXT 存 JSON（对应 DDL 的 TEXT + json_valid CHECK）
JSONType = JSON().with_variant(JSONB(), "postgresql")

# 时间文本口径（数据库文档 §2.2）：UTC，`YYYY-MM-DD HH:MM:SS.fff`，定宽 23 位
SQLITE_DT_FORMAT = "%Y-%m-%d %H:%M:%S.%f"


def format_sqlite_dt(value: datetime) -> str:
    """把 datetime 转成 23 位 UTC 文本（毫秒精度，向下截断；naive 视为 UTC）。"""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    value = value.astimezone(timezone.utc)
    return value.strftime(SQLITE_DT_FORMAT)[:-3]


def parse_sqlite_dt(text: str) -> datetime:
    """解析库中的时间文本（兼容 19 位 `YYYY-MM-DD HH:MM:SS` 与 23/26 位带小数形式）。"""
    raw = text.strip().replace("Z", "+00:00")
    value = datetime.fromisoformat(raw)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


class UTCDateTime(TypeDecorator):
    """统一时间类型。

    - SQLite：物理列按 TEXT 存放 23 位 UTC 文本 `YYYY-MM-DD HH:MM:SS.fff`（与 DDL 的 TEXT 列、
      `strftime('%Y-%m-%d %H:%M:%f','now')` 默认值一致），绑定与读取都经本类型转换；
    - PostgreSQL：TIMESTAMPTZ（带时区时刻），精度截断到毫秒以与 SQLite 口径一致。
    """

    impl = String(32)
    cache_ok = True

    def load_dialect_impl(self, dialect: Dialect) -> Any:
        if dialect.name == "sqlite":
            return dialect.type_descriptor(String(32))
        return dialect.type_descriptor(DateTime(timezone=True))

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> Any:
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        value = value.astimezone(timezone.utc)
        value = value.replace(microsecond=(value.microsecond // 1000) * 1000)
        if dialect.name == "sqlite":
            return value.strftime(SQLITE_DT_FORMAT)[:-3]
        return value

    def process_result_value(self, value: Any, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        if isinstance(value, str):
            return parse_sqlite_dt(value)
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)
