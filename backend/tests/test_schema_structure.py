"""结构一致性：ORM 模型（Base.metadata）与 docs/sql/schema_sqlite.sql 必须逐项等价。

基准（数据库设计文档 v1.1）：17 表 / 19 外键（3 复合）/ 51 显式索引（唯一 8）/ 6 UNIQUE 约束
/ 143 个 CHECK（命名 24）/ 8 个自动索引 / 1 个生成列（categories.level）/ 0 视图 / 0 触发器。
"""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone

import pytest
from sqlalchemy import create_engine, event, text
from sqlalchemy.exc import IntegrityError, OperationalError

import app.models  # noqa: F401  注册全部模型
from app.db.base import Base
from app.models.catalog import Category, Product, ProductSku
from app.models.trade import Order, OrderItem
from app.models.user import User
from tests.conftest import SCHEMA_PATH
from tests.schema_utils import diff_signatures, signature, table_names, totals

EXPECTED_TOTALS = {
    "tables": 17,
    "explicit_indexes": 51,
    "foreign_keys": 19,
    "unique_constraints": 6,
    "checks": 143,
    "named_checks": 24,
    "generated_columns": 1,
}


def _ddl_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    return conn


def _orm_connection(db_path) -> sqlite3.Connection:
    engine = create_engine(f"sqlite:///{db_path.as_posix()}")

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn, _record):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(engine)
    engine.dispose()
    return sqlite3.connect(db_path)


def test_ddl_totals_match_design_doc():
    conn = _ddl_connection()
    try:
        sig = signature(conn)
        assert totals(sig) == EXPECTED_TOTALS
        # 自动索引 8 个：6 个 UNIQUE 约束（含 2 个复合外键超键）+ favorites 复合主键 + site_settings 文本主键
        auto = sum(
            1
            for t in table_names(conn)
            for r in conn.execute(f'PRAGMA index_list("{t}")')
            if r[3] in ("u", "pk")
        )
        assert auto == 8
        assert conn.execute("SELECT count(*) FROM sqlite_master WHERE type IN ('view','trigger')").fetchone()[0] == 0
    finally:
        conn.close()


def test_orm_metadata_equals_ddl(work_tmp):
    ddl = _ddl_connection()
    orm = _orm_connection(work_tmp / "orm.db")
    try:
        diffs = diff_signatures(signature(ddl), signature(orm))
        assert diffs == [], "\n".join(diffs)
        assert totals(signature(orm)) == EXPECTED_TOTALS
    finally:
        ddl.close()
        orm.close()


def test_generated_column_derives_level_and_rejects_writes(db):
    root = Category(parent_id=None, name="同人本", sort_order=1)
    db.add(root)
    db.flush()
    child = Category(parent_id=root.id, name="画集", sort_order=1)
    db.add(child)
    db.commit()
    db.refresh(root)
    db.refresh(child)
    assert (root.level, child.level) == (1, 2)

    with pytest.raises(OperationalError):
        db.execute(text("UPDATE categories SET level = 2 WHERE id = :id"), {"id": root.id})
        db.commit()
    db.rollback()

    with pytest.raises(OperationalError):
        db.execute(
            text("INSERT INTO categories (parent_id, name, level) VALUES (NULL, '非法', 2)")
        )
        db.commit()
    db.rollback()


def test_composite_fk_rejects_sku_product_mismatch(db):
    buyer = User(role="user", email="buyer@example.com", password_hash="x" * 60, nickname="买家")
    db.add(buyer)
    db.flush()
    category = Category(parent_id=None, name="同人本", sort_order=1)
    db.add(category)
    db.flush()
    product_a = Product(
        category_id=category.id, title="商品 A", product_type="doujin", sale_mode="in_stock",
        status="draft", cover_url="",
    )
    product_b = Product(
        category_id=category.id, title="商品 B", product_type="doujin", sale_mode="in_stock",
        status="draft", cover_url="",
    )
    db.add_all([product_a, product_b])
    db.flush()
    sku = ProductSku(product_id=product_a.id, spec_values_json={}, specs_text="", price=1000, stock=5)
    db.add(sku)
    db.flush()
    order = Order(
        order_no="ORDER2026122300000001",
        user_id=buyer.id,
        status="pending_payment",
        goods_amount=1000,
        shipping_fee=0,
        payable_amount=1000,
        paid_amount=0,
        receiver_name="买家",
        receiver_phone="13800000000",
        receiver_province="浙江省",
        receiver_city="杭州市",
        receiver_district="西湖区",
        receiver_detail="某路 1 号",
        expire_at=datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc),
    )
    db.add(order)
    db.flush()

    # SKU 属于商品 A，明细却把 product_id 写成商品 B → 复合外键 (sku_id, product_id) 拒绝
    try:
        with db.begin_nested():
            db.add(
                OrderItem(
                    order_id=order.id, product_id=product_b.id, sku_id=sku.id, title="商品 A",
                    product_type="doujin", sale_mode="in_stock", specs_text="", spec_values_json={},
                    unit_price=1000, quantity=1, subtotal=1000,
                )
            )
            db.flush()
        raise AssertionError("复合外键未拒绝 SKU 与商品不匹配的明细")
    except IntegrityError:
        pass

    # 写成 SKU 的真实归属（商品 A）则通过
    db.add(
        OrderItem(
            order_id=order.id, product_id=product_a.id, sku_id=sku.id, title="商品 A",
            product_type="doujin", sale_mode="in_stock", specs_text="", spec_values_json={},
            unit_price=1000, quantity=1, subtotal=1000,
        )
    )
    db.commit()
    assert db.query(OrderItem).count() == 1
