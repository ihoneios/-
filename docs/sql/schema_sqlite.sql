-- ============================================================================
-- 次元小铺 · 数据库建表脚本（SQLite 3.35+，默认方案，可直接执行）
-- 版本：v3.0   生成日期：2026-12-23
-- 说明：
--   1. 直接执行：sqlite3 acg_mall.db < docs/sql/schema_sqlite.sql
--      或在 Python 中：conn.executescript(open('schema_sqlite.sql', encoding='utf-8').read())
--   2. 表数 17、视图 0、触发器 0、生成列 1（categories.level）、复合外键 3
--      （order_items / inventory_logs → product_skus(id, product_id)，payments → orders(id, user_id)）；
--      金额一律为整数「分」，时间存 UTC 文本（YYYY-MM-DD HH:MM:SS.fff），日期存 YYYY-MM-DD，布尔用 0/1。
--   3. 每张表的第二行起为字段定义与表级约束；索引集中在本文件末尾。
--   4. 需 SQLite >= 3.35（部分唯一索引、表达式默认值、JSON1 函数）。
--   5. 业务上限（每用户 20 个地址 / 500 条收藏 / 200 种购物车项、
--      每商品 1–10 张图、轮播 10 条与生效 5 条、每用户 1 个默认地址等）
--      由服务层在事务内校验，DDL 只固化能由行级约束表达的部分。
-- ============================================================================

PRAGMA foreign_keys = ON;

-- ----------------------------------------------------------------------------
-- 1. users：账号表（买家与管理员合并，按 role 区分）
--    user          → 买家：email 必填、username 为 NULL
--    operator      → 运营：username 必填、email 可空
--    super_admin   → 超管：username 必填、email 可空
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    role            TEXT    NOT NULL DEFAULT 'user'
                            CHECK (role IN ('user', 'operator', 'super_admin')),
    email           TEXT             CHECK (email IS NULL OR length(email) BETWEEN 3 AND 255),
    username        TEXT             CHECK (username IS NULL OR length(username) BETWEEN 3 AND 20),
    password_hash   TEXT    NOT NULL CHECK (length(password_hash) BETWEEN 20 AND 255),
    nickname        TEXT    NOT NULL CHECK (length(nickname) BETWEEN 1 AND 30),
    phone           TEXT             CHECK (phone IS NULL OR length(phone) <= 20),
    status          TEXT    NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active', 'disabled')),
    token_version   INTEGER NOT NULL DEFAULT 0 CHECK (token_version >= 0),
    last_login_at   TEXT,
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    CONSTRAINT ck_users_identity CHECK (
        (role = 'user' AND email IS NOT NULL AND username IS NULL)
        OR (role IN ('operator', 'super_admin') AND username IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 2. categories：商品分类（最多两级；一级 parent_id IS NULL，二级必须挂一级）
-- ----------------------------------------------------------------------------
CREATE TABLE categories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    parent_id   INTEGER          REFERENCES categories (id) ON DELETE RESTRICT,
    name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
    -- level 为生成列：由 parent_id 派生，不可写入，消除「level 与 parent_id 不一致」的更新异常
    level       INTEGER GENERATED ALWAYS AS (CASE WHEN parent_id IS NULL THEN 1 ELSE 2 END) STORED,
    sort_order  INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9999),
    is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    CONSTRAINT ck_categories_not_self CHECK (parent_id IS NULL OR parent_id <> id)
);

-- ----------------------------------------------------------------------------
-- 3. products：商品 SPU（公共属性 + SKU 汇总冗余字段）
--    presale_end_at / estimated_ship_at 仅在 sale_mode = 'presale' 时必填
--    price_min / price_max / stock_total / has_unlimited_stock 由 SKU 汇总维护
-- ----------------------------------------------------------------------------
CREATE TABLE products (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id          INTEGER NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
    title                TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
    subtitle             TEXT             CHECK (subtitle IS NULL OR length(subtitle) <= 100),
    circle_name          TEXT             CHECK (circle_name IS NULL OR length(circle_name) <= 50),
    product_type         TEXT    NOT NULL DEFAULT 'doujin'
                                 CHECK (product_type IN ('doujin', 'official')),
    sale_mode            TEXT    NOT NULL DEFAULT 'in_stock'
                                 CHECK (sale_mode IN ('in_stock', 'presale')),
    status               TEXT    NOT NULL DEFAULT 'draft'
                                 CHECK (status IN ('draft', 'on_sale', 'off_sale')),
    cover_url            TEXT    NOT NULL DEFAULT '' CHECK (length(cover_url) <= 500),
    detail_html          TEXT             CHECK (detail_html IS NULL OR length(detail_html) <= 20000),
    purchase_notice      TEXT             CHECK (purchase_notice IS NULL OR length(purchase_notice) <= 1000),
    presale_end_at       TEXT,
    estimated_ship_at    TEXT             CHECK (estimated_ship_at IS NULL OR date(estimated_ship_at) IS estimated_ship_at),
    price_min            INTEGER NOT NULL DEFAULT 0 CHECK (price_min BETWEEN 0 AND 9999999),
    price_max            INTEGER NOT NULL DEFAULT 0 CHECK (price_max BETWEEN 0 AND 9999999),
    stock_total          INTEGER NOT NULL DEFAULT 0 CHECK (stock_total >= 0),
    has_unlimited_stock  INTEGER NOT NULL DEFAULT 0 CHECK (has_unlimited_stock IN (0, 1)),
    sales_count          INTEGER NOT NULL DEFAULT 0 CHECK (sales_count >= 0),
    view_count           INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
    sort_weight          INTEGER NOT NULL DEFAULT 0 CHECK (sort_weight BETWEEN 0 AND 9999),
    is_featured          INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1)),
    published_at         TEXT,
    created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    CONSTRAINT ck_products_price_range CHECK (price_max >= price_min),
    CONSTRAINT ck_products_presale_fields CHECK (
        (sale_mode = 'presale' AND presale_end_at IS NOT NULL AND estimated_ship_at IS NOT NULL)
        OR (sale_mode = 'in_stock' AND presale_end_at IS NULL AND estimated_ship_at IS NULL)
    ),
    CONSTRAINT ck_products_published CHECK (status <> 'on_sale' OR published_at IS NOT NULL)
);

-- ----------------------------------------------------------------------------
-- 4. product_images：商品图集（1–10 张，按 sort_order 升序；服务层校验张数）
-- ----------------------------------------------------------------------------
CREATE TABLE product_images (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id  INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    url         TEXT    NOT NULL CHECK (length(url) BETWEEN 1 AND 500),
    sort_order  INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 999),
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);

-- ----------------------------------------------------------------------------
-- 5. product_specs：规格维度定义（如「尺寸」「版本」，每商品 0–2 维）
-- ----------------------------------------------------------------------------
CREATE TABLE product_specs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id   INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    name         TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 20),
    values_json  TEXT    NOT NULL DEFAULT '[]'
                         CHECK (json_valid(values_json) AND json_type(values_json) = 'array'
                                AND json_array_length(values_json) BETWEEN 1 AND 20),
    sort_order   INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 99),
    CONSTRAINT uk_product_specs_name UNIQUE (product_id, name)
);

-- ----------------------------------------------------------------------------
-- 6. product_skus：SKU（规格组合 × 价格 × 库存）
--    无规格商品也写一条 SKU：spec_values_json = '{}'、specs_text = ''
--    「启用 SKU 在同一商品内规格唯一」由部分唯一索引 uk_skus_active_specs 保证
-- ----------------------------------------------------------------------------
CREATE TABLE product_skus (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id         INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    sku_code           TEXT             CHECK (sku_code IS NULL OR length(sku_code) <= 50),
    spec_values_json   TEXT    NOT NULL DEFAULT '{}'
                               CHECK (json_valid(spec_values_json) AND json_type(spec_values_json) = 'object'),
    specs_text         TEXT    NOT NULL DEFAULT '' CHECK (length(specs_text) <= 120),
    price              INTEGER NOT NULL CHECK (price BETWEEN 1 AND 9999999),
    original_price     INTEGER          CHECK (original_price IS NULL OR original_price BETWEEN 1 AND 9999999),
    stock              INTEGER NOT NULL DEFAULT 0 CHECK (stock BETWEEN 0 AND 999999),
    unlimited_stock    INTEGER NOT NULL DEFAULT 0 CHECK (unlimited_stock IN (0, 1)),
    image_url          TEXT             CHECK (image_url IS NULL OR length(image_url) <= 500),
    is_active          INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    sort_order         INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9999),
    created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    CONSTRAINT uk_skus_id_product UNIQUE (id, product_id),
    CONSTRAINT ck_skus_original_price CHECK (original_price IS NULL OR original_price > price)
);

-- ----------------------------------------------------------------------------
-- 7. addresses：收货地址（每用户 ≤20 条；默认地址唯一由部分唯一索引保证）
-- ----------------------------------------------------------------------------
CREATE TABLE addresses (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    receiver_name  TEXT    NOT NULL CHECK (length(receiver_name) BETWEEN 1 AND 30),
    phone          TEXT    NOT NULL CHECK (length(phone) BETWEEN 7 AND 20),
    province       TEXT    NOT NULL CHECK (length(province) BETWEEN 1 AND 30),
    city           TEXT    NOT NULL CHECK (length(city) BETWEEN 1 AND 30),
    district       TEXT    NOT NULL CHECK (length(district) BETWEEN 1 AND 30),
    detail         TEXT    NOT NULL CHECK (length(detail) BETWEEN 1 AND 120),
    postal_code    TEXT             CHECK (postal_code IS NULL OR length(postal_code) <= 10),
    is_default     INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);

-- ----------------------------------------------------------------------------
-- 8. favorites：收藏（复合主键，重复收藏幂等；每用户 ≤500 条由服务层校验）
-- ----------------------------------------------------------------------------
CREATE TABLE favorites (
    user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    product_id  INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    PRIMARY KEY (user_id, product_id)
);

-- ----------------------------------------------------------------------------
-- 9. cart_items：购物车项（不设头表；同用户同 SKU 只一行，数量 1–99）
-- ----------------------------------------------------------------------------
CREATE TABLE cart_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    sku_id      INTEGER NOT NULL REFERENCES product_skus (id) ON DELETE CASCADE,
    quantity    INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
    selected    INTEGER NOT NULL DEFAULT 1 CHECK (selected IN (0, 1)),
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    CONSTRAINT uk_cart_user_sku UNIQUE (user_id, sku_id)
);

-- ----------------------------------------------------------------------------
-- 10. orders：订单主表（6 个主状态 + 4 个退款子状态；收货信息为文本快照）
--     字段联动约束见 ck_orders_*；金额单位为分
-- ----------------------------------------------------------------------------
CREATE TABLE orders (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    order_no              TEXT    NOT NULL UNIQUE CHECK (length(order_no) BETWEEN 16 AND 32),
    user_id               INTEGER NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    status                TEXT    NOT NULL DEFAULT 'pending_payment'
                                  CHECK (status IN ('pending_payment', 'paid', 'shipped',
                                                    'completed', 'cancelled', 'refunded')),
    goods_amount          INTEGER NOT NULL DEFAULT 0 CHECK (goods_amount >= 0),
    shipping_fee          INTEGER NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
    payable_amount        INTEGER NOT NULL DEFAULT 0 CHECK (payable_amount >= 0),
    paid_amount           INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    payment_method        TEXT             CHECK (payment_method IS NULL OR length(payment_method) <= 20),
    receiver_name         TEXT    NOT NULL CHECK (length(receiver_name) BETWEEN 1 AND 30),
    receiver_phone        TEXT    NOT NULL CHECK (length(receiver_phone) BETWEEN 7 AND 20),
    receiver_province     TEXT    NOT NULL CHECK (length(receiver_province) BETWEEN 1 AND 30),
    receiver_city         TEXT    NOT NULL CHECK (length(receiver_city) BETWEEN 1 AND 30),
    receiver_district     TEXT    NOT NULL CHECK (length(receiver_district) BETWEEN 1 AND 30),
    receiver_detail       TEXT    NOT NULL CHECK (length(receiver_detail) BETWEEN 1 AND 120),
    buyer_note            TEXT             CHECK (buyer_note IS NULL OR length(buyer_note) <= 200),
    admin_note            TEXT             CHECK (admin_note IS NULL OR length(admin_note) <= 500),
    tracking_company      TEXT             CHECK (tracking_company IS NULL OR length(tracking_company) <= 30),
    tracking_no           TEXT             CHECK (tracking_no IS NULL OR length(tracking_no) <= 40),
    cancel_reason         TEXT             CHECK (cancel_reason IS NULL OR length(cancel_reason) <= 200),
    cancelled_by          TEXT             CHECK (cancelled_by IS NULL OR cancelled_by IN ('user', 'admin', 'system')),
    cancelled_at          TEXT,
    client_token          TEXT             CHECK (client_token IS NULL OR length(client_token) <= 64),
    expire_at             TEXT    NOT NULL,
    paid_at               TEXT,
    shipped_at            TEXT,
    completed_at          TEXT,
    refund_status         TEXT    NOT NULL DEFAULT 'none'
                                  CHECK (refund_status IN ('none', 'requested', 'rejected', 'completed')),
    refund_reason         TEXT             CHECK (refund_reason IS NULL OR length(refund_reason) <= 200),
    refund_requested_at   TEXT,
    refund_reviewed_at    TEXT,
    refund_reject_reason  TEXT             CHECK (refund_reject_reason IS NULL OR length(refund_reject_reason) <= 200),
    refund_amount         INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
    refunded_at           TEXT,
    created_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    CONSTRAINT ck_orders_payable CHECK (payable_amount = goods_amount + shipping_fee),
    CONSTRAINT ck_orders_paid_le_payable CHECK (paid_amount <= payable_amount),
    CONSTRAINT ck_orders_refund_le_paid CHECK (refund_amount <= paid_amount),
    CONSTRAINT uk_orders_id_user UNIQUE (id, user_id),
    CONSTRAINT ck_orders_paid_link CHECK (
        (paid_at IS NULL AND status IN ('pending_payment', 'cancelled')
         AND paid_amount = 0 AND payment_method IS NULL)
        OR (paid_at IS NOT NULL AND status IN ('paid', 'shipped', 'completed', 'refunded')
            AND paid_amount = payable_amount AND payment_method IS NOT NULL)
    ),
    CONSTRAINT ck_orders_ship_link CHECK (
        (shipped_at IS NULL AND tracking_company IS NULL AND tracking_no IS NULL
         AND status NOT IN ('shipped', 'completed'))
        OR (shipped_at IS NOT NULL AND tracking_company IS NOT NULL AND tracking_no IS NOT NULL
            AND status IN ('shipped', 'completed'))
    ),
    CONSTRAINT ck_orders_complete_link CHECK (
        (completed_at IS NULL AND status <> 'completed')
        OR (completed_at IS NOT NULL AND status = 'completed')
    ),
    CONSTRAINT ck_orders_cancel_link CHECK (
        (status = 'cancelled' AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
        OR (status <> 'cancelled' AND cancelled_by IS NULL AND cancel_reason IS NULL AND cancelled_at IS NULL)
    ),
    CONSTRAINT ck_orders_refund_link CHECK (
        (refund_status = 'none')
        OR (refund_status = 'requested' AND status = 'paid')
        OR (refund_status = 'rejected' AND status IN ('paid', 'shipped', 'completed'))
        OR (refund_status = 'completed' AND status = 'refunded')
    ),
    CONSTRAINT ck_orders_refunded_status CHECK (status <> 'refunded' OR refund_status = 'completed'),
    CONSTRAINT ck_orders_refund_fields CHECK (
        (refund_status = 'none' AND refund_reason IS NULL AND refund_requested_at IS NULL
         AND refund_reviewed_at IS NULL AND refund_reject_reason IS NULL AND refund_amount = 0 AND refunded_at IS NULL)
        OR (refund_status = 'requested' AND refund_reason IS NOT NULL
            AND refund_requested_at IS NOT NULL AND refund_reviewed_at IS NULL
            AND refund_reject_reason IS NULL AND refund_amount = 0 AND refunded_at IS NULL)
        OR (refund_status = 'rejected' AND refund_reason IS NOT NULL
            AND refund_requested_at IS NOT NULL AND refund_reviewed_at IS NOT NULL
            AND refund_reject_reason IS NOT NULL AND length(refund_reject_reason) > 0
            AND refund_amount = 0 AND refunded_at IS NULL)
        OR (refund_status = 'completed' AND refund_reason IS NOT NULL
            AND refund_requested_at IS NOT NULL AND refund_reviewed_at IS NOT NULL
            AND refund_amount = paid_amount AND refunded_at IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 11. order_items：订单明细（下单瞬间快照；不随商品改价/改名变化）
-- ----------------------------------------------------------------------------
CREATE TABLE order_items (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id           INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    product_id         INTEGER NOT NULL,
    sku_id             INTEGER NOT NULL,
    title              TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
    product_type       TEXT    NOT NULL CHECK (product_type IN ('doujin', 'official')),
    sale_mode          TEXT    NOT NULL CHECK (sale_mode IN ('in_stock', 'presale')),
    specs_text         TEXT    NOT NULL DEFAULT '' CHECK (length(specs_text) <= 120),
    spec_values_json   TEXT    NOT NULL DEFAULT '{}'
                               CHECK (json_valid(spec_values_json) AND json_type(spec_values_json) = 'object'),
    image_url          TEXT             CHECK (image_url IS NULL OR length(image_url) <= 500),
    unit_price         INTEGER NOT NULL CHECK (unit_price BETWEEN 1 AND 9999999),
    quantity           INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
    subtotal           INTEGER NOT NULL CHECK (subtotal > 0),
    estimated_ship_at  TEXT             CHECK (estimated_ship_at IS NULL OR date(estimated_ship_at) IS estimated_ship_at),
    stock_deducted     INTEGER NOT NULL DEFAULT 1 CHECK (stock_deducted IN (0, 1)),
    restocked          INTEGER NOT NULL DEFAULT 0 CHECK (restocked IN (0, 1)),
    created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    -- 复合外键：SKU 必须属于同一 product_id，保证冗余列 product_id 与 SKU 的真实归属一致
    CONSTRAINT fk_order_items_sku_product FOREIGN KEY (sku_id, product_id)
        REFERENCES product_skus (id, product_id) ON DELETE RESTRICT,
    CONSTRAINT ck_order_items_subtotal CHECK (subtotal = unit_price * quantity),
    CONSTRAINT ck_order_items_restock CHECK (restocked = 0 OR stock_deducted = 1)
);

-- ----------------------------------------------------------------------------
-- 12. payments：支付单（模拟支付；每订单至多一条已结算支付：success 或 refunded，部分唯一索引保证）
-- ----------------------------------------------------------------------------
CREATE TABLE payments (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    payment_no      TEXT    NOT NULL UNIQUE CHECK (length(payment_no) BETWEEN 16 AND 40),
    order_id        INTEGER NOT NULL,
    user_id         INTEGER NOT NULL,
    amount          INTEGER NOT NULL CHECK (amount > 0),
    method          TEXT    NOT NULL DEFAULT 'mock' CHECK (length(method) BETWEEN 1 AND 20),
    status          TEXT    NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending', 'success', 'failed', 'refunded')),
    transaction_id  TEXT             CHECK (transaction_id IS NULL OR length(transaction_id) <= 64),
    paid_at         TEXT,
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    -- 复合外键：付款人必须等于订单买家（payments.user_id 是 orders.user_id 的受约束冗余副本）
    CONSTRAINT fk_payments_order_user FOREIGN KEY (order_id, user_id)
        REFERENCES orders (id, user_id) ON DELETE RESTRICT,
    CONSTRAINT ck_payments_paid_at CHECK (
        (status IN ('success', 'refunded') AND paid_at IS NOT NULL)
        OR (status IN ('pending', 'failed') AND paid_at IS NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 13. inventory_logs：库存流水（占用 / 释放 / 退款回补 / 手工调整）
--     order_deduct / order_release / refund_restock 必须关联订单；
--     admin_adjust 的 order_id 为空、必须记录操作人
-- ----------------------------------------------------------------------------
CREATE TABLE inventory_logs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    sku_id       INTEGER NOT NULL,
    product_id   INTEGER NOT NULL,
    order_id     INTEGER          REFERENCES orders (id) ON DELETE RESTRICT,
    type         TEXT    NOT NULL
                         CHECK (type IN ('order_deduct', 'order_release', 'refund_restock', 'admin_adjust')),
    delta        INTEGER NOT NULL CHECK (delta <> 0),
    stock_after  INTEGER NOT NULL CHECK (stock_after >= 0),
    operator_id  INTEGER          REFERENCES users (id) ON DELETE RESTRICT,
    note         TEXT             CHECK (note IS NULL OR length(note) <= 200),
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    -- 复合外键：流水上的 product_id 必须等于 SKU 的真实所属商品
    CONSTRAINT fk_inventory_sku_product FOREIGN KEY (sku_id, product_id)
        REFERENCES product_skus (id, product_id) ON DELETE RESTRICT,
    CONSTRAINT ck_inventory_order_required CHECK (type = 'admin_adjust' OR order_id IS NOT NULL),
    CONSTRAINT ck_inventory_operator_required CHECK (type <> 'admin_adjust' OR operator_id IS NOT NULL),
    CONSTRAINT ck_inventory_delta_sign CHECK (
        (type = 'order_deduct' AND delta < 0)
        OR (type IN ('order_release', 'refund_restock') AND delta > 0)
        OR (type = 'admin_adjust')
    )
);

-- ----------------------------------------------------------------------------
-- 14. banners：首页轮播（占位图方案 theme A/B/C；生效 ≤5、总数 ≤10 由服务层校验）
-- ----------------------------------------------------------------------------
CREATE TABLE banners (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
    eyebrow     TEXT             CHECK (eyebrow IS NULL OR length(eyebrow) <= 40),
    sub_copy    TEXT             CHECK (sub_copy IS NULL OR length(sub_copy) <= 80),
    theme       TEXT    NOT NULL DEFAULT 'A' CHECK (theme IN ('A', 'B', 'C')),
    link_type   TEXT    NOT NULL DEFAULT 'page'
                        CHECK (link_type IN ('product', 'category', 'presale', 'page', 'external')),
    link_url    TEXT    NOT NULL CHECK (length(link_url) BETWEEN 1 AND 200),
    sort_order  INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9999),
    start_at    TEXT,
    end_at      TEXT,
    is_active   INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    CONSTRAINT ck_banners_window CHECK (start_at IS NULL OR end_at IS NULL OR end_at > start_at),
    CONSTRAINT ck_banners_link CHECK (
        (link_type = 'external' AND link_url LIKE 'https://%')
        OR (link_type <> 'external' AND link_url LIKE '/%')
    )
);

-- ----------------------------------------------------------------------------
-- 15. announcements：商城公告（我的页「商城公告」入口与首页公告条）
-- ----------------------------------------------------------------------------
CREATE TABLE announcements (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    title         TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
    content       TEXT    NOT NULL CHECK (length(content) BETWEEN 1 AND 5000),
    is_pinned     INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
    is_active     INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    published_at  TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);

-- ----------------------------------------------------------------------------
-- 16. site_settings：站点设置（key-value，共 10 个约定键，见文档 §7.5）
-- ----------------------------------------------------------------------------
CREATE TABLE site_settings (
    "key"       TEXT PRIMARY KEY CHECK (length("key") BETWEEN 1 AND 64),
    value_json  TEXT NOT NULL CHECK (json_valid(value_json)),
    updated_by  INTEGER REFERENCES users (id) ON DELETE SET NULL,
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);

-- ----------------------------------------------------------------------------
-- 17. admin_audit_logs：后台操作日志（admin_id 可置空，保留 admin_username 快照）
-- ----------------------------------------------------------------------------
CREATE TABLE admin_audit_logs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id        INTEGER          REFERENCES users (id) ON DELETE SET NULL,
    admin_username  TEXT    NOT NULL CHECK (length(admin_username) BETWEEN 3 AND 20),
    action          TEXT    NOT NULL CHECK (length(action) BETWEEN 1 AND 50),
    target_type     TEXT    NOT NULL CHECK (length(target_type) BETWEEN 1 AND 30),
    target_id       TEXT    NOT NULL CHECK (length(target_id) BETWEEN 1 AND 64),
    detail_json     TEXT    NOT NULL DEFAULT '{}'
                            CHECK (json_valid(detail_json) AND json_type(detail_json) = 'object'),
    ip              TEXT             CHECK (ip IS NULL OR length(ip) <= 45),
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);

-- ============================================================================
-- 索引（显式 51 个：唯一索引 8 + 普通索引 43；另有 6 个由 UNIQUE/主键自动生成，
-- 其中 cart_items(user_id, sku_id) 由表级 UNIQUE 约束 uk_cart_user_sku 实现，不再重复建同名索引）
-- 命名：uk_ 唯一 / idx_ 普通；WHERE 子句为部分索引谓词
-- ============================================================================

-- users：邮箱、用户名分别部分唯一（买家只有邮箱，管理员只有用户名）
CREATE UNIQUE INDEX uk_users_email    ON users (email)    WHERE email IS NOT NULL;
CREATE UNIQUE INDEX uk_users_username ON users (username) WHERE username IS NOT NULL;
CREATE INDEX idx_users_role_status ON users (role, status, id);

-- categories：一级名称全局唯一；二级名称在同一父级下唯一
CREATE UNIQUE INDEX uk_categories_root_name  ON categories (name)             WHERE parent_id IS NULL;
CREATE UNIQUE INDEX uk_categories_child_name ON categories (parent_id, name)  WHERE parent_id IS NOT NULL;
CREATE INDEX idx_categories_parent ON categories (parent_id, sort_order, id);

-- products：前台 5 种排序 + 分类筛选 + 预售专区 + 后台默认排序
CREATE INDEX idx_products_category_default ON products (status, category_id, sort_weight DESC, published_at DESC, id DESC);
CREATE INDEX idx_products_latest           ON products (status, published_at DESC, id DESC);
CREATE INDEX idx_products_price_min        ON products (status, price_min, id);
CREATE INDEX idx_products_price_max        ON products (status, price_max DESC, id DESC);
CREATE INDEX idx_products_sales            ON products (status, sales_count DESC, id DESC);
CREATE INDEX idx_products_presale          ON products (status, sale_mode, presale_end_at);
CREATE INDEX idx_products_featured         ON products (status, is_featured, sort_weight DESC, published_at DESC);
CREATE INDEX idx_products_admin_updated    ON products (updated_at DESC, id DESC);

-- product_images / product_specs / product_skus
CREATE INDEX idx_product_images_product ON product_images (product_id, sort_order, id);
CREATE INDEX idx_product_specs_product  ON product_specs (product_id, sort_order, id);
CREATE UNIQUE INDEX uk_skus_active_specs ON product_skus (product_id, specs_text) WHERE is_active = 1;
CREATE INDEX idx_skus_product ON product_skus (product_id, is_active, sort_order, id);
CREATE INDEX idx_skus_code    ON product_skus (sku_code) WHERE sku_code IS NOT NULL;
CREATE INDEX idx_skus_low_stock ON product_skus (stock) WHERE is_active = 1 AND unlimited_stock = 0;

-- addresses / favorites / cart_items
CREATE UNIQUE INDEX uk_addresses_default ON addresses (user_id) WHERE is_default = 1;
CREATE INDEX idx_addresses_user ON addresses (user_id, id);
CREATE INDEX idx_favorites_user_created ON favorites (user_id, created_at DESC, product_id);
CREATE INDEX idx_favorites_product      ON favorites (product_id);
CREATE INDEX idx_cart_sku ON cart_items (sku_id);

-- orders：买家列表、超时关单、后台列表/筛选、看板区间统计、退款待审核、幂等令牌
CREATE UNIQUE INDEX uk_orders_user_client_token ON orders (user_id, client_token) WHERE client_token IS NOT NULL;
CREATE INDEX idx_orders_user_created    ON orders (user_id, created_at DESC, id DESC);
CREATE INDEX idx_orders_status_expire   ON orders (status, expire_at);
CREATE INDEX idx_orders_created         ON orders (created_at DESC, id DESC);
CREATE INDEX idx_orders_status_created  ON orders (status, created_at DESC, id DESC);
CREATE INDEX idx_orders_refund_status   ON orders (refund_status, created_at DESC);
CREATE INDEX idx_orders_refund_pending  ON orders (refund_requested_at) WHERE refund_status = 'requested';
CREATE INDEX idx_orders_paid_at         ON orders (paid_at) WHERE paid_at IS NOT NULL;
CREATE INDEX idx_orders_user_status     ON orders (user_id, status, created_at DESC);

-- order_items / payments / inventory_logs
CREATE INDEX idx_order_items_order   ON order_items (order_id, id);
CREATE INDEX idx_order_items_sku     ON order_items (sku_id);
CREATE INDEX idx_order_items_product ON order_items (product_id);
CREATE UNIQUE INDEX uk_payments_order_settled ON payments (order_id) WHERE status IN ('success', 'refunded');
CREATE INDEX idx_payments_order ON payments (order_id);
CREATE INDEX idx_payments_user  ON payments (user_id, created_at DESC);
CREATE INDEX idx_inventory_sku_created  ON inventory_logs (sku_id, created_at DESC);
CREATE INDEX idx_inventory_order        ON inventory_logs (order_id);
CREATE INDEX idx_inventory_product      ON inventory_logs (product_id);
CREATE INDEX idx_inventory_type_created ON inventory_logs (type, created_at DESC);

-- banners / announcements / audit
CREATE INDEX idx_banners_active_sort ON banners (is_active, sort_order, id);
CREATE INDEX idx_banners_window      ON banners (is_active, start_at, end_at);
CREATE INDEX idx_announcements_feed  ON announcements (is_active, is_pinned DESC, published_at DESC, id DESC);
CREATE INDEX idx_audit_created ON admin_audit_logs (created_at DESC, id DESC);
CREATE INDEX idx_audit_admin   ON admin_audit_logs (admin_id, created_at DESC);
CREATE INDEX idx_audit_action  ON admin_audit_logs (action, created_at DESC);
CREATE INDEX idx_audit_target  ON admin_audit_logs (target_type, target_id, created_at DESC);
