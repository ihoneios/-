from __future__ import annotations

from sqlalchemy import MetaData, text
from sqlalchemy.orm import DeclarativeBase

# SQLite 时间默认值：23 位毫秒 UTC 文本（对应 DDL 的 DEFAULT (strftime('%Y-%m-%d %H:%M:%f','now'))）。
# 本项目的 ORM 以 SQLite 默认方案（docs/sql/schema_sqlite.sql）为准；PostgreSQL 环境直接用
# docs/sql/schema_postgres.sql 建表（TIMESTAMPTZ DEFAULT now()），不通过模型 create_all。
NOW_SQL = text("(strftime('%Y-%m-%d %H:%M:%f', 'now'))")

# 命名规则：
# - 命名 CHECK（ck_*）、复合外键（fk_*）、UNIQUE（uk_*）在模型里均显式起名，与 DDL 一致；
# - 未命名的列级 CHECK（与 DDL 的列级 CHECK 一样不具名）不参与命名规则——若给 ck 设
#   `%(constraint_name)s` 规则，SQLAlchemy 会因「未显式命名」直接报错，故 NAMING_CONVENTION 不含 ck；
# - UNIQUE 不设规则（列级 unique=True 交给方言取默认名，与 PostgreSQL 的 `表_列_key` 一致）；
# - 单列外键由 fk 规则自动命名（仅元数据用；SQLite 的 DDL 本身不命名单列外键）。
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)
