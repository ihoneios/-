"""结构比对工具：把任意 SQLite 连接的结构抽取成可比较的签名（供结构一致性与基线迁移用例复用）。

比对口径（与数据库设计文档 v1.1 一致）：
- 表：17 张业务表（忽略 sqlite_* 与 alembic_version）；
- 列：名称、顺序、NOT NULL、主键、hidden（生成列 hidden=3）、归一化存储类型、是否有默认值；
  归一化类型只区分整数 / 文本 / 布尔（SQLite 中 VARCHAR(n)、TEXT、JSON、DATE 都按文本存储）；
- 显式索引（origin='c'）：名称、唯一性、部分索引谓词、列（含排序方向）；
- 外键（PRAGMA foreign_key_list 按 id 分组）：引用表、列集合、删除 / 更新动作；
- 唯一约束（origin='u'）：数量与列；
- CHECK：每张表 DDL 中 `CHECK (` 子句数量、以及命名 CHECK 集合。
"""
from __future__ import annotations

import re
import sqlite3

BUSINESS_TABLES_SQL = (
    "SELECT name FROM sqlite_master "
    "WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> 'alembic_version' "
    "ORDER BY name"
)


def _norm_type(decl_type: str) -> str:
    t = (decl_type or "").upper()
    if "INT" in t:
        return "INTEGER"
    if t in ("BOOLEAN", "BOOL"):
        # DDL 用 INTEGER + CHECK (col IN (0,1))，ORM 用 BOOLEAN（同样落 0/1），按整数存储口径比较
        return "INTEGER"
    if any(k in t for k in ("CHAR", "CLOB", "TEXT", "JSON", "DATE")):
        return "TEXT"
    if "BLOB" in t:
        return "BLOB"
    return t or "TEXT"


def table_names(conn: sqlite3.Connection) -> list[str]:
    return [row[0] for row in conn.execute(BUSINESS_TABLES_SQL)]


def _table_ddl(conn: sqlite3.Connection, table: str) -> str:
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)
    ).fetchone()
    return row[0] or ""


def _columns(conn: sqlite3.Connection, table: str) -> list[tuple]:
    # table_info 不返回生成列，必须用 table_xinfo（table_xinfo 列：cid, name, type, notnull, dflt_value, pk, hidden）
    # hidden=3 表示 STORED 生成列；SQLite 的 INTEGER PRIMARY KEY 是 rowid 别名，notnull 报 0 但语义非空，
    # 与 ORM 的 `INTEGER NOT NULL PRIMARY KEY` 归一为同一口径（主键列一律视为 NOT NULL）。
    return [
        (r[1], _norm_type(r[2]), bool(r[3]) or bool(r[5]), bool(r[5]), r[4] is not None, r[6])
        for r in conn.execute(f'PRAGMA table_xinfo("{table}")')
    ]


def _indexes(conn: sqlite3.Connection, table: str) -> dict[str, tuple]:
    out: dict[str, tuple] = {}
    for r in conn.execute(f'PRAGMA index_list("{table}")'):
        name, unique, origin, partial = r[1], bool(r[2]), r[3], bool(r[4])
        if origin != "c":
            continue
        cols = tuple(
            (row[2], row[3])
            for row in conn.execute(f'PRAGMA index_xinfo("{name}")')
            if row[2] is not None
        )
        out[name] = (unique, partial, cols)
    return out


def _foreign_keys(conn: sqlite3.Connection, table: str) -> list[tuple]:
    groups: dict[int, dict] = {}
    for r in conn.execute(f'PRAGMA foreign_key_list("{table}")'):
        g = groups.setdefault(r[0], {"table": r[2], "on_update": r[5], "on_delete": r[6], "cols": []})
        g["cols"].append((r[3], r[4]))
    return sorted(
        (g["table"], g["on_delete"], g["on_update"], tuple(sorted(g["cols"]))) for g in groups.values()
    )


def _unique_constraints(conn: sqlite3.Connection, table: str) -> tuple[tuple, ...]:
    out = []
    for r in conn.execute(f'PRAGMA index_list("{table}")'):
        if r[3] != "u":
            continue
        cols = tuple(row[2] for row in conn.execute(f'PRAGMA index_xinfo("{r[1]}")') if row[2] is not None)
        out.append(cols)
    return tuple(sorted(out))


def _check_count(ddl: str) -> int:
    return len(re.findall(r"\bCHECK\s*\(", ddl))


def _named_checks(ddl: str) -> tuple[str, ...]:
    return tuple(sorted(re.findall(r"CONSTRAINT\s+(ck_\w+)\s+CHECK", ddl)))


def signature(conn: sqlite3.Connection) -> dict:
    """把整个库结构抽成签名（可直接 == 比较）。"""
    sig: dict = {}
    for table in table_names(conn):
        ddl = _table_ddl(conn, table)
        sig[table] = {
            "columns": _columns(conn, table),
            "indexes": _indexes(conn, table),
            "fks": _foreign_keys(conn, table),
            "uniques": _unique_constraints(conn, table),
            "check_count": _check_count(ddl),
            "named_checks": _named_checks(ddl),
            "has_generated": any(c[5] == 3 for c in _columns(conn, table)),
        }
    return sig


def diff_signatures(expected: dict, actual: dict) -> list[str]:
    """返回人类可读的差异列表（空列表表示完全一致）。"""
    diffs: list[str] = []
    exp_tables, act_tables = set(expected), set(actual)
    if exp_tables != act_tables:
        diffs.append(f"表集合不同：缺 {sorted(exp_tables - act_tables)} 多 {sorted(act_tables - exp_tables)}")
    for table in sorted(exp_tables & act_tables):
        e, a = expected[table], actual[table]
        if e["columns"] != a["columns"]:
            diffs.append(f"{table}.列不同：\n  expected={e['columns']}\n  actual  ={a['columns']}")
        if e["indexes"] != a["indexes"]:
            diffs.append(f"{table}.显式索引不同：\n  expected={e['indexes']}\n  actual  ={a['indexes']}")
        if e["fks"] != a["fks"]:
            diffs.append(f"{table}.外键不同：\n  expected={e['fks']}\n  actual  ={a['fks']}")
        if e["uniques"] != a["uniques"]:
            diffs.append(f"{table}.唯一约束不同：\n  expected={e['uniques']}\n  actual  ={a['uniques']}")
        if e["check_count"] != a["check_count"]:
            diffs.append(f"{table}.CHECK 数不同：expected={e['check_count']} actual={a['check_count']}")
        if e["named_checks"] != a["named_checks"]:
            diffs.append(f"{table}.命名 CHECK 不同：expected={e['named_checks']} actual={a['named_checks']}")
        if e["has_generated"] != a["has_generated"]:
            diffs.append(f"{table}.生成列：expected={e['has_generated']} actual={a['has_generated']}")
    return diffs


def totals(sig: dict) -> dict[str, int]:
    """签名里的计数汇总（表 / 显式索引 / 外键 / 唯一约束 / CHECK / 命名 CHECK / 生成列）。"""
    return {
        "tables": len(sig),
        "explicit_indexes": sum(len(t["indexes"]) for t in sig.values()),
        "foreign_keys": sum(len(t["fks"]) for t in sig.values()),
        "unique_constraints": sum(len(t["uniques"]) for t in sig.values()),
        "checks": sum(t["check_count"] for t in sig.values()),
        "named_checks": sum(len(t["named_checks"]) for t in sig.values()),
        "generated_columns": sum(1 for t in sig.values() if t["has_generated"]),
    }
