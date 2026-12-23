from __future__ import annotations

import os
import sqlite3
import subprocess
import sys
from pathlib import Path

from sqlalchemy import func, select

from app.db.session import SessionLocal
from app.models.admin import AdminUser
from app.models.catalog import Character, Category, Ip, Product, Sku, Tag
from app.models.content import Announcement, Banner, SiteSetting
from app.models.trade import Order
from app.models.user import ProductFavorite, User
from scripts.seed import seed_all

BACKEND_DIR = Path(__file__).resolve().parents[1]

EXPECTED_TABLES = {
    "addresses",
    "admin_audit_logs",
    "admin_users",
    "announcements",
    "banners",
    "cart_items",
    "categories",
    "characters",
    "inventory_logs",
    "ips",
    "order_items",
    "orders",
    "payments",
    "product_favorites",
    "product_images",
    "product_specs",
    "product_tags",
    "products",
    "site_settings",
    "skus",
    "tags",
    "users",
}

CATEGORY_NAMES = ["同人本", "徽章挂件", "色纸立牌", "毛绒玩偶", "其他周边"]


def test_alembic_upgrade_head_on_fresh_sqlite(tmp_path):
    db_file = tmp_path / "fresh.db"
    env = os.environ.copy()
    env["DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
    env["UPLOAD_DIR"] = str(tmp_path / "uploads")

    result = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=str(BACKEND_DIR),
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert result.returncode == 0, result.stderr + result.stdout

    conn = sqlite3.connect(db_file)
    try:
        tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        indexes = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='index'")}
    finally:
        conn.close()

    assert EXPECTED_TABLES.issubset(tables)
    assert "alembic_version" in tables
    # 关键索引都已建立
    for index_name in (
        "uk_skus_product_specs",
        "uk_payments_order_active",
        "idx_orders_refund_requested",
        "idx_products_featured",
        "uk_orders_user_client",
        # v2.0 新增
        "idx_products_presale",
        "uk_categories_name",
        "idx_product_favorites_user",
        "idx_product_favorites_product",
    ):
        assert index_name in indexes, index_name

    # 迁移与模型无漂移
    check = subprocess.run(
        [sys.executable, "-m", "alembic", "check"],
        cwd=str(BACKEND_DIR),
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert check.returncode == 0, check.stderr + check.stdout


def test_seed_all_is_idempotent_and_serves_catalog(client, tmp_path):
    upload_root = tmp_path / "uploads"
    with SessionLocal() as session:
        counts = seed_all(session, upload_root)
    assert counts["admins"] == 2
    assert counts["users"] == 1
    assert counts["categories"] == 5
    assert counts["tags"] == 5
    assert counts["ips"] == 2
    assert counts["characters"] == 4
    assert counts["products"] == 12
    assert counts["banners"] == 3
    assert counts["announcements"] == 3

    # 占位图已生成（每商品 2 张 + 每轮播 1 张）
    assert len(list((upload_root / "seed").glob("*.png"))) == 27

    with SessionLocal() as session:
        assert session.scalar(select(func.count(Product.id))) == 12
        assert session.scalar(select(func.count(Category.id))) == 5
        categories = session.scalars(select(Category).order_by(Category.sort_order, Category.id)).all()
        assert [c.name for c in categories] == CATEGORY_NAMES
        assert all(c.parent_id is None for c in categories)
        assert session.scalar(select(func.count(Ip.id))) == 2
        assert session.scalar(select(func.count(Character.id))) == 4
        assert session.scalar(select(func.count(Tag.id))) == 5
        assert session.scalar(select(func.count(Banner.id))) == 3
        assert session.scalar(select(func.count(Announcement.id))) == 3
        assert session.scalar(select(func.count(AdminUser.id))) == 2
        assert session.scalar(select(func.count(User.id))) == 1
        assert session.scalar(select(func.count(ProductFavorite.user_id))) == 0
        assert session.scalar(select(func.count(SiteSetting.key))) == 10
        assert session.scalar(select(func.count(Sku.id))) > 12
        assert session.scalar(select(func.count(Order.id))) == 0

        # 每个分类至少 2 个商品
        per_category = dict(
            session.execute(select(Product.category_id, func.count(Product.id)).group_by(Product.category_id)).all()
        )
        assert len(per_category) == 5 and min(per_category.values()) >= 2

        # 预售商品必须有截单时间与预计发货日期，且发货日期不早于截单日次日；现货两项均为空
        products = session.scalars(select(Product)).all()
        presale = [p for p in products if p.sale_mode == "presale"]
        in_stock = [p for p in products if p.sale_mode == "in_stock"]
        assert len(presale) == 5 and len(in_stock) == 7
        for p in presale:
            assert p.presale_end_at is not None, p.title
            assert p.estimated_ship_at is not None, p.title
            assert p.estimated_ship_at >= p.presale_end_at.date(), p.title
        for p in in_stock:
            assert p.presale_end_at is None and p.estimated_ship_at is None, p.title

        # 数据合规：虚构示例、占位图，不含官方授权 / 正版表述
        settings_rows = {row.key: row.value for row in session.scalars(select(SiteSetting)).all()}
        assert settings_rows["shop.presale_notice"]
        assert "虚构" in settings_rows["shop.disclaimer"]
        blob_parts = [
            p.title for p in products
        ] + [
            p.subtitle or "" for p in products
        ] + [
            p.description or "" for p in products
        ] + [
            p.purchase_notice or "" for p in products
        ] + [
            p.studio_name or "" for p in products
        ] + [str(v) for v in settings_rows.values()]
        blob = "\n".join(blob_parts)
        assert "官方" not in blob and "正版" not in blob
        assert all(p.cover_url.startswith("/uploads/seed/") for p in products)

        # 再次执行直接跳过
        assert seed_all(session, upload_root) == {"skipped": 1}
        assert session.scalar(select(func.count(Product.id))) == 12

    # 种子数据经前台接口可直接使用
    home = client.get("/api/v1/home").json()
    assert [c["name"] for c in home["categories"]] == CATEGORY_NAMES
    assert all(c["parent_id"] is None and c["children"] == [] for c in home["categories"])
    assert len(home["banners"]) == 3
    banner_links = {b["link_url"] for b in home["banners"]}
    assert "/presale" in banner_links
    assert any(link.startswith("/products?category_id=") for link in banner_links)
    assert len(home["featured_products"]) == 3
    assert len(home["presale_products"]) == 5
    assert home["settings"]["presale_notice"]

    listing = client.get("/api/v1/products", params={"page_size": 50}).json()
    assert listing["total"] == 12
    sold_out = [p for p in listing["items"] if p["sold_out"]]
    assert len(sold_out) == 1 and "余量" in sold_out[0]["title"]

    # 低库存样例存在（默认阈值 5 件）
    low_stock = [p for p in listing["items"] if p["sale_mode"] == "in_stock" and p["price_min"] < 3000]
    assert low_stock

    # 多规格商品的详情结构（2 维度 × 2 值 = 4 SKU）
    multi = client.get("/api/v1/products", params={"keyword": "亚克力立牌"}).json()["items"][0]
    detail = client.get(f"/api/v1/products/{multi['id']}").json()
    assert len(detail["specs"]) == 2 and len(detail["skus"]) == 4
    assert detail["images"] and detail["images"][0].startswith("/uploads/seed/")

    # 种子账号可直接登录后台
    for username, password in (("admin", "Admin@123456"), ("operator", "Operator@123456")):
        resp = client.post("/api/v1/admin/auth/login", json={"username": username, "password": password})
        assert resp.status_code == 200, resp.text
