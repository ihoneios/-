#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""校验《动漫周边商城数据库设计文档》的建表脚本与数据字典一致性。

用法（在项目根目录）：
    python docs/sql/verify_sqlite.py

做四件事：
  1. 在全新的临时 SQLite 库执行 schema_sqlite.sql，核对表 / 索引 / 外键数量；
  2. 执行 seed_minimal.sql，核对初始化行数；
  3. 跑 100 余条约束用例（非法数据必须被拒绝、合法数据必须通过）；
  4. 若设计文档已生成，比对文中的数据字典字段与 SQL 列是否逐表一致，
     并确认文档内嵌的 SQLite 脚本与独立文件逐字一致。
"""
from __future__ import annotations

import os
import re
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SCHEMA = os.path.join(HERE, "schema_sqlite.sql")
SEED = os.path.join(HERE, "seed_minimal.sql")
DOC = os.path.join(ROOT, "docs", "动漫周边商城数据库设计文档.md")
TMP_DB = os.path.join(HERE, "_verify_tmp.db")

EXPECTED_TABLES = {
    "users", "categories", "products", "product_images", "product_specs", "product_skus",
    "addresses", "favorites", "cart_items", "orders", "order_items", "payments",
    "inventory_logs", "banners", "announcements", "site_settings", "admin_audit_logs",
}
EXPECTED_INDEXES = 51          # 显式索引（唯一索引 8 + 普通索引 43）
EXPECTED_AUTOINDEXES = 8       # 由 UNIQUE / 复合主键 / 文本主键自动生成（含 2 个复合外键目标唯一约束）
HASH = "$2b$12$" + "x" * 53    # 60 位占位哈希，仅满足长度约束

results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "") -> None:
    results.append((name, bool(ok), detail))


def expect_ok(conn: sqlite3.Connection, name: str, sql: str, params: tuple = ()) -> None:
    conn.execute("SAVEPOINT sp")
    try:
        conn.execute(sql, params)
        check(name, True)
    except sqlite3.DatabaseError as exc:
        check(name, False, f"应通过但被拒绝：{exc}")
    finally:
        conn.execute("ROLLBACK TO sp")
        conn.execute("RELEASE sp")


def expect_fail(conn: sqlite3.Connection, name: str, sql: str, params: tuple = ()) -> None:
    conn.execute("SAVEPOINT sp")
    try:
        conn.execute(sql, params)
        check(name, False, "应被拒绝但写入成功")
    except sqlite3.DatabaseError:
        check(name, True)
    finally:
        conn.execute("ROLLBACK TO sp")
        conn.execute("RELEASE sp")


# ---------------------------------------------------------------------------
# 1. 结构
# ---------------------------------------------------------------------------
def verify_structure() -> sqlite3.Connection:
    if os.path.exists(TMP_DB):
        os.remove(TMP_DB)
    conn = sqlite3.connect(TMP_DB, isolation_level=None)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(open(SCHEMA, encoding="utf-8").read())

    tables = {r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
    check("表数量 = 17 且名称一致", tables == EXPECTED_TABLES,
          f"缺少 {sorted(EXPECTED_TABLES - tables)} 多余 {sorted(tables - EXPECTED_TABLES)}")

    idx = [r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'")]
    check(f"显式索引 = {EXPECTED_INDEXES}", len(idx) == EXPECTED_INDEXES, f"实际 {len(idx)}")

    auto = [r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'sqlite_autoindex%'")]
    check(f"自动索引 = {EXPECTED_AUTOINDEXES}", len(auto) == EXPECTED_AUTOINDEXES, f"实际 {len(auto)}")

    views = conn.execute("SELECT count(*) FROM sqlite_master WHERE type IN ('view','trigger')").fetchone()[0]
    check("无视图 / 触发器", views == 0, f"实际 {views}")

    fk_tables = {r[0] for r in conn.execute(
        "SELECT DISTINCT m.name FROM sqlite_master m WHERE m.type='table' AND m.sql LIKE '%REFERENCES%'")}
    check("14 张表声明外键（users / banners / announcements 无外键）", len(fk_tables) == 14, f"{sorted(fk_tables)}")
    check("空库 foreign_key_check 通过", conn.execute("PRAGMA foreign_key_check").fetchall() == [])

    conn.executescript(open(SEED, encoding="utf-8").read())
    counts = {t: conn.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in
              ("categories", "banners", "announcements", "site_settings")}
    check("种子：分类 12 条（5 一级 + 7 二级）", counts["categories"] == 12, str(counts))
    check("种子：轮播 3 条", counts["banners"] == 3, str(counts))
    check("种子：公告 1 条", counts["announcements"] == 1, str(counts))
    check("种子：站点设置 10 键", counts["site_settings"] == 10, str(counts))
    check("种子后 foreign_key_check 通过", conn.execute("PRAGMA foreign_key_check").fetchall() == [])
    return conn


ORDER_COLS = ("order_no,user_id,status,goods_amount,shipping_fee,payable_amount,paid_amount,"
              "receiver_name,receiver_phone,receiver_province,receiver_city,receiver_district,"
              "receiver_detail,expire_at,client_token")
ORDER_SQL = f"INSERT INTO orders ({ORDER_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"


def order_row(no: str, token: str, *, goods: int = 5800, fee: int = 0,
              status: str = "pending_payment", payable: int | None = None) -> tuple:
    return (no, 1, status, goods, fee, goods + fee if payable is None else payable, 0,
            "星野凛", "13800138000", "上海市", "上海市", "浦东新区", "张江路 88 号",
            "2026-12-23 12:15:00.000", token)


# ---------------------------------------------------------------------------
# 2. 约束用例
# ---------------------------------------------------------------------------
def verify_constraints(conn: sqlite3.Connection) -> None:
    conn.execute("BEGIN")

    # ---- 账户 --------------------------------------------------------------
    expect_ok(conn, "users：合法买家（email 有、username 空）",
              "INSERT INTO users (role,email,password_hash,nickname) VALUES ('user','demo@example.com',?,'小星')", (HASH,))
    expect_fail(conn, "users：买家缺 email 拒绝",
                "INSERT INTO users (role,password_hash,nickname) VALUES ('user',?,'无邮箱')", (HASH,))
    expect_fail(conn, "users：买家带 username 拒绝",
                "INSERT INTO users (role,email,username,password_hash,nickname) "
                "VALUES ('user','a@example.com','buyer1',?,'x')", (HASH,))
    expect_ok(conn, "users：合法超管（username 有、email 空）",
              "INSERT INTO users (role,username,password_hash,nickname) VALUES ('super_admin','admin',?,'超管')", (HASH,))
    expect_ok(conn, "users：合法运营（username + email 均可有）",
              "INSERT INTO users (role,username,email,password_hash,nickname) "
              "VALUES ('operator','operator','op@example.com',?,'运营')", (HASH,))
    expect_fail(conn, "users：管理员缺 username 拒绝",
                "INSERT INTO users (role,password_hash,nickname) VALUES ('operator',?,'无账号')", (HASH,))
    expect_fail(conn, "users：非法 role 拒绝",
                "INSERT INTO users (role,email,password_hash,nickname) VALUES ('root','r@example.com',?,'x')", (HASH,))
    expect_fail(conn, "users：非法 status 拒绝",
                "INSERT INTO users (role,email,status,password_hash,nickname) "
                "VALUES ('user','s@example.com','locked',?,'x')", (HASH,))
    conn.execute("INSERT INTO users (id,role,email,password_hash,nickname) VALUES (1,'user','demo@example.com',?,'小星')", (HASH,))
    conn.execute("INSERT INTO users (id,role,username,password_hash,nickname) VALUES (2,'super_admin','admin',?,'超管')", (HASH,))
    expect_fail(conn, "users：重复 email 拒绝",
                "INSERT INTO users (role,email,password_hash,nickname) VALUES ('user','demo@example.com',?,'重复')", (HASH,))
    expect_fail(conn, "users：重复 username 拒绝",
                "INSERT INTO users (role,username,password_hash,nickname) VALUES ('operator','admin',?,'重复')", (HASH,))

    # ---- 地址 --------------------------------------------------------------
    expect_ok(conn, "addresses：首个默认地址通过",
              "INSERT INTO addresses (user_id,receiver_name,phone,province,city,district,detail,is_default) "
              "VALUES (1,'星野凛','13800138000','上海市','上海市','浦东新区','张江路 88 号',1)")
    conn.execute("INSERT INTO addresses (id,user_id,receiver_name,phone,province,city,district,detail,is_default) "
                 "VALUES (1,1,'星野凛','13800138000','上海市','上海市','浦东新区','张江路 88 号',1)")
    expect_fail(conn, "addresses：同一用户第二个默认地址拒绝",
                "INSERT INTO addresses (user_id,receiver_name,phone,province,city,district,detail,is_default) "
                "VALUES (1,'星野凛','13800138000','上海市','上海市','浦东新区','张江路 99 号',1)")
    expect_ok(conn, "addresses：同一用户非默认地址通过",
              "INSERT INTO addresses (user_id,receiver_name,phone,province,city,district,detail,is_default) "
              "VALUES (1,'星野凛','13800138000','上海市','上海市','徐汇区','漕河泾 1 号',0)")
    expect_fail(conn, "addresses：电话过短拒绝",
                "INSERT INTO addresses (user_id,receiver_name,phone,province,city,district,detail) "
                "VALUES (1,'星野凛','12345','上海市','上海市','浦东新区','张江路 88 号')")
    expect_fail(conn, "addresses：用户不存在（外键）拒绝",
                "INSERT INTO addresses (user_id,receiver_name,phone,province,city,district,detail) "
                "VALUES (99,'星野凛','13800138000','上海市','上海市','浦东新区','张江路 88 号')")

    # ---- 分类 --------------------------------------------------------------
    expect_fail(conn, "categories：显式写入 level 被拒绝（生成列）",
                "INSERT INTO categories (name,level) VALUES ('显式层级',1)")
    conn.execute("INSERT INTO categories (name) VALUES ('派生分类甲')")
    conn.execute("INSERT INTO categories (parent_id,name) VALUES (1,'派生分类乙')")
    lv_root = conn.execute("SELECT level FROM categories WHERE name='派生分类甲'").fetchone()
    lv_child = conn.execute("SELECT level FROM categories WHERE name='派生分类乙'").fetchone()
    check("categories：level 由 parent_id 派生（一级 1、二级 2）",
          lv_root == (1,) and lv_child == (2,), f"{lv_root} {lv_child}")
    expect_fail(conn, "categories：一级分类重名拒绝",
                "INSERT INTO categories (name) VALUES ('同人本')")
    expect_fail(conn, "categories：同父级下二级重名拒绝",
                "INSERT INTO categories (parent_id,name) VALUES (1,'同人志')")
    expect_ok(conn, "categories：不同父级下二级同名允许",
              "INSERT INTO categories (parent_id,name) VALUES (2,'同人志')")
    expect_fail(conn, "categories：父分类不存在（外键）拒绝",
                "INSERT INTO categories (parent_id,name) VALUES (99,'孤儿')")
    expect_fail(conn, "categories：UPDATE level 被拒绝（生成列）",
                "UPDATE categories SET level=1 WHERE id=6")

    # ---- 商品 --------------------------------------------------------------
    expect_fail(conn, "products：预售缺截单/发货时间拒绝",
                "INSERT INTO products (category_id,title,sale_mode,status) VALUES (6,'预售缺字段','presale','draft')")
    expect_fail(conn, "products：现货带截单时间拒绝",
                "INSERT INTO products (category_id,title,sale_mode,status,presale_end_at) "
                "VALUES (6,'现货带截单','in_stock','draft','2027-01-01 00:00:00.000')")
    expect_fail(conn, "products：在售缺 published_at 拒绝",
                "INSERT INTO products (category_id,title,status,price_min,price_max) VALUES (6,'在售无上架时间','on_sale',100,100)")
    expect_fail(conn, "products：price_max < price_min 拒绝",
                "INSERT INTO products (category_id,title,price_min,price_max) VALUES (6,'价格倒挂',1000,500)")
    expect_fail(conn, "products：分类不存在（外键）拒绝",
                "INSERT INTO products (category_id,title) VALUES (999,'无分类')")
    expect_fail(conn, "products：预计发货日不是真实日期（2026-02-30）拒绝",
                "INSERT INTO products (category_id,title,sale_mode,status,presale_end_at,estimated_ship_at) "
                "VALUES (6,'非法日期','presale','draft','2027-01-01 00:00:00.000','2026-02-30')")
    expect_fail(conn, "products：预计发货日非 YYYY-MM-DD（2026-1-1）拒绝",
                "INSERT INTO products (category_id,title,sale_mode,status,presale_end_at,estimated_ship_at) "
                "VALUES (6,'非定宽日期','presale','draft','2027-01-01 00:00:00.000','2026-1-1')")
    expect_ok(conn, "products：合法现货草稿通过",
              "INSERT INTO products (category_id,title,sale_mode,status,price_min,price_max) "
              "VALUES (6,'测试画集','in_stock','draft',5800,5800)")
    expect_ok(conn, "products：合法预售在售通过",
              "INSERT INTO products (category_id,title,sale_mode,status,published_at,presale_end_at,estimated_ship_at,price_min,price_max) "
              "VALUES (7,'测试预售画集','presale','on_sale','2026-12-20 00:00:00.000','2027-01-10 15:59:59.000','2027-02-28',5800,8800)")
    conn.execute("INSERT INTO products (id,category_id,title,sale_mode,status,cover_url,price_min,price_max) "
                 "VALUES (1,6,'测试画集','in_stock','draft','',5800,5800)")
    conn.execute("INSERT INTO products (id,category_id,title,sale_mode,status,cover_url,price_min,price_max) "
                 "VALUES (2,6,'可删除草稿','in_stock','draft','',1000,1000)")

    # ---- 图片 / 规格 / SKU -------------------------------------------------
    expect_ok(conn, "product_images：合法图片通过",
              "INSERT INTO product_images (product_id,url,sort_order) VALUES (1,'/uploads/202612/a.png',1)")
    expect_fail(conn, "product_images：空 URL 拒绝",
                "INSERT INTO product_images (product_id,url) VALUES (1,'')")
    expect_ok(conn, "product_specs：合法规格维度通过",
              "INSERT INTO product_specs (product_id,name,values_json) VALUES (1,'版本','[\"标准版\",\"特典版\"]')")
    conn.execute("INSERT INTO product_specs (product_id,name,values_json) VALUES (1,'版本','[\"标准版\",\"特典版\"]')")
    expect_fail(conn, "product_specs：同商品重名规格拒绝",
                "INSERT INTO product_specs (product_id,name,values_json) VALUES (1,'版本','[\"A\"]')")
    expect_fail(conn, "product_specs：values 非数组拒绝",
                "INSERT INTO product_specs (product_id,name,values_json) VALUES (1,'尺寸','{\"a\":1}')")
    expect_fail(conn, "product_specs：values 空数组拒绝",
                "INSERT INTO product_specs (product_id,name,values_json) VALUES (1,'尺寸','[]')")

    conn.execute("INSERT INTO product_skus (id,product_id,specs_text,price,stock) VALUES (1,1,'',5800,10)")
    conn.execute("INSERT INTO product_skus (id,product_id,specs_text,spec_values_json,price,original_price,stock,is_active) "
                 "VALUES (2,1,'特典版','{\"版本\":\"特典版\"}',8800,9800,30,1)")
    expect_ok(conn, "product_skus：另一规格 SKU 通过",
              "INSERT INTO product_skus (product_id,specs_text,spec_values_json,price,original_price,stock) "
              "VALUES (1,'豪华版','{\"版本\":\"豪华版\"}',12800,15800,5)")
    expect_fail(conn, "product_skus：启用 SKU 规格重复拒绝",
                "INSERT INTO product_skus (product_id,specs_text,price) VALUES (1,'特典版',8800)")
    expect_ok(conn, "product_skus：同规格但已停用允许",
              "INSERT INTO product_skus (product_id,specs_text,price,is_active) VALUES (1,'特典版',8800,0)")
    expect_fail(conn, "product_skus：价格 0 拒绝",
                "INSERT INTO product_skus (product_id,specs_text,price) VALUES (1,'零元',0)")
    expect_fail(conn, "product_skus：划线价 <= 售价拒绝",
                "INSERT INTO product_skus (product_id,specs_text,price,original_price) VALUES (1,'倒挂',8800,8800)")
    expect_fail(conn, "product_skus：负库存拒绝",
                "INSERT INTO product_skus (product_id,specs_text,price,stock) VALUES (1,'负库存',100,-1)")
    expect_fail(conn, "product_skus：spec_values 非对象拒绝",
                "INSERT INTO product_skus (product_id,specs_text,spec_values_json,price) VALUES (1,'数组','[]',100)")

    # ---- 收藏 / 购物车 -----------------------------------------------------
    expect_ok(conn, "favorites：收藏通过",
              "INSERT INTO favorites (user_id,product_id) VALUES (1,1)")
    conn.execute("INSERT INTO favorites (user_id,product_id) VALUES (1,1)")
    expect_fail(conn, "favorites：重复收藏拒绝（复合主键）",
                "INSERT INTO favorites (user_id,product_id) VALUES (1,1)")
    expect_ok(conn, "cart_items：加入购物车通过",
              "INSERT INTO cart_items (user_id,sku_id,quantity) VALUES (1,1,2)")
    conn.execute("INSERT INTO cart_items (user_id,sku_id,quantity) VALUES (1,1,2)")
    expect_fail(conn, "cart_items：同用户同 SKU 重复行拒绝",
                "INSERT INTO cart_items (user_id,sku_id,quantity) VALUES (1,1,1)")
    expect_fail(conn, "cart_items：数量 0 拒绝",
                "INSERT INTO cart_items (user_id,sku_id,quantity) VALUES (1,2,0)")
    expect_fail(conn, "cart_items：数量 100 拒绝",
                "INSERT INTO cart_items (user_id,sku_id,quantity) VALUES (1,2,100)")
    expect_fail(conn, "cart_items：SKU 不存在（外键）拒绝",
                "INSERT INTO cart_items (user_id,sku_id,quantity) VALUES (1,999,1)")

    # ---- 订单：基础与幂等 --------------------------------------------------
    bad = list(order_row("AC202612231200000099", "t-mismatch", goods=5800, fee=0, payable=6600))
    expect_fail(conn, "orders：金额不自洽（应付款 ≠ 商品 + 运费）拒绝", ORDER_SQL, tuple(bad))
    expect_fail(conn, "orders：待付款却带 paid_at 拒绝",
                "INSERT INTO orders (order_no,user_id,status,goods_amount,shipping_fee,payable_amount,paid_amount,"
                "receiver_name,receiver_phone,receiver_province,receiver_city,receiver_district,receiver_detail,"
                "expire_at,paid_at) VALUES ('AC202612231200000098',1,'pending_payment',5800,0,5800,0,"
                "'a','13800138000','a','a','a','a','2026-12-23 12:15:00.000','2026-12-23 12:00:00.000')")
    conn.execute(ORDER_SQL, order_row("AC202612231200000001", "token-0001"))
    conn.execute(ORDER_SQL, order_row("AC202612231200000002", "token-0002"))
    conn.execute(ORDER_SQL, order_row("AC202612231200000003", "token-0003"))
    expect_fail(conn, "orders：同用户重复 client_token 拒绝（幂等）", ORDER_SQL,
                order_row("AC202612231200000004", "token-0001"))
    expect_ok(conn, "orders：换 client_token 可再下单", ORDER_SQL,
              order_row("AC202612231200000005", "token-0005"))
    expect_fail(conn, "orders：非法状态枚举拒绝", ORDER_SQL,
                order_row("AC202612231200000006", "token-0006", status="delivering"))
    expect_fail(conn, "orders：用户不存在（外键）拒绝", ORDER_SQL,
                ("AC202612231200000007", 99, "pending_payment", 5800, 0, 5800, 0,
                 "星野凛", "13800138000", "上海市", "上海市", "浦东新区", "张江路 88 号",
                 "2026-12-23 12:15:00.000", None))

    conn.execute("INSERT INTO order_items (order_id,product_id,sku_id,title,product_type,sale_mode,specs_text,"
                 "spec_values_json,unit_price,quantity,subtotal) "
                 "VALUES (1,1,1,'测试画集','doujin','in_stock','','{}',5800,1,5800)")
    expect_fail(conn, "order_items：小计 ≠ 单价 × 数量 拒绝",
                "INSERT INTO order_items (order_id,product_id,sku_id,title,product_type,sale_mode,unit_price,quantity,subtotal) "
                "VALUES (1,1,1,'测试画集','doujin','in_stock',5800,2,5800)")
    expect_fail(conn, "order_items：数量 0 拒绝",
                "INSERT INTO order_items (order_id,product_id,sku_id,title,product_type,sale_mode,unit_price,quantity,subtotal) "
                "VALUES (1,1,1,'测试画集','doujin','in_stock',5800,0,0)")
    expect_fail(conn, "order_items：未扣库存却标记已回补 拒绝",
                "INSERT INTO order_items (order_id,product_id,sku_id,title,product_type,sale_mode,unit_price,quantity,subtotal,stock_deducted,restocked) "
                "VALUES (1,1,1,'测试画集','doujin','in_stock',5800,2,11600,0,1)")
    expect_ok(conn, "order_items：合法明细通过",
              "INSERT INTO order_items (order_id,product_id,sku_id,title,product_type,sale_mode,specs_text,spec_values_json,unit_price,quantity,subtotal) "
              "VALUES (1,1,2,'测试画集','doujin','in_stock','特典版','{\"版本\":\"特典版\"}',8800,2,17600)")
    conn.execute("INSERT INTO order_items (order_id,product_id,sku_id,title,product_type,sale_mode,specs_text,"
                 "spec_values_json,unit_price,quantity,subtotal) "
                 "VALUES (1,1,2,'测试画集','doujin','in_stock','特典版','{\"版本\":\"特典版\"}',8800,2,17600)")
    expect_fail(conn, "order_items：SKU 与商品不匹配拒绝（复合外键）",
                "INSERT INTO order_items (order_id,product_id,sku_id,title,product_type,sale_mode,unit_price,quantity,subtotal) "
                "VALUES (1,2,1,'测试画集','doujin','in_stock',5800,1,5800)")
    expect_fail(conn, "order_items：预计发货日不是真实日期拒绝",
                "INSERT INTO order_items (order_id,product_id,sku_id,title,product_type,sale_mode,unit_price,quantity,subtotal,estimated_ship_at) "
                "VALUES (1,1,1,'测试画集','doujin','presale',5800,1,5800,'2026-13-01')")

    # ---- 订单：状态流转正向与反向 -----------------------------------------
    expect_fail(conn, "orders：直接置为已支付但不写 paid_at 拒绝",
                "UPDATE orders SET status='paid', paid_amount=5800 WHERE id=1")
    expect_ok(conn, "orders：支付成功（paid + paid_at + 实付）通过",
              "UPDATE orders SET status='paid', paid_at='2026-12-23 12:01:00.000', paid_amount=5800, payment_method='mock' WHERE id=1")
    conn.execute("UPDATE orders SET status='paid', paid_at='2026-12-23 12:01:00.000', paid_amount=5800, payment_method='mock' WHERE id=1")
    expect_fail(conn, "orders：已支付缺支付方式拒绝",
                "UPDATE orders SET status='paid', paid_at='2026-12-23 12:01:00.000', paid_amount=5800 WHERE id=2")
    expect_fail(conn, "orders：已支付但实付 ≠ 应付拒绝",
                "UPDATE orders SET paid_amount=5000 WHERE id=1")
    expect_fail(conn, "orders：发货但不填物流拒绝",
                "UPDATE orders SET status='shipped', shipped_at='2026-12-23 12:05:00.000' WHERE id=1")
    expect_fail(conn, "orders：已支付直接置为已完成（无发货）拒绝",
                "UPDATE orders SET status='completed', completed_at='2026-12-23 12:06:00.000' WHERE id=1")
    expect_ok(conn, "orders：发货（shipped + 物流）通过",
              "UPDATE orders SET status='shipped', shipped_at='2026-12-23 12:05:00.000', "
              "tracking_company='中通', tracking_no='ZT123456789' WHERE id=1")
    conn.execute("UPDATE orders SET status='shipped', shipped_at='2026-12-23 12:05:00.000', "
                 "tracking_company='中通', tracking_no='ZT123456789' WHERE id=1")
    expect_ok(conn, "orders：确认收货（completed + completed_at）通过",
              "UPDATE orders SET status='completed', completed_at='2026-12-23 12:06:00.000' WHERE id=1")
    conn.execute("UPDATE orders SET status='completed', completed_at='2026-12-23 12:06:00.000' WHERE id=1")

    expect_fail(conn, "orders：待付款取消但 cancelled_by 为空拒绝",
                "UPDATE orders SET status='cancelled', cancelled_at='2026-12-23 12:10:00.000' WHERE id=2")
    expect_fail(conn, "orders：已支付订单直接取消拒绝（非待付款）",
                "UPDATE orders SET status='cancelled', cancelled_by='user', cancelled_at='2026-12-23 12:10:00.000' WHERE id=1")
    expect_ok(conn, "orders：待付款订单由系统关闭通过",
              "UPDATE orders SET status='cancelled', cancelled_by='system', cancelled_at='2026-12-23 12:15:00.000', "
              "cancel_reason='超时未支付自动关闭' WHERE id=2")
    conn.execute("UPDATE orders SET status='cancelled', cancelled_by='system', cancelled_at='2026-12-23 12:15:00.000', "
                 "cancel_reason='超时未支付自动关闭' WHERE id=2")
    expect_fail(conn, "orders：非取消订单带 cancel_reason 拒绝",
                "UPDATE orders SET cancel_reason='误写' WHERE id=3")

    # ---- 订单：退款子状态 --------------------------------------------------
    conn.execute("UPDATE orders SET status='paid', paid_at='2026-12-23 12:01:00.000', paid_amount=5800, payment_method='mock' WHERE id=3")
    expect_ok(conn, "orders：退款申请（requested）通过",
              "UPDATE orders SET refund_status='requested', refund_reason='不想要了', "
              "refund_requested_at='2026-12-23 12:02:00.000' WHERE id=3")
    expect_fail(conn, "orders：退款申请缺时间拒绝",
                "UPDATE orders SET refund_status='requested', refund_reason='不想要了' WHERE id=3")
    conn.execute("UPDATE orders SET refund_status='requested', refund_reason='不想要了', "
                 "refund_requested_at='2026-12-23 12:02:00.000' WHERE id=3")
    expect_fail(conn, "orders：退款审核中不允许发货拒绝",
                "UPDATE orders SET status='shipped', shipped_at='2026-12-23 12:04:00.000', "
                "tracking_company='中通', tracking_no='ZT1' WHERE id=3")
    expect_ok(conn, "orders：审核通过退款（requested → refunded）通过",
              "UPDATE orders SET status='refunded', refund_status='completed', refund_reviewed_at='2026-12-23 12:03:00.000', "
              "refund_amount=5800, refunded_at='2026-12-23 12:03:00.000' WHERE id=3")
    expect_ok(conn, "orders：拒绝退款（rejected）通过",
              "UPDATE orders SET refund_status='rejected', refund_reviewed_at='2026-12-23 12:03:00.000', "
              "refund_reject_reason='已进入排产无法取消' WHERE id=3")
    conn.execute("UPDATE orders SET refund_status='rejected', refund_reviewed_at='2026-12-23 12:03:00.000', "
                 "refund_reject_reason='已进入排产无法取消' WHERE id=3")
    expect_ok(conn, "orders：被拒退款后允许发货",
              "UPDATE orders SET status='shipped', shipped_at='2026-12-23 12:04:00.000', "
              "tracking_company='中通', tracking_no='ZT1' WHERE id=3")
    expect_fail(conn, "orders：未通过审核不得把 refund_status 直接置为 completed",
                "UPDATE orders SET refund_status='completed', refund_reviewed_at='2026-12-23 12:03:00.000', "
                "refund_amount=5800, refunded_at='2026-12-23 12:03:00.000' WHERE id=3")
    conn.execute("UPDATE orders SET status='paid', refund_status='requested', refund_reason='不想要了', "
                 "refund_requested_at='2026-12-23 12:02:00.000', refund_reviewed_at=NULL, "
                 "refund_reject_reason=NULL, refund_amount=0, refunded_at=NULL WHERE id=3")
    expect_ok(conn, "orders：通过退款（refunded + completed + 金额）通过",
              "UPDATE orders SET status='refunded', refund_status='completed', refund_reviewed_at='2026-12-23 12:03:00.000', "
              "refund_amount=5800, refunded_at='2026-12-23 12:03:00.000' WHERE id=3")
    conn.execute("UPDATE orders SET status='refunded', refund_status='completed', refund_reviewed_at='2026-12-23 12:03:00.000', "
                 "refund_amount=5800, refunded_at='2026-12-23 12:03:00.000' WHERE id=3")
    expect_fail(conn, "orders：退款金额超过实付拒绝",
                "UPDATE orders SET refund_amount=5801 WHERE id=3")
    expect_fail(conn, "orders：退款金额小于实付拒绝（仅支持全额退款）",
                "UPDATE orders SET refund_amount=5000 WHERE id=3")
    expect_fail(conn, "orders：已退款缺 refunded_at 拒绝",
                "UPDATE orders SET refunded_at=NULL WHERE id=3")

    # ---- 支付 --------------------------------------------------------------
    expect_ok(conn, "payments：成功支付单通过",
              "INSERT INTO payments (payment_no,order_id,user_id,amount,status,paid_at) "
              "VALUES ('PAY202612231201000001',1,1,5800,'success','2026-12-23 12:01:00.000')")
    conn.execute("INSERT INTO payments (payment_no,order_id,user_id,amount,status,paid_at) "
                 "VALUES ('PAY202612231201000001',1,1,5800,'success','2026-12-23 12:01:00.000')")
    expect_fail(conn, "payments：同订单第二条成功支付拒绝（部分唯一索引）",
                "INSERT INTO payments (payment_no,order_id,user_id,amount,status,paid_at) "
                "VALUES ('PAY202612231201000002',1,1,5800,'success','2026-12-23 12:02:00.000')")
    expect_ok(conn, "payments：同订单失败支付单允许多条",
              "INSERT INTO payments (payment_no,order_id,user_id,amount,status) "
              "VALUES ('PAY202612231201000003',1,1,5800,'failed')")
    expect_fail(conn, "payments：成功支付缺 paid_at 拒绝",
                "INSERT INTO payments (payment_no,order_id,user_id,amount,status) "
                "VALUES ('PAY202612231201000004',1,1,5800,'success')")
    expect_fail(conn, "payments：金额为 0 拒绝",
                "INSERT INTO payments (payment_no,order_id,user_id,amount,status,paid_at) "
                "VALUES ('PAY202612231201000005',1,1,0,'success','2026-12-23 12:03:00.000')")
    expect_fail(conn, "payments：refunded 但缺 paid_at 拒绝",
                "INSERT INTO payments (payment_no,order_id,user_id,amount,status) "
                "VALUES ('PAY202612231201000006',3,1,5800,'refunded')")
    expect_fail(conn, "payments：pending 却带 paid_at 拒绝",
                "INSERT INTO payments (payment_no,order_id,user_id,amount,status,paid_at) "
                "VALUES ('PAY202612231201000007',3,1,5800,'pending','2026-12-23 12:03:00.000')")
    expect_fail(conn, "payments：付款人与订单买家不一致拒绝（复合外键）",
                "INSERT INTO payments (payment_no,order_id,user_id,amount,status) "
                "VALUES ('PAY202612231201000008',1,2,5800,'pending')")
    conn.execute("UPDATE payments SET status='refunded' WHERE payment_no='PAY202612231201000001'")
    expect_fail(conn, "payments：已退款支付单仍占唯一名额，同订单再次成功支付拒绝",
                "INSERT INTO payments (payment_no,order_id,user_id,amount,status,paid_at) "
                "VALUES ('PAY202612231201000009',1,1,5800,'success','2026-12-23 12:04:00.000')")

    # ---- 库存流水 ----------------------------------------------------------
    expect_ok(conn, "inventory_logs：下单占用（负数 + 订单）通过",
              "INSERT INTO inventory_logs (sku_id,product_id,order_id,type,delta,stock_after,note) "
              "VALUES (1,1,1,'order_deduct',-1,9,'下单占用库存')")
    expect_ok(conn, "inventory_logs：取消释放（正数 + 订单）通过",
              "INSERT INTO inventory_logs (sku_id,product_id,order_id,type,delta,stock_after,note) "
              "VALUES (1,1,2,'order_release',1,10,'订单关闭释放库存')")
    expect_ok(conn, "inventory_logs：后台手工调整（无订单 + 有操作人）通过",
              "INSERT INTO inventory_logs (sku_id,product_id,type,delta,stock_after,operator_id,note) "
              "VALUES (1,1,'admin_adjust',5,15,2,'盘点补货')")
    expect_fail(conn, "inventory_logs：占用流水 delta 为正拒绝",
                "INSERT INTO inventory_logs (sku_id,product_id,order_id,type,delta,stock_after) "
                "VALUES (1,1,1,'order_deduct',2,12)")
    expect_fail(conn, "inventory_logs：手工调整缺操作人拒绝",
                "INSERT INTO inventory_logs (sku_id,product_id,type,delta,stock_after) "
                "VALUES (1,1,'admin_adjust',1,11)")
    expect_fail(conn, "inventory_logs：占用流水缺订单拒绝",
                "INSERT INTO inventory_logs (sku_id,product_id,type,delta,stock_after) "
                "VALUES (1,1,'order_deduct',-1,9)")
    expect_fail(conn, "inventory_logs：delta 为 0 拒绝",
                "INSERT INTO inventory_logs (sku_id,product_id,type,delta,stock_after,operator_id) "
                "VALUES (1,1,'admin_adjust',0,10,2)")
    expect_fail(conn, "inventory_logs：stock_after 为负拒绝",
                "INSERT INTO inventory_logs (sku_id,product_id,type,delta,stock_after,operator_id) "
                "VALUES (1,1,'admin_adjust',-100,-90,2)")
    expect_fail(conn, "inventory_logs：SKU 与商品不匹配拒绝（复合外键）",
                "INSERT INTO inventory_logs (sku_id,product_id,type,delta,stock_after,operator_id) "
                "VALUES (1,2,'admin_adjust',1,11,2)")
    conn.execute("INSERT INTO inventory_logs (sku_id,product_id,order_id,type,delta,stock_after,note) "
                 "VALUES (1,1,1,'order_deduct',-1,9,'下单占用库存')")
    conn.execute("INSERT INTO inventory_logs (sku_id,product_id,type,delta,stock_after,operator_id,note) "
                 "VALUES (1,1,'admin_adjust',5,15,2,'盘点补货')")

    # ---- 轮播 / 设置 / 审计 -------------------------------------------------
    expect_ok(conn, "banners：站内轮播通过",
              "INSERT INTO banners (title,link_type,link_url) VALUES ('测试站内轮播','product','/products/1')")
    expect_ok(conn, "banners：外链轮播通过",
              "INSERT INTO banners (title,link_type,link_url) VALUES ('测试外链轮播','external','https://example.com/x')")
    expect_fail(conn, "banners：外链不以 https:// 开头拒绝",
                "INSERT INTO banners (title,link_type,link_url) VALUES ('坏外链','external','/products/1')")
    expect_fail(conn, "banners：站内路径不以 / 开头拒绝",
                "INSERT INTO banners (title,link_type,link_url) VALUES ('坏站内','page','https://example.com')")
    expect_fail(conn, "banners：结束时间不晚于开始时间拒绝",
                "INSERT INTO banners (title,link_type,link_url,start_at,end_at) "
                "VALUES ('时间倒挂','page','/products','2027-01-02 00:00:00.000','2027-01-01 00:00:00.000')")
    expect_fail(conn, "banners：非法主题拒绝",
                "INSERT INTO banners (title,theme,link_type,link_url) VALUES ('主题 D','D','page','/products')")
    expect_ok(conn, "site_settings：合法 JSON 值通过",
              "INSERT INTO site_settings (\"key\",value_json) VALUES ('shop.test_key','1200')")
    expect_fail(conn, "site_settings：非法 JSON 值拒绝",
                "INSERT INTO site_settings (\"key\",value_json) VALUES ('shop.bad','{oops')")
    expect_ok(conn, "admin_audit_logs：合法审计通过",
              "INSERT INTO admin_audit_logs (admin_id,admin_username,action,target_type,target_id,detail_json,ip) "
              "VALUES (2,'admin','order.ship','order','AC202612231200000001','{\"tracking_no\":\"ZT1\"}','127.0.0.1')")
    expect_fail(conn, "admin_audit_logs：detail 非对象拒绝",
                "INSERT INTO admin_audit_logs (admin_username,action,target_type,target_id,detail_json) "
                "VALUES ('admin','x','order','1','[]')")
    expect_fail(conn, "admin_audit_logs：目标类型为空拒绝",
                "INSERT INTO admin_audit_logs (admin_username,action,target_type,target_id) "
                "VALUES ('admin','x','','1')")

    # ---- 外键删除行为 ------------------------------------------------------
    expect_fail(conn, "restrict：一级分类有子级不可删", "DELETE FROM categories WHERE id=1")
    expect_fail(conn, "restrict：分类有商品引用不可删", "DELETE FROM categories WHERE id=6")
    expect_fail(conn, "restrict：商品被订单明细引用不可删", "DELETE FROM products WHERE id=1")
    expect_fail(conn, "restrict：SKU 被订单明细引用不可删", "DELETE FROM product_skus WHERE id=1")
    expect_fail(conn, "restrict：库存流水存在时删除订单拒绝", "DELETE FROM orders WHERE id=1")
    expect_fail(conn, "restrict：用户有订单时不可删", "DELETE FROM users WHERE id=1")

    # 级联：删除商品 2（有图 / 规格 / SKU，无交易引用）与用户 2 关联数据
    conn.execute("INSERT INTO product_skus (id,product_id,specs_text,price,stock) VALUES (9,2,'',1000,5)")
    conn.execute("INSERT INTO product_images (product_id,url) VALUES (2,'/uploads/202612/b.png')")
    conn.execute("INSERT INTO product_specs (product_id,name,values_json) VALUES (2,'口味','[\"原味\"]')")
    conn.execute("DELETE FROM products WHERE id=2")
    check("cascade：删除商品 → 图集 / 规格 / SKU 一并清理",
          conn.execute("SELECT count(*) FROM product_skus WHERE product_id=2").fetchone()[0] == 0
          and conn.execute("SELECT count(*) FROM product_images WHERE product_id=2").fetchone()[0] == 0
          and conn.execute("SELECT count(*) FROM product_specs WHERE product_id=2").fetchone()[0] == 0)

    conn.execute("INSERT INTO users (id,role,email,password_hash,nickname) VALUES (9,'user','del@example.com',?,'待删除')", (HASH,))
    conn.execute("INSERT INTO addresses (user_id,receiver_name,phone,province,city,district,detail) "
                 "VALUES (9,'a','13800138000','a','a','a','a')")
    conn.execute("INSERT INTO favorites (user_id,product_id) VALUES (9,1)")
    conn.execute("DELETE FROM users WHERE id=9")
    check("cascade：删除用户 → 地址 / 收藏 一并清理",
          conn.execute("SELECT count(*) FROM addresses WHERE user_id=9").fetchone()[0] == 0
          and conn.execute("SELECT count(*) FROM favorites WHERE user_id=9").fetchone()[0] == 0)

    # 审计：管理员被删除后 admin_id 置空、用户名快照保留（用无流水引用的临时管理员验证）
    conn.execute("INSERT INTO users (id,role,username,password_hash,nickname) "
                 "VALUES (8,'operator','op_del',?,'临时运营')", (HASH,))
    conn.execute("INSERT INTO admin_audit_logs (admin_id,admin_username,action,target_type,target_id) "
                 "VALUES (8,'op_del','banner.update','banner','1')")
    conn.execute("DELETE FROM users WHERE id=8")
    snap = conn.execute("SELECT admin_id, admin_username FROM admin_audit_logs "
                        "WHERE admin_username='op_del'").fetchall()
    check("set null：删除管理员后审计保留且 admin_id 置空、用户名快照仍在",
          snap == [(None, 'op_del')], str(snap))
    expect_fail(conn, "restrict：库存流水操作人不可删除（admin_adjust 责任保留）",
                "DELETE FROM users WHERE id=2")
    conn.execute("ROLLBACK")


# ---------------------------------------------------------------------------
# 3. 文档数据字典 vs SQL 列
# ---------------------------------------------------------------------------
def verify_doc(conn: sqlite3.Connection) -> None:
    if not os.path.exists(DOC):
        check("数据字典与 SQL 列一致性（文档尚未生成时跳过）", True, "文档不存在，已跳过")
        return
    text = open(DOC, encoding="utf-8").read()

    sql_text = open(SCHEMA, encoding="utf-8").read().strip()
    check("文档内嵌 SQLite 脚本与 docs/sql/schema_sqlite.sql 逐字一致", sql_text in text)

    lines = text.split("\n")
    doc_tables: dict[str, list[str]] = {}
    cur_table = None
    header_seen = False
    for line in lines:
        m = re.match(r"^###\s+\d+\.\d+\s+`?([a-z_]+)`?(?![a-z0-9_])", line)
        if m and m.group(1) in EXPECTED_TABLES:
            cur_table = m.group(1)
            doc_tables.setdefault(cur_table, [])
            header_seen = False
            continue
        if re.match(r"^#{2,3}\s", line):
            cur_table = None
            header_seen = False
            continue
        if cur_table is None:
            continue
        s = line.strip()
        if s.startswith("|") and "SQLite 类型" in s:
            header_seen = True
            continue
        if header_seen and s.startswith("|"):
            cells = [c.strip() for c in s.strip("|").split("|")]
            if not cells or set(cells[0]) <= {"-", ":"}:
                continue
            field = cells[1].strip("` ")
            if re.fullmatch(r"[a-z_]+", field):
                doc_tables[cur_table].append(field)
        elif header_seen:
            header_seen = False

    missing_tables = EXPECTED_TABLES - set(doc_tables)
    check("文档包含 17 张表的数据字典小节", not missing_tables, f"缺少 {sorted(missing_tables)}")
    mismatches = []
    for t in sorted(EXPECTED_TABLES & set(doc_tables)):
        # table_xinfo 同时返回生成列（categories.level，hidden=3），table_info 会漏掉它
        sql_cols = [r[1] for r in conn.execute(f"PRAGMA table_xinfo({t})")]
        doc_cols = doc_tables[t]
        if sql_cols != doc_cols:
            mismatches.append(f"{t}: SQL={sql_cols} DOC={doc_cols}")
    check("17 张表的字段名、顺序与 SQL 完全一致", not mismatches, " | ".join(mismatches)[:1200])


def main() -> int:
    try:
        conn = verify_structure()
        verify_constraints(conn)
        verify_doc(conn)
        conn.close()
    finally:
        if os.path.exists(TMP_DB):
            os.remove(TMP_DB)
    passed = sum(1 for _, ok, _ in results if ok)
    failed = [(n, d) for n, ok, d in results if not ok]
    print(f"用例总数 {len(results)}，通过 {passed}，失败 {len(failed)}")
    for n, d in failed:
        print(f"  [FAIL] {n} :: {d}")
    if not failed:
        print("全部通过。")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
