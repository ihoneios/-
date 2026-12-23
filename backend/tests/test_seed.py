"""种子脚本 scripts/seed.py 的幂等性、数据完整性与默认值一致性。"""
from __future__ import annotations

import json
import sqlite3

from sqlalchemy import text

from app.core.defaults import DEFAULT_SETTINGS
from app.core.security import verify_password
from app.models.catalog import Category
from app.models.user import User
from scripts.seed import seed_all, table_totals
from tests.conftest import SCHEMA_PATH, TEST_DB_PATH

EXPECTED_TOTALS = {
    "users": 3,
    "categories": 12,
    "products": 12,
    "product_images": 24,
    "product_specs": 8,
    "product_skus": 22,
    "banners": 3,
    "announcements": 1,
    "site_settings": 10,
}

AGGREGATE_SQL = text(
    """
    SELECT p.id, p.price_min, p.price_max, p.stock_total, p.has_unlimited_stock,
           (SELECT min(price) FROM product_skus s WHERE s.product_id = p.id AND s.is_active = 1),
           (SELECT max(price) FROM product_skus s WHERE s.product_id = p.id AND s.is_active = 1),
           (SELECT coalesce(sum(stock), 0) FROM product_skus s
             WHERE s.product_id = p.id AND s.is_active = 1 AND s.unlimited_stock = 0),
           (SELECT coalesce(max(unlimited_stock), 0) FROM product_skus s
             WHERE s.product_id = p.id AND s.is_active = 1)
    FROM products p ORDER BY p.id
    """
)


def test_seed_is_idempotent(db, work_tmp):
    upload_root = work_tmp / "uploads"
    first = seed_all(db, upload_root)
    assert first == {
        "settings": 10,
        "users": 3,
        "categories": 12,
        "products": 12,
        "banners": 3,
        "announcements": 1,
    }
    assert table_totals(db) == EXPECTED_TOTALS
    # 占位图：12 商品 × 2 张
    assert len(list((upload_root / "seed").glob("p*_*.png"))) == 24

    second = seed_all(db, upload_root)
    assert second == {key: 0 for key in first}
    assert table_totals(db) == EXPECTED_TOTALS


def test_seeded_categories_are_two_levels_and_products_on_leaves(db, work_tmp):
    seed_all(db, work_tmp / "uploads")
    roots = db.query(Category).filter(Category.parent_id.is_(None)).all()
    children = db.query(Category).filter(Category.parent_id.is_not(None)).all()
    assert len(roots) == 5 and all(c.level == 1 for c in roots)
    assert len(children) == 7 and all(c.level == 2 for c in children)

    # 商品只挂叶子分类：有子级的分类下没有商品
    non_leaf_products = db.execute(
        text(
            "SELECT count(*) FROM products p "
            "WHERE EXISTS (SELECT 1 FROM categories c WHERE c.parent_id = p.category_id)"
        )
    ).scalar_one()
    assert non_leaf_products == 0


def test_seeded_accounts_and_passwords(db, work_tmp):
    seed_all(db, work_tmp / "uploads")
    admin = db.query(User).filter(User.username == "admin").one()
    operator = db.query(User).filter(User.username == "operator").one()
    buyer = db.query(User).filter(User.email == "demo@example.com").one()
    assert (admin.role, admin.nickname, admin.email) == ("super_admin", "店主", None)
    assert (operator.role, operator.nickname, operator.email) == ("operator", "小运营", None)
    assert (buyer.role, buyer.nickname, buyer.username) == ("user", "小星", None)
    assert verify_password("Admin@123456", admin.password_hash)
    assert verify_password("Operator@123456", operator.password_hash)
    assert verify_password("Demo@123456", buyer.password_hash)


def test_seeded_banners_and_settings(db, work_tmp):
    seed_all(db, work_tmp / "uploads")
    banners = db.execute(
        text("SELECT theme, link_type, link_url FROM banners ORDER BY sort_order")
    ).fetchall()
    assert [tuple(r) for r in banners] == [
        ("A", "product", "/products/1"),
        ("B", "category", "/products?category=2"),
        ("C", "presale", "/presale"),
    ]
    stored = dict(db.execute(text('SELECT "key", value_json FROM site_settings')).fetchall())
    assert {k: json.loads(v) for k, v in stored.items()} == DEFAULT_SETTINGS

    assert db.execute(text("PRAGMA foreign_key_check")).fetchall() == []
    assert db.execute(text("PRAGMA integrity_check")).scalar_one() == "ok"


def test_product_aggregate_fields_have_no_drift(db, work_tmp):
    """products 的 price_min / price_max / stock_total / has_unlimited_stock 与 SKU 汇总一致（§4.6）。"""
    seed_all(db, work_tmp / "uploads")
    rows = db.execute(AGGREGATE_SQL).fetchall()
    assert len(rows) == 12
    drift = [tuple(r) for r in rows if tuple(r[1:5]) != tuple(r[5:9])]
    assert drift == []


def test_seed_fills_missing_after_seed_minimal(db, work_tmp):
    """先执行 docs/sql/seed_minimal.sql 再跑种子：基础数据不重复，只补齐账号与商品。"""
    conn = sqlite3.connect(TEST_DB_PATH)
    try:
        conn.executescript(
            (SCHEMA_PATH.parent / "seed_minimal.sql").read_text(encoding="utf-8")
        )
    finally:
        conn.close()

    created = seed_all(db, work_tmp / "uploads")
    assert created == {
        "settings": 0,
        "users": 3,
        "categories": 0,
        "products": 12,
        "banners": 0,
        "announcements": 0,
    }
    assert table_totals(db) == EXPECTED_TOTALS


def test_defaults_match_seed_minimal_sql():
    """app.core.defaults.DEFAULT_SETTINGS 与 docs/sql/seed_minimal.sql 的 10 个键逐字一致。"""
    conn = sqlite3.connect(":memory:")
    try:
        conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
        conn.executescript((SCHEMA_PATH.parent / "seed_minimal.sql").read_text(encoding="utf-8"))
        stored = {
            key: json.loads(value)
            for key, value in conn.execute('SELECT "key", value_json FROM site_settings')
        }
    finally:
        conn.close()
    assert stored == DEFAULT_SETTINGS
