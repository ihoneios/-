-- ============================================================================
-- 次元小铺 · 数据库建表脚本（PostgreSQL 14+ 适配版，可与 SQLite 版互换）
-- 版本：v3.0   生成日期：2026-12-23
-- 与 SQLite 版的差异：
--   1. 主键：INTEGER AUTOINCREMENT → BIGSERIAL；外键列统一 BIGINT
--   2. 时间：TEXT（UTC 文本）→ TIMESTAMPTZ，默认 now()；日期 → DATE
--   3. 布尔：INTEGER 0/1 → BOOLEAN；JSON 文本 → JSONB
--   4. CHECK 中的 json_valid / json_type / json_array_length 改为
--      jsonb_typeof / jsonb_array_length；布尔判定改为 true / false
--   5. 部分索引谓词去掉 "= 1"，改为 WHERE is_active / WHERE is_default 等
--   6. 金额列用 BIGINT（订单金额为多条明细求和，可能超过 32 位 INTEGER 上限；
--      SQLite 的 INTEGER 本身是 64 位，无需区分）
--   7. 生成列（categories.level）与三条复合外键的写法与 SQLite 版一致；日期列用 DATE
--      类型天然保证合法日历日期，不再重复加 CHECK（SQLite 用 date() CHECK 达到同一效果）
--   执行：psql -U postgres -d acg_mall -f schema_postgres.sql
-- ============================================================================

BEGIN;

-- 1. users：账号表（买家与管理员合并，按 role 区分）
CREATE TABLE users (
    id              BIGSERIAL PRIMARY KEY,
    role            TEXT        NOT NULL DEFAULT 'user'
                                CHECK (role IN ('user', 'operator', 'super_admin')),
    email           TEXT                 CHECK (email IS NULL OR length(email) BETWEEN 3 AND 255),
    username        TEXT                 CHECK (username IS NULL OR length(username) BETWEEN 3 AND 20),
    password_hash   TEXT        NOT NULL CHECK (length(password_hash) BETWEEN 20 AND 255),
    nickname        TEXT        NOT NULL CHECK (length(nickname) BETWEEN 1 AND 30),
    phone           TEXT                 CHECK (phone IS NULL OR length(phone) <= 20),
    status          TEXT        NOT NULL DEFAULT 'active'
                                CHECK (status IN ('active', 'disabled')),
    token_version   INTEGER     NOT NULL DEFAULT 0 CHECK (token_version >= 0),
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_users_identity CHECK (
        (role = 'user' AND email IS NOT NULL AND username IS NULL)
        OR (role IN ('operator', 'super_admin') AND username IS NOT NULL)
    )
);

-- 2. categories：商品分类（最多两级）
CREATE TABLE categories (
    id          BIGSERIAL PRIMARY KEY,
    parent_id   BIGINT        REFERENCES categories (id) ON DELETE RESTRICT,
    name        TEXT        NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
    -- 生成列：由 parent_id 派生，不可写入（与 SQLite 版一致的 3NF 约束）
    level       INTEGER     GENERATED ALWAYS AS (CASE WHEN parent_id IS NULL THEN 1 ELSE 2 END) STORED,
    sort_order  INTEGER     NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9999),
    is_active   BOOLEAN     NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_categories_not_self CHECK (parent_id IS NULL OR parent_id <> id)
);

-- 3. products：商品 SPU
CREATE TABLE products (
    id                   BIGSERIAL PRIMARY KEY,
    category_id          BIGINT      NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
    title                TEXT        NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
    subtitle             TEXT                 CHECK (subtitle IS NULL OR length(subtitle) <= 100),
    circle_name          TEXT                 CHECK (circle_name IS NULL OR length(circle_name) <= 50),
    product_type         TEXT        NOT NULL DEFAULT 'doujin'
                                     CHECK (product_type IN ('doujin', 'official')),
    sale_mode            TEXT        NOT NULL DEFAULT 'in_stock'
                                     CHECK (sale_mode IN ('in_stock', 'presale')),
    status               TEXT        NOT NULL DEFAULT 'draft'
                                     CHECK (status IN ('draft', 'on_sale', 'off_sale')),
    cover_url            TEXT        NOT NULL DEFAULT '' CHECK (length(cover_url) <= 500),
    detail_html          TEXT                 CHECK (detail_html IS NULL OR length(detail_html) <= 20000),
    purchase_notice      TEXT                 CHECK (purchase_notice IS NULL OR length(purchase_notice) <= 1000),
    presale_end_at       TIMESTAMPTZ,
    estimated_ship_at    DATE,
    price_min            BIGINT     NOT NULL DEFAULT 0 CHECK (price_min BETWEEN 0 AND 9999999),
    price_max            BIGINT     NOT NULL DEFAULT 0 CHECK (price_max BETWEEN 0 AND 9999999),
    stock_total          INTEGER     NOT NULL DEFAULT 0 CHECK (stock_total >= 0),
    has_unlimited_stock  BOOLEAN     NOT NULL DEFAULT false,
    sales_count          INTEGER     NOT NULL DEFAULT 0 CHECK (sales_count >= 0),
    view_count           INTEGER     NOT NULL DEFAULT 0 CHECK (view_count >= 0),
    sort_weight          INTEGER     NOT NULL DEFAULT 0 CHECK (sort_weight BETWEEN 0 AND 9999),
    is_featured          BOOLEAN     NOT NULL DEFAULT false,
    published_at         TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_products_price_range CHECK (price_max >= price_min),
    CONSTRAINT ck_products_presale_fields CHECK (
        (sale_mode = 'presale' AND presale_end_at IS NOT NULL AND estimated_ship_at IS NOT NULL)
        OR (sale_mode = 'in_stock' AND presale_end_at IS NULL AND estimated_ship_at IS NULL)
    ),
    CONSTRAINT ck_products_published CHECK (status <> 'on_sale' OR published_at IS NOT NULL)
);

-- 4. product_images：商品图集
CREATE TABLE product_images (
    id          BIGSERIAL PRIMARY KEY,
    product_id  BIGINT      NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    url         TEXT        NOT NULL CHECK (length(url) BETWEEN 1 AND 500),
    sort_order  INTEGER     NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 999),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. product_specs：规格维度定义
CREATE TABLE product_specs (
    id           BIGSERIAL PRIMARY KEY,
    product_id   BIGINT  NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    name         TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 20),
    values_json  JSONB   NOT NULL DEFAULT '[]'::jsonb
                         CHECK (jsonb_typeof(values_json) = 'array'
                                AND jsonb_array_length(values_json) BETWEEN 1 AND 20),
    sort_order   INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 99),
    CONSTRAINT uk_product_specs_name UNIQUE (product_id, name)
);

-- 6. product_skus：SKU
CREATE TABLE product_skus (
    id                 BIGSERIAL PRIMARY KEY,
    product_id         BIGINT      NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    sku_code           TEXT                 CHECK (sku_code IS NULL OR length(sku_code) <= 50),
    spec_values_json   JSONB       NOT NULL DEFAULT '{}'::jsonb
                                       CHECK (jsonb_typeof(spec_values_json) = 'object'),
    specs_text         TEXT        NOT NULL DEFAULT '' CHECK (length(specs_text) <= 120),
    price              BIGINT     NOT NULL CHECK (price BETWEEN 1 AND 9999999),
    original_price     BIGINT              CHECK (original_price IS NULL OR original_price BETWEEN 1 AND 9999999),
    stock              INTEGER     NOT NULL DEFAULT 0 CHECK (stock BETWEEN 0 AND 999999),
    unlimited_stock    BOOLEAN     NOT NULL DEFAULT false,
    image_url          TEXT                 CHECK (image_url IS NULL OR length(image_url) <= 500),
    is_active          BOOLEAN     NOT NULL DEFAULT true,
    sort_order         INTEGER     NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9999),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_skus_id_product UNIQUE (id, product_id),
    CONSTRAINT ck_skus_original_price CHECK (original_price IS NULL OR original_price > price)
);

-- 7. addresses：收货地址
CREATE TABLE addresses (
    id             BIGSERIAL PRIMARY KEY,
    user_id        BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    receiver_name  TEXT        NOT NULL CHECK (length(receiver_name) BETWEEN 1 AND 30),
    phone          TEXT        NOT NULL CHECK (length(phone) BETWEEN 7 AND 20),
    province       TEXT        NOT NULL CHECK (length(province) BETWEEN 1 AND 30),
    city           TEXT        NOT NULL CHECK (length(city) BETWEEN 1 AND 30),
    district       TEXT        NOT NULL CHECK (length(district) BETWEEN 1 AND 30),
    detail         TEXT        NOT NULL CHECK (length(detail) BETWEEN 1 AND 120),
    postal_code    TEXT                 CHECK (postal_code IS NULL OR length(postal_code) <= 10),
    is_default     BOOLEAN     NOT NULL DEFAULT false,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. favorites：收藏
CREATE TABLE favorites (
    user_id     BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    product_id  BIGINT      NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, product_id)
);

-- 9. cart_items：购物车项
CREATE TABLE cart_items (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    sku_id      BIGINT      NOT NULL REFERENCES product_skus (id) ON DELETE CASCADE,
    quantity    INTEGER     NOT NULL CHECK (quantity BETWEEN 1 AND 99),
    selected    BOOLEAN     NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_cart_user_sku UNIQUE (user_id, sku_id)
);

-- 10. orders：订单主表
CREATE TABLE orders (
    id                    BIGSERIAL PRIMARY KEY,
    order_no              TEXT        NOT NULL UNIQUE CHECK (length(order_no) BETWEEN 16 AND 32),
    user_id               BIGINT      NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    status                TEXT        NOT NULL DEFAULT 'pending_payment'
                                      CHECK (status IN ('pending_payment', 'paid', 'shipped',
                                                        'completed', 'cancelled', 'refunded')),
    goods_amount          BIGINT     NOT NULL DEFAULT 0 CHECK (goods_amount >= 0),
    shipping_fee          BIGINT     NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
    payable_amount        BIGINT     NOT NULL DEFAULT 0 CHECK (payable_amount >= 0),
    paid_amount           BIGINT     NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    payment_method        TEXT                 CHECK (payment_method IS NULL OR length(payment_method) <= 20),
    receiver_name         TEXT        NOT NULL CHECK (length(receiver_name) BETWEEN 1 AND 30),
    receiver_phone        TEXT        NOT NULL CHECK (length(receiver_phone) BETWEEN 7 AND 20),
    receiver_province     TEXT        NOT NULL CHECK (length(receiver_province) BETWEEN 1 AND 30),
    receiver_city         TEXT        NOT NULL CHECK (length(receiver_city) BETWEEN 1 AND 30),
    receiver_district     TEXT        NOT NULL CHECK (length(receiver_district) BETWEEN 1 AND 30),
    receiver_detail       TEXT        NOT NULL CHECK (length(receiver_detail) BETWEEN 1 AND 120),
    buyer_note            TEXT                 CHECK (buyer_note IS NULL OR length(buyer_note) <= 200),
    admin_note            TEXT                 CHECK (admin_note IS NULL OR length(admin_note) <= 500),
    tracking_company      TEXT                 CHECK (tracking_company IS NULL OR length(tracking_company) <= 30),
    tracking_no           TEXT                 CHECK (tracking_no IS NULL OR length(tracking_no) <= 40),
    cancel_reason         TEXT                 CHECK (cancel_reason IS NULL OR length(cancel_reason) <= 200),
    cancelled_by          TEXT                 CHECK (cancelled_by IS NULL OR cancelled_by IN ('user', 'admin', 'system')),
    cancelled_at          TIMESTAMPTZ,
    client_token          TEXT                 CHECK (client_token IS NULL OR length(client_token) <= 64),
    expire_at             TIMESTAMPTZ NOT NULL,
    paid_at               TIMESTAMPTZ,
    shipped_at            TIMESTAMPTZ,
    completed_at          TIMESTAMPTZ,
    refund_status         TEXT        NOT NULL DEFAULT 'none'
                                      CHECK (refund_status IN ('none', 'requested', 'rejected', 'completed')),
    refund_reason         TEXT                 CHECK (refund_reason IS NULL OR length(refund_reason) <= 200),
    refund_requested_at   TIMESTAMPTZ,
    refund_reviewed_at    TIMESTAMPTZ,
    refund_reject_reason  TEXT                 CHECK (refund_reject_reason IS NULL OR length(refund_reject_reason) <= 200),
    refund_amount         BIGINT     NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
    refunded_at           TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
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

-- 11. order_items：订单明细（快照）
CREATE TABLE order_items (
    id                 BIGSERIAL PRIMARY KEY,
    order_id           BIGINT      NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    product_id         BIGINT      NOT NULL,
    sku_id             BIGINT      NOT NULL,
    title              TEXT        NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
    product_type       TEXT        NOT NULL CHECK (product_type IN ('doujin', 'official')),
    sale_mode          TEXT        NOT NULL CHECK (sale_mode IN ('in_stock', 'presale')),
    specs_text         TEXT        NOT NULL DEFAULT '' CHECK (length(specs_text) <= 120),
    spec_values_json   JSONB       NOT NULL DEFAULT '{}'::jsonb
                                   CHECK (jsonb_typeof(spec_values_json) = 'object'),
    image_url          TEXT                 CHECK (image_url IS NULL OR length(image_url) <= 500),
    unit_price         BIGINT     NOT NULL CHECK (unit_price BETWEEN 1 AND 9999999),
    quantity           INTEGER     NOT NULL CHECK (quantity BETWEEN 1 AND 99),
    subtotal           BIGINT     NOT NULL CHECK (subtotal > 0),
    estimated_ship_at  DATE,
    stock_deducted     BOOLEAN     NOT NULL DEFAULT true,
    restocked          BOOLEAN     NOT NULL DEFAULT false,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_order_items_sku_product FOREIGN KEY (sku_id, product_id)
        REFERENCES product_skus (id, product_id) ON DELETE RESTRICT,
    CONSTRAINT ck_order_items_subtotal CHECK (subtotal = unit_price * quantity),
    CONSTRAINT ck_order_items_restock CHECK (NOT restocked OR stock_deducted)
);

-- 12. payments：支付单
CREATE TABLE payments (
    id              BIGSERIAL PRIMARY KEY,
    payment_no      TEXT        NOT NULL UNIQUE CHECK (length(payment_no) BETWEEN 16 AND 40),
    order_id        BIGINT      NOT NULL,
    user_id         BIGINT      NOT NULL,
    amount          BIGINT     NOT NULL CHECK (amount > 0),
    method          TEXT        NOT NULL DEFAULT 'mock' CHECK (length(method) BETWEEN 1 AND 20),
    status          TEXT        NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'success', 'failed', 'refunded')),
    transaction_id  TEXT                 CHECK (transaction_id IS NULL OR length(transaction_id) <= 64),
    paid_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_payments_order_user FOREIGN KEY (order_id, user_id)
        REFERENCES orders (id, user_id) ON DELETE RESTRICT,
    CONSTRAINT ck_payments_paid_at CHECK (
        (status IN ('success', 'refunded') AND paid_at IS NOT NULL)
        OR (status IN ('pending', 'failed') AND paid_at IS NULL)
    )
);

-- 13. inventory_logs：库存流水
CREATE TABLE inventory_logs (
    id           BIGSERIAL PRIMARY KEY,
    sku_id       BIGINT      NOT NULL,
    product_id   BIGINT      NOT NULL,
    order_id     BIGINT               REFERENCES orders (id) ON DELETE RESTRICT,
    type         TEXT        NOT NULL
                             CHECK (type IN ('order_deduct', 'order_release', 'refund_restock', 'admin_adjust')),
    delta        INTEGER     NOT NULL CHECK (delta <> 0),
    stock_after  INTEGER     NOT NULL CHECK (stock_after >= 0),
    operator_id  BIGINT               REFERENCES users (id) ON DELETE RESTRICT,
    note         TEXT                 CHECK (note IS NULL OR length(note) <= 200),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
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

-- 14. banners：首页轮播
CREATE TABLE banners (
    id          BIGSERIAL PRIMARY KEY,
    title       TEXT        NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
    eyebrow     TEXT                 CHECK (eyebrow IS NULL OR length(eyebrow) <= 40),
    sub_copy    TEXT                 CHECK (sub_copy IS NULL OR length(sub_copy) <= 80),
    theme       TEXT        NOT NULL DEFAULT 'A' CHECK (theme IN ('A', 'B', 'C')),
    link_type   TEXT        NOT NULL DEFAULT 'page'
                            CHECK (link_type IN ('product', 'category', 'presale', 'page', 'external')),
    link_url    TEXT        NOT NULL CHECK (length(link_url) BETWEEN 1 AND 200),
    sort_order  INTEGER     NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 9999),
    start_at    TIMESTAMPTZ,
    end_at      TIMESTAMPTZ,
    is_active   BOOLEAN     NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_banners_window CHECK (start_at IS NULL OR end_at IS NULL OR end_at > start_at),
    CONSTRAINT ck_banners_link CHECK (
        (link_type = 'external' AND link_url LIKE 'https://%')
        OR (link_type <> 'external' AND link_url LIKE '/%')
    )
);

-- 15. announcements：商城公告
CREATE TABLE announcements (
    id            BIGSERIAL PRIMARY KEY,
    title         TEXT        NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
    content       TEXT        NOT NULL CHECK (length(content) BETWEEN 1 AND 5000),
    is_pinned     BOOLEAN     NOT NULL DEFAULT false,
    is_active     BOOLEAN     NOT NULL DEFAULT true,
    published_at  TIMESTAMPTZ NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 16. site_settings：站点设置
CREATE TABLE site_settings (
    "key"       TEXT PRIMARY KEY CHECK (length("key") BETWEEN 1 AND 64),
    value_json  JSONB       NOT NULL,
    updated_by  BIGINT               REFERENCES users (id) ON DELETE SET NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 17. admin_audit_logs：后台操作日志
CREATE TABLE admin_audit_logs (
    id              BIGSERIAL PRIMARY KEY,
    admin_id        BIGINT               REFERENCES users (id) ON DELETE SET NULL,
    admin_username  TEXT        NOT NULL CHECK (length(admin_username) BETWEEN 3 AND 20),
    action          TEXT        NOT NULL CHECK (length(action) BETWEEN 1 AND 50),
    target_type     TEXT        NOT NULL CHECK (length(target_type) BETWEEN 1 AND 30),
    target_id       TEXT        NOT NULL CHECK (length(target_id) BETWEEN 1 AND 64),
    detail_json     JSONB       NOT NULL DEFAULT '{}'::jsonb
                                CHECK (jsonb_typeof(detail_json) = 'object'),
    ip              TEXT                 CHECK (ip IS NULL OR length(ip) <= 45),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 索引（与 SQLite 版一一对应，共 51 个显式索引；cart_items 的唯一性由表级 UNIQUE 约束提供）
-- ============================================================================

CREATE UNIQUE INDEX uk_users_email    ON users (email)    WHERE email IS NOT NULL;
CREATE UNIQUE INDEX uk_users_username ON users (username) WHERE username IS NOT NULL;
CREATE INDEX idx_users_role_status ON users (role, status, id);

CREATE UNIQUE INDEX uk_categories_root_name  ON categories (name)            WHERE parent_id IS NULL;
CREATE UNIQUE INDEX uk_categories_child_name ON categories (parent_id, name) WHERE parent_id IS NOT NULL;
CREATE INDEX idx_categories_parent ON categories (parent_id, sort_order, id);

CREATE INDEX idx_products_category_default ON products (status, category_id, sort_weight DESC, published_at DESC, id DESC);
CREATE INDEX idx_products_latest           ON products (status, published_at DESC, id DESC);
CREATE INDEX idx_products_price_min        ON products (status, price_min, id);
CREATE INDEX idx_products_price_max        ON products (status, price_max DESC, id DESC);
CREATE INDEX idx_products_sales            ON products (status, sales_count DESC, id DESC);
CREATE INDEX idx_products_presale          ON products (status, sale_mode, presale_end_at);
CREATE INDEX idx_products_featured         ON products (status, is_featured, sort_weight DESC, published_at DESC);
CREATE INDEX idx_products_admin_updated    ON products (updated_at DESC, id DESC);

CREATE INDEX idx_product_images_product ON product_images (product_id, sort_order, id);
CREATE INDEX idx_product_specs_product  ON product_specs (product_id, sort_order, id);
CREATE UNIQUE INDEX uk_skus_active_specs ON product_skus (product_id, specs_text) WHERE is_active;
CREATE INDEX idx_skus_product ON product_skus (product_id, is_active, sort_order, id);
CREATE INDEX idx_skus_code    ON product_skus (sku_code) WHERE sku_code IS NOT NULL;
CREATE INDEX idx_skus_low_stock ON product_skus (stock) WHERE is_active AND NOT unlimited_stock;

CREATE UNIQUE INDEX uk_addresses_default ON addresses (user_id) WHERE is_default;
CREATE INDEX idx_addresses_user ON addresses (user_id, id);
CREATE INDEX idx_favorites_user_created ON favorites (user_id, created_at DESC, product_id);
CREATE INDEX idx_favorites_product      ON favorites (product_id);
CREATE INDEX idx_cart_sku ON cart_items (sku_id);

CREATE UNIQUE INDEX uk_orders_user_client_token ON orders (user_id, client_token) WHERE client_token IS NOT NULL;
CREATE INDEX idx_orders_user_created    ON orders (user_id, created_at DESC, id DESC);
CREATE INDEX idx_orders_status_expire   ON orders (status, expire_at);
CREATE INDEX idx_orders_created         ON orders (created_at DESC, id DESC);
CREATE INDEX idx_orders_status_created  ON orders (status, created_at DESC, id DESC);
CREATE INDEX idx_orders_refund_status   ON orders (refund_status, created_at DESC);
CREATE INDEX idx_orders_refund_pending  ON orders (refund_requested_at) WHERE refund_status = 'requested';
CREATE INDEX idx_orders_paid_at         ON orders (paid_at) WHERE paid_at IS NOT NULL;
CREATE INDEX idx_orders_user_status     ON orders (user_id, status, created_at DESC);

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

CREATE INDEX idx_banners_active_sort ON banners (is_active, sort_order, id);
CREATE INDEX idx_banners_window      ON banners (is_active, start_at, end_at);
CREATE INDEX idx_announcements_feed  ON announcements (is_active, is_pinned DESC, published_at DESC, id DESC);
CREATE INDEX idx_audit_created ON admin_audit_logs (created_at DESC, id DESC);
CREATE INDEX idx_audit_admin   ON admin_audit_logs (admin_id, created_at DESC);
CREATE INDEX idx_audit_action  ON admin_audit_logs (action, created_at DESC);
CREATE INDEX idx_audit_target  ON admin_audit_logs (target_type, target_id, created_at DESC);

COMMIT;
