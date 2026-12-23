# -*- coding: utf-8 -*-
"""次元小铺：数据库 v2.0（现网 SQLite 库）→ v3.0（本目录 schema_sqlite.sql）搬迁脚本。

用途：把现网 v2.0 库的数据搬进按 v3.0 建表脚本新建的库。不改动源库（只读 ATTACH）。
用法：
    python docs/sql/migrate_v2_to_v3.py --src backend/acg_mall.db --dst backend/acg_mall_v3.db
    python docs/sql/migrate_v2_to_v3.py --src ... --dst ... --force   # 允许覆盖已存在的 dst

搬迁内容（旧 → 新）：
    users + admin_users          → users（买家保留原 id；管理员分配新 id 并建映射表）
    categories                   → categories（全部作为一级，parent_id 原样保留，level 由生成列自动派生）
    products                     → products（studio_name → circle_name，description → detail_html，
                                   ip_id / character_id / max_per_user 丢弃；stock_total /
                                   has_unlimited_stock / price_min / price_max 由 SKU 重算）
    product_images               → product_images
    product_specs(values)        → product_specs(values_json)
    skus(spec_values)            → product_skus(spec_values_json)
    addresses / cart_items       → 同表
    product_favorites            → favorites
    orders / order_items / payments / inventory_logs → 同表（operator_admin_id → operator_id）
    banners                      → banners（image_url 丢弃；link_url 归一为 /products?category=，
                                   link_type / theme 派生；eyebrow / sub_copy 留空）
    announcements / site_settings / admin_audit_logs → 同表（key/updated_by/detail_json 对齐）
    丢弃：ips / characters / tags / product_tags / alembic_version（v3.0 无对应表）

时间列统一截断为 23 位（毫秒）：旧库为 26 位微秒，混用会破坏定宽比较。
所有写入在一个事务内完成，任何一行违反新约束都会整体回滚并报告表名与原因。
"""
from __future__ import annotations

import argparse
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEMA = os.path.join(HERE, "schema_sqlite.sql")


def ts(col: str) -> str:
    """把 26 位微秒时间文本截为 23 位毫秒（NULL 保留）。"""
    return "CASE WHEN {c} IS NULL THEN NULL ELSE substr({c}, 1, 23) END".format(c=col)


CREATE_MAP = "CREATE TABLE _admin_map (old_id INTEGER PRIMARY KEY, new_id INTEGER NOT NULL)"

# 每张表一段 INSERT ... SELECT；时间列用 ts() 归一，列名全部显式写出
SQL_USERS_BUYER = """
INSERT INTO users (id, role, email, username, password_hash, nickname, phone, status,
                   token_version, last_login_at, created_at, updated_at)
SELECT id, 'user', email, NULL, password_hash, nickname, phone, status,
       token_version, {ts_login}, {ts_created}, {ts_updated}
FROM old.users
""".format(ts_login=ts("last_login_at"), ts_created=ts("created_at"), ts_updated=ts("updated_at"))

SQL_CATEGORIES = """
INSERT INTO categories (id, parent_id, name, sort_order, is_active, created_at, updated_at)
SELECT id, parent_id, name, sort_order, is_active, {ts_c}, {ts_u}
FROM old.categories
""".format(ts_c=ts("created_at"), ts_u=ts("updated_at"))

SQL_PRODUCTS = """
INSERT INTO products (id, category_id, title, subtitle, circle_name, product_type, sale_mode,
                      status, cover_url, detail_html, purchase_notice, presale_end_at,
                      estimated_ship_at, price_min, price_max, stock_total, has_unlimited_stock,
                      sales_count, view_count, sort_weight, is_featured, published_at,
                      created_at, updated_at)
SELECT id, category_id, title, subtitle, studio_name, product_type, sale_mode,
       status, cover_url, description, purchase_notice, {ts_pre},
       estimated_ship_at, price_min, price_max, 0, 0,
       sales_count, view_count, sort_weight, is_featured, {ts_pub},
       {ts_c}, {ts_u}
FROM old.products
""".format(ts_pre=ts("presale_end_at"), ts_pub=ts("published_at"), ts_c=ts("created_at"), ts_u=ts("updated_at"))

SQL_PRODUCT_IMAGES = """
INSERT INTO product_images (id, product_id, url, sort_order, created_at)
SELECT id, product_id, url, sort_order, {ts_c} FROM old.product_images
""".format(ts_c=ts("created_at"))

SQL_PRODUCT_SPECS = """
INSERT INTO product_specs (id, product_id, name, values_json, sort_order)
SELECT id, product_id, name, "values", sort_order FROM old.product_specs
"""

SQL_PRODUCT_SKUS = """
INSERT INTO product_skus (id, product_id, sku_code, spec_values_json, specs_text, price,
                          original_price, stock, unlimited_stock, image_url, is_active,
                          sort_order, created_at, updated_at)
SELECT id, product_id, sku_code, spec_values, specs_text, price,
       original_price, stock, unlimited_stock, image_url, is_active,
       sort_order, {ts_c}, {ts_u}
FROM old.skus
""".format(ts_c=ts("created_at"), ts_u=ts("updated_at"))

SQL_ADDRESSES = """
INSERT INTO addresses (id, user_id, receiver_name, phone, province, city, district, detail,
                       postal_code, is_default, created_at, updated_at)
SELECT id, user_id, receiver_name, phone, province, city, district, detail,
       postal_code, is_default, {ts_c}, {ts_u}
FROM old.addresses
""".format(ts_c=ts("created_at"), ts_u=ts("updated_at"))

SQL_FAVORITES = """
INSERT INTO favorites (user_id, product_id, created_at)
SELECT user_id, product_id, {ts_c} FROM old.product_favorites
""".format(ts_c=ts("created_at"))

SQL_CART_ITEMS = """
INSERT INTO cart_items (id, user_id, sku_id, quantity, selected, created_at, updated_at)
SELECT id, user_id, sku_id, quantity, selected, {ts_c}, {ts_u} FROM old.cart_items
""".format(ts_c=ts("created_at"), ts_u=ts("updated_at"))

SQL_ORDERS = """
INSERT INTO orders (id, order_no, user_id, status, goods_amount, shipping_fee, payable_amount,
                    paid_amount, payment_method, receiver_name, receiver_phone, receiver_province,
                    receiver_city, receiver_district, receiver_detail, buyer_note, admin_note,
                    tracking_company, tracking_no, cancel_reason, cancelled_by, cancelled_at,
                    client_token, expire_at, paid_at, shipped_at, completed_at, refund_status,
                    refund_reason, refund_requested_at, refund_reviewed_at, refund_reject_reason,
                    refund_amount, refunded_at, created_at, updated_at)
SELECT id, order_no, user_id, status, goods_amount, shipping_fee, payable_amount,
       paid_amount, payment_method, receiver_name, receiver_phone, receiver_province,
       receiver_city, receiver_district, receiver_detail, buyer_note, admin_note,
       tracking_company, tracking_no, cancel_reason, cancelled_by, {ts_can},
       client_token, {ts_exp}, {ts_paid}, {ts_ship}, {ts_done}, refund_status,
       refund_reason, {ts_req}, {ts_rev}, refund_reject_reason,
       refund_amount, {ts_ref}, {ts_c}, {ts_u}
FROM old.orders
""".format(ts_can=ts("cancelled_at"), ts_exp=ts("expire_at"), ts_paid=ts("paid_at"),
           ts_ship=ts("shipped_at"), ts_done=ts("completed_at"), ts_req=ts("refund_requested_at"),
           ts_rev=ts("refund_reviewed_at"), ts_ref=ts("refunded_at"),
           ts_c=ts("created_at"), ts_u=ts("updated_at"))

SQL_ORDER_ITEMS = """
INSERT INTO order_items (id, order_id, product_id, sku_id, title, product_type, sale_mode,
                         specs_text, spec_values_json, image_url, unit_price, quantity, subtotal,
                         estimated_ship_at, stock_deducted, restocked, created_at)
SELECT id, order_id, product_id, sku_id, title, product_type, sale_mode,
       specs_text, spec_values, image_url, unit_price, quantity, subtotal,
       estimated_ship_at, stock_deducted, restocked, {ts_c}
FROM old.order_items
""".format(ts_c=ts("created_at"))

SQL_PAYMENTS = """
INSERT INTO payments (id, payment_no, order_id, user_id, amount, method, status,
                      transaction_id, paid_at, created_at, updated_at)
SELECT id, payment_no, order_id, user_id, amount, method, status,
       transaction_id, {ts_p}, {ts_c}, {ts_u}
FROM old.payments
""".format(ts_p=ts("paid_at"), ts_c=ts("created_at"), ts_u=ts("updated_at"))

SQL_INVENTORY_LOGS = """
INSERT INTO inventory_logs (id, sku_id, product_id, order_id, type, delta, stock_after,
                            operator_id, note, created_at)
SELECT l.id, l.sku_id, l.product_id, l.order_id, l.type, l.delta, l.stock_after,
       (SELECT m.new_id FROM _admin_map AS m WHERE m.old_id = l.operator_admin_id),
       l.note, {ts_c}
FROM old.inventory_logs AS l
""".format(ts_c=ts("l.created_at"))

SQL_BANNERS = """
INSERT INTO banners (id, title, eyebrow, sub_copy, theme, link_type, link_url, sort_order,
                     start_at, end_at, is_active, created_at, updated_at)
SELECT id, title, NULL, NULL,
       CASE (id - 1) % 3 WHEN 0 THEN 'A' WHEN 1 THEN 'B' ELSE 'C' END,
       CASE
           WHEN link_url LIKE '/products?category%' THEN 'category'
           WHEN link_url = '/presale'                THEN 'presale'
           WHEN link_url LIKE '/products/%'          THEN 'product'
           ELSE 'page'
       END,
       CASE WHEN link_url IS NULL OR link_url = '' THEN '/'
            ELSE replace(link_url, '/products?category_id=', '/products?category=') END,
       sort_order, {ts_s}, {ts_e}, is_active, {ts_c}, {ts_u}
FROM old.banners
""".format(ts_s=ts("start_at"), ts_e=ts("end_at"), ts_c=ts("created_at"), ts_u=ts("updated_at"))

SQL_ANNOUNCEMENTS = """
INSERT INTO announcements (id, title, content, is_pinned, is_active, published_at, created_at, updated_at)
SELECT id, title, content, is_pinned, is_active, {ts_p}, {ts_c}, {ts_u}
FROM old.announcements
""".format(ts_p=ts("published_at"), ts_c=ts("created_at"), ts_u=ts("updated_at"))

SQL_SETTINGS = """
INSERT INTO site_settings ("key", value_json, updated_by, updated_at)
SELECT s."key", s.value,
       (SELECT m.new_id FROM _admin_map AS m WHERE m.old_id = s.updated_by),
       {ts_u}
FROM old.site_settings AS s
""".format(ts_u=ts("s.updated_at"))

SQL_AUDIT = """
INSERT INTO admin_audit_logs (id, admin_id, admin_username, action, target_type, target_id,
                              detail_json, ip, created_at)
SELECT a.id,
       (SELECT m.new_id FROM _admin_map AS m WHERE m.old_id = a.admin_id),
       a.admin_username, a.action,
       CASE a.target_type WHEN 'admin_user' THEN 'admin' ELSE a.target_type END,
       a.target_id,
       CASE WHEN a.detail IS NULL OR trim(a.detail) = '' THEN '{{}}' ELSE a.detail END,
       a.ip, {ts_c}
FROM old.admin_audit_logs AS a
""".format(ts_c=ts("a.created_at"))

SQL_RECALC = """
UPDATE products
SET price_min = COALESCE((SELECT MIN(price) FROM product_skus
                          WHERE product_id = products.id AND is_active = 1), 0),
    price_max = COALESCE((SELECT MAX(price) FROM product_skus
                          WHERE product_id = products.id AND is_active = 1), 0),
    stock_total = COALESCE((SELECT SUM(stock) FROM product_skus
                            WHERE product_id = products.id AND is_active = 1
                              AND unlimited_stock = 0), 0),
    has_unlimited_stock = CASE WHEN EXISTS (SELECT 1 FROM product_skus
                                            WHERE product_id = products.id
                                              AND is_active = 1 AND unlimited_stock = 1)
                               THEN 1 ELSE 0 END
"""

STEPS = [
    ("users（买家）", SQL_USERS_BUYER),
    ("categories", SQL_CATEGORIES),
    ("products", SQL_PRODUCTS),
    ("product_images", SQL_PRODUCT_IMAGES),
    ("product_specs", SQL_PRODUCT_SPECS),
    ("product_skus ← skus", SQL_PRODUCT_SKUS),
    ("addresses", SQL_ADDRESSES),
    ("favorites ← product_favorites", SQL_FAVORITES),
    ("cart_items", SQL_CART_ITEMS),
    ("orders", SQL_ORDERS),
    ("order_items", SQL_ORDER_ITEMS),
    ("payments", SQL_PAYMENTS),
    ("inventory_logs", SQL_INVENTORY_LOGS),
    ("banners", SQL_BANNERS),
    ("announcements", SQL_ANNOUNCEMENTS),
    ("site_settings", SQL_SETTINGS),
    ("admin_audit_logs", SQL_AUDIT),
]

CHECK_COUNTS = [
    ("users", "users"), ("categories", "categories"), ("products", "products"),
    ("product_images", "product_images"), ("product_specs", "product_specs"),
    ("product_skus", "skus"), ("addresses", "addresses"), ("favorites", "product_favorites"),
    ("cart_items", "cart_items"), ("orders", "orders"), ("order_items", "order_items"),
    ("payments", "payments"), ("inventory_logs", "inventory_logs"), ("banners", "banners"),
    ("announcements", "announcements"), ("site_settings", "site_settings"),
    ("admin_audit_logs", "admin_audit_logs"),
]

TS_COLUMNS = [
    ("users", "created_at"), ("users", "updated_at"), ("products", "created_at"),
    ("products", "updated_at"), ("products", "presale_end_at"), ("products", "published_at"),
    ("orders", "created_at"), ("orders", "updated_at"), ("orders", "expire_at"),
    ("orders", "paid_at"), ("payments", "created_at"), ("payments", "paid_at"),
    ("inventory_logs", "created_at"), ("banners", "created_at"), ("admin_audit_logs", "created_at"),
    ("announcements", "published_at"),
]


def migrate(src: str, dst: str) -> int:
    if not os.path.exists(src):
        print("[ERROR] 源库不存在：%s" % src)
        return 2
    conn = sqlite3.connect(dst, isolation_level=None)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(open(SCHEMA, encoding="utf-8").read())
    conn.execute("ATTACH DATABASE ? AS old", (os.path.abspath(src),))

    old_tables = {r[0] for r in conn.execute("SELECT name FROM old.sqlite_master WHERE type='table'")}
    required = {o for _, o in CHECK_COUNTS} | {"admin_users", "skus", "product_favorites", "product_tags"}
    missing = required - old_tables
    if missing:
        print("[ERROR] 源库缺少 v2.0 表：%s（确认 --src 指向 v2.0 库）" % sorted(missing))
        return 2

    old_counts = {}
    for tbl in [o for _, o in CHECK_COUNTS] + ["admin_users"]:
        old_counts[tbl] = conn.execute("SELECT count(*) FROM old.%s" % tbl).fetchone()[0]

    conn.execute("BEGIN IMMEDIATE")
    try:
        conn.execute(CREATE_MAP)

        # 1) 先搬买家（保留原 id），再合并管理员（新 id），这样后面所有表都能按 _admin_map 换算
        conn.execute(SQL_USERS_BUYER)
        print("  ✓ %-32s +%d 行" % ("users（买家）", conn.execute("SELECT changes()").fetchone()[0]))

        next_id = (conn.execute("SELECT COALESCE(MAX(id), 0) FROM users").fetchone()[0]) + 1
        admins = conn.execute(
            "SELECT id, username, password_hash, display_name, role, status, token_version, "
            "last_login_at, created_at, updated_at FROM old.admin_users ORDER BY id").fetchall()
        for a_id, uname, pw, dname, role, status, tv, last, c_at, u_at in admins:
            conn.execute(
                "INSERT INTO users (id, role, email, username, password_hash, nickname, phone, "
                "status, token_version, last_login_at, created_at, updated_at) "
                "VALUES (?, ?, NULL, ?, ?, ?, NULL, ?, ?, ?, ?, ?)",
                (next_id, role, uname, pw, dname, status, tv,
                 last[:23] if last else None, c_at[:23] if c_at else None, u_at[:23] if u_at else None))
            conn.execute("INSERT INTO _admin_map (old_id, new_id) VALUES (?, ?)", (a_id, next_id))
            next_id += 1
        print("  ✓ %-32s +%d 行（管理员合并进 users）" % ("admin_users → users", len(admins)))
        for old_id, new_id in conn.execute("SELECT old_id, new_id FROM _admin_map ORDER BY old_id"):
            print("      admin_users.id=%s → users.id=%s" % (old_id, new_id))

        # 2) 其余表按依赖顺序搬迁（site_settings / inventory_logs / admin_audit_logs 用 _admin_map 换算）
        for label, sql in STEPS[1:]:
            conn.execute(sql)
            print("  ✓ %-32s +%d 行" % (label, conn.execute("SELECT changes()").fetchone()[0]))

        conn.execute(SQL_RECALC)
        conn.execute("DELETE FROM _admin_map")
        conn.execute("DROP TABLE _admin_map")
        conn.execute("COMMIT")
    except sqlite3.Error as exc:
        conn.execute("ROLLBACK")
        conn.close()
        print("[ERROR] 迁移失败，已回滚，目标库作废（请删除后重跑）：%s" % exc)
        return 1

    # ========== 校验 ==========
    ok = True
    print("\n[校验] 行数（旧 → 新）")
    for new_tbl, old_tbl in CHECK_COUNTS:
        new_n = conn.execute("SELECT count(*) FROM %s" % new_tbl).fetchone()[0]
        old_n = old_counts[old_tbl]
        expect = old_n
        if new_tbl == "users":
            expect = old_n + len(admins)
        flag = "✓" if new_n == expect else "✗"
        if new_n != expect:
            ok = False
        extra = "（+%d 管理员）" % len(admins) if new_tbl == "users" else ""
        print("  %s %-20s %6d → %-6d 期望 %d%s" % (flag, old_tbl + " → " + new_tbl, old_n, new_n, expect, extra))

    fk = conn.execute("PRAGMA foreign_key_check").fetchall()
    ic = conn.execute("PRAGMA integrity_check").fetchone()[0]
    print("\n[校验] foreign_key_check 违规 %d 条；integrity_check = %s" % (len(fk), ic))
    ok = ok and not fk and ic == "ok"

    bad_ts = []
    for tbl, col in TS_COLUMNS:
        n = conn.execute(
            "SELECT count(*) FROM %s WHERE %s IS NOT NULL AND length(%s) <> 23" % (tbl, col, col)
        ).fetchone()[0]
        if n:
            bad_ts.append((tbl, col, n))
    print("[校验] 时间列长度不为 23 的字段：%s" % (bad_ts if bad_ts else "无"))
    ok = ok and not bad_ts

    drift = conn.execute("""
        SELECT count(*) FROM products p
        WHERE p.price_min <> COALESCE((SELECT MIN(price) FROM product_skus s
                                       WHERE s.product_id = p.id AND s.is_active = 1), 0)
           OR p.price_max <> COALESCE((SELECT MAX(price) FROM product_skus s
                                       WHERE s.product_id = p.id AND s.is_active = 1), 0)
           OR p.stock_total <> COALESCE((SELECT SUM(stock) FROM product_skus s
                                         WHERE s.product_id = p.id AND s.is_active = 1
                                           AND s.unlimited_stock = 0), 0)
           OR p.has_unlimited_stock <> CASE WHEN EXISTS (SELECT 1 FROM product_skus s
                                                         WHERE s.product_id = p.id AND s.is_active = 1
                                                           AND s.unlimited_stock = 1) THEN 1 ELSE 0 END
    """).fetchone()[0]
    print("[校验] 商品汇总字段与 SKU 不一致的行数：%d" % drift)
    ok = ok and drift == 0

    dropped = [(t, conn.execute("SELECT count(*) FROM old.%s" % t).fetchone()[0])
               for t in ("ips", "characters", "tags", "product_tags")
               if t in old_tables]
    print("[丢弃] %s（v3.0 无对应表，内容未搬迁）" % ", ".join("%s %d 行" % (t, n) for t, n in dropped))
    print("[丢弃] products.ip_id / character_id / max_per_user、banners.image_url 等列未搬迁")
    print("\n%s" % ("迁移完成，校验全部通过。" if ok else "迁移完成，但校验存在失败项，请检查上面的 ✗。"))
    conn.close()
    return 0 if ok else 1


def main() -> int:
    ap = argparse.ArgumentParser(description="次元小铺 v2.0 → v3.0 数据搬迁")
    ap.add_argument("--src", default="backend/acg_mall.db", help="源库（v2.0，只读）")
    ap.add_argument("--dst", default="backend/acg_mall_v3.db", help="目标库（v3.0，将被新建）")
    ap.add_argument("--force", action="store_true", help="覆盖已存在的目标库")
    args = ap.parse_args()
    if os.path.exists(args.dst):
        if not args.force:
            print("[ERROR] 目标库已存在：%s（加 --force 覆盖）" % args.dst)
            return 2
        os.remove(args.dst)
    return migrate(args.src, args.dst)


if __name__ == "__main__":
    sys.exit(main())
