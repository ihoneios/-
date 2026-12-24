# 次元小铺（acg-mall）数据模型 / ER 说明

| 项目 | 内容 |
|---|---|
| 文档版本 | v2.0（2026-12-23，替代 v1.0；**旧版**：2026-12-24 阶段七审校标注，已被数据库设计文档 v3.0 取代） |
| 数据库 | PostgreSQL 16（开发 / 测试环境可用 SQLite） |
| ORM / 迁移 | SQLAlchemy 2.x + Alembic |
| 关联文档 | [PRD](./PRD.md) · [接口清单](./API.md) · [页面清单](./PAGES.md) |

> ⚠️ **旧版说明与阶段七审校结论（2026-12-24）**：本文件是 v2.0 时期的模型说明，**正文（含 ER 图与字段表）仅作历史对照，不再作为编码口径**。当前实现的唯一依据是《[动漫周边商城数据库设计文档](./动漫周边商城数据库设计文档.md)》v3.0 与 `docs/sql/schema_sqlite.sql`（实际运行库已对齐：**17 表 / 19 外键含 3 复合 / 51 显式索引 / 6 UNIQUE / 143 CHECK / 1 生成列**），并由 `backend/tests/test_schema_structure.py` 逐项锁定、`docs/sql/verify_sqlite.py` 139/139 校验。阶段七按实施方案 §5 口径完成审校，**v2.0 → v3.0 修订摘要**如下：
>
> | # | v2.0（本文件正文） | v3.0 实现口径 |
> |---|---|---|
> | 1 | 22 张表；`admin_users` 独立管理员表 | **17 张表**：删除 `admin_users`，管理员并入 `users`（`role IN ('operator','super_admin')` + `username`，部分唯一索引） |
> | 2 | `ips / characters / tags / product_tags` 及商品 `ip_id / character_id` | **全部删除**（含相关接口 U10/U11、A11–A21 与后台 IP/标签页）；商品新增 `studio_name / product_type / sale_mode / presale_end_at / estimated_ship_at / stock_total / has_unlimited_stock / sort_weight / is_featured` 等字段 |
> | 3 | `skus`、`product_favorites` 表名 | 重命名为 **`product_skus`、`favorites`**（接口字段名 `sku_id` / `product_id` / `is_favorited` 保持不变） |
> | 4 | `categories` 一级平铺（`parent_id` 恒为 `NULL`） | **两级分类**：`level` 为生成列（1/2，只读）；商品只挂叶子分类；一级分类筛选展开子级 |
> | 5 | `banners.image_url` | 移除图片列，改 `eyebrow / sub_copy / theme(A/B/C) / link_type(page/product/category/presale/external) / link_url`；同时生效 ≤5、总数 ≤10 |
> | 6 | 库存流水 `operator_admin_id` | 改为 `operator_id`（指向 `users.id`），非 `admin_adjust` 流水强制 `order_id` 非空且 `operator_id` 为空；`inventory_logs` 为 append-only，SKU 库存可由「基线 + Σdelta」复算 |
> | 7 | `admin_audit_logs.admin_id` 指向 `admin_users` | 指向 `users.id`；写操作均落审计（`order.ship` / `order.refund_approve` 等 7 类动作） |
> | 8 | 约束密度 | 19 外键（含 3 条复合外键：`order_items(sku_id, product_id)`、`payments(order_id, user_id)` 等）、6 个 UNIQUE、143 个 CHECK、1 个生成列、51 个显式索引（另有 8 个自动索引） |
>
> 对账口径（§5.6 一致性等式、§4.6 商品汇总 4 字段、§5.5 库存与流水、金额等式 1–6、销量/库存复算）已在阶段七用真实联调数据全量验证通过，详见 `docs/阶段报告/阶段七-联调与验收.md`；各阶段差异回写另见 `docs/动漫周边商城开发技术文档.md` §0.3。

> 通用约定：主键统一 `BIGSERIAL`；所有表带 `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`（下文不再重复，除纯关联表外），可变表带 `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`（由 ORM 自动维护）；金额字段统一为**整数分**，列名不带 `_cents` 后缀，以注释标明；枚举用 `VARCHAR + CHECK` 约束（便于迁移与可读性）。

**v2.0 变更摘要**（相对 v1.0）：① 新增 `product_favorites`（商品收藏）；② `products` 新增 `presale_end_at`（预售截单时间）；③ `categories` 改为**一级平铺**，`parent_id` 保留且恒为 `NULL`；④ `ips / characters / tags` 及 `products.ip_id / character_id` 作为扩展字段保留，前台不展示；⑤ 订单状态枚举不变，仅对外文案调整（`shipped` →「待收货」，已退款归入「已取消」展示）；⑥ 站点设置新增 `shop.presale_notice`（键值表无结构变化）。其余表结构与 v1.0 一致。

---

## 1. 实体总览

```mermaid
erDiagram
    users ||--o{ addresses : "拥有"
    users ||--o{ cart_items : "加购"
    users ||--o{ orders : "下单"
    users ||--o{ payments : "支付"
    users ||--o{ product_favorites : "收藏"
    products ||--o{ product_favorites : "被收藏"

    categories ||--o{ products : "归类"
    ips ||--o{ characters : "包含"
    ips ||--o{ products : "所属作品"
    characters ||--o{ products : "主角色"

    products ||--o{ product_images : "图集"
    products ||--o{ product_specs : "规格维度"
    products ||--o{ skus : "SKU"
    products ||--o{ product_tags : "打标"
    tags ||--o{ product_tags : "关联"

    skus ||--o{ cart_items : "被加购"
    skus ||--o{ order_items : "被购买"
    skus ||--o{ inventory_logs : "库存流水"
    orders ||--|{ order_items : "包含"
    orders ||--o{ payments : "支付单"
    orders ||--o{ inventory_logs : "关联"
```

实体清单（共 22 张）：

| 分组 | 表 | 说明 |
|---|---|---|
| 账户 | `users` / `admin_users` / `addresses` / `product_favorites` | 买家、后台管理员、收货地址、商品收藏 |
| 商品 | `categories` / `ips` / `characters` / `tags` / `products` / `product_images` / `product_tags` / `product_specs` / `skus` | 分类（一级平铺）、作品 / 角色 / 标签（扩展保留）、商品、图集、规格、SKU |
| 交易 | `cart_items` / `orders` / `order_items` / `payments` / `inventory_logs` | 购物车、订单、订单项、支付单、库存流水 |
| 运营 | `banners` / `announcements` / `site_settings` | 轮播、公告、站点配置 |
| 审计 | `admin_audit_logs` | 后台操作日志 |

---

## 2. 枚举字典

| 枚举 | 取值 | 含义 |
|---|---|---|
| `users.status` / `admin_users.status` | `active` / `disabled` | 启用 / 禁用 |
| `admin_users.role` | `super_admin` / `operator` | 超级管理员 / 运营 |
| `products.product_type` | `doujin` / `official` | 同人制品 / 原创周边 |
| `products.sale_mode` | `in_stock` / `presale` | 现货 / 预售 |
| `products.status` | `draft` / `on_sale` / `off_sale` | 草稿 / 在售 / 已下架 |
| `orders.status` | `pending_payment` / `paid` / `shipped` / `completed` / `cancelled` / `refunded` | 对外文案：待付款 / 待发货 / 待收货 / 已完成 / 已取消 / 已退款；前台「已取消」Tab 同时包含 `cancelled` 与 `refunded` |
| `orders.refund_status` | `none` / `requested` / `rejected` / `completed` | 无 / 申请中 / 已拒绝 / 已退款完成 |
| `orders.cancelled_by` | `user` / `admin` / `system` | 买家 / 运营 / 超时任务 |
| `payments.status` | `pending` / `success` / `failed` / `refunded` | 待支付 / 成功 / 失败 / 已退款 |
| `inventory_logs.type` | `order_deduct` / `order_release` / `refund_restock` / `admin_adjust` | 下单占库 / 关闭回补 / 退款回补 / 后台调整 |

---

## 3. 表结构明细

### 3.1 账户域

#### users（买家）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| email | VARCHAR(255) | NOT NULL, UNIQUE | 统一存小写 |
| password_hash | VARCHAR(255) | NOT NULL | bcrypt |
| nickname | VARCHAR(30) | NOT NULL | 默认取邮箱 @ 前部分，≤20 字符 |
| phone | VARCHAR(20) | NULL | 预留，本期不采集 |
| status | VARCHAR(10) | NOT NULL, DEFAULT 'active' | `active` / `disabled` |
| token_version | INT | NOT NULL, DEFAULT 0 | 修改密码时 +1，用于使旧令牌失效 |
| last_login_at | TIMESTAMPTZ | NULL | |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`uk_users_email(email)`。

#### admin_users（后台管理员）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| username | VARCHAR(20) | NOT NULL, UNIQUE | 4–20 位字母数字下划线 |
| password_hash | VARCHAR(255) | NOT NULL | |
| display_name | VARCHAR(30) | NOT NULL | 显示名 |
| role | VARCHAR(20) | NOT NULL | `super_admin` / `operator` |
| status | VARCHAR(10) | NOT NULL, DEFAULT 'active' | `active` / `disabled` |
| token_version | INT | NOT NULL, DEFAULT 0 | 修改 / 重置密码时 +1，旧令牌立即失效 |
| last_login_at | TIMESTAMPTZ | NULL | |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

#### addresses（收货地址）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| user_id | BIGINT | NOT NULL, FK → users.id ON DELETE CASCADE | |
| receiver_name | VARCHAR(30) | NOT NULL | 收货人 |
| phone | VARCHAR(20) | NOT NULL | 11 位手机号 |
| province | VARCHAR(30) | NOT NULL | 省 |
| city | VARCHAR(30) | NOT NULL | 市 |
| district | VARCHAR(30) | NOT NULL | 区 / 县 |
| detail | VARCHAR(120) | NOT NULL | 详细地址 |
| postal_code | VARCHAR(10) | NULL | 邮编 |
| is_default | BOOLEAN | NOT NULL, DEFAULT false | 每用户至多一条为 true（服务层保证） |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`idx_addresses_user(user_id)`。单用户上限 20 条（服务层校验）。

#### product_favorites（商品收藏，v2.0 新增）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| user_id | BIGINT | NOT NULL, FK → users.id ON DELETE CASCADE | |
| product_id | BIGINT | NOT NULL, FK → products.id ON DELETE CASCADE | |
| created_at | TIMESTAMPTZ | NOT NULL | 收藏时间，列表按此倒序 |

主键：`PK(user_id, product_id)`；索引 `idx_product_favorites_user(user_id, created_at)`（列表按 `created_at DESC` 查询）、`idx_product_favorites_product(product_id)`。
规则：仅登录用户可收藏；重复收藏幂等（`ON CONFLICT DO NOTHING` 或先查后插）；单用户最多 500 条（服务层校验，超限 `400 FAVORITE_LIMIT_EXCEEDED`）；商品下架 / 售罄 / 已截单不删除收藏记录；商品可被物理删除的仅「草稿」且不可被收藏，因此无悬空引用；`products` 删除时级联清理。

### 3.2 商品域

#### categories（分类，一级平铺）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| name | VARCHAR(30) | NOT NULL, UNIQUE | 名称唯一（重复返回 `CATEGORY_NAME_EXISTS`） |
| parent_id | BIGINT | NULL | **v2.0 起保留字段，恒为 NULL**；不再支持二级分类 / 分类树 |
| sort_order | INT | NOT NULL, DEFAULT 0 | 升序 |
| is_active | BOOLEAN | NOT NULL, DEFAULT true | |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`uk_categories_name(name)`。种子默认 5 个启用分类：同人本、徽章挂件、色纸立牌、毛绒玩偶、其他周边。被商品引用（含草稿 / 下架）时不可删除（`409 CATEGORY_HAS_PRODUCTS`）。

#### ips（作品 / IP）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| name | VARCHAR(60) | NOT NULL, UNIQUE | |
| cover_url | VARCHAR(500) | NULL | 封面图 |
| description | TEXT | NULL | 简介 |
| sort_order | INT | NOT NULL, DEFAULT 0 | |
| is_active | BOOLEAN | NOT NULL, DEFAULT true | |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

#### characters（角色）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| ip_id | BIGINT | NOT NULL, FK → ips.id ON DELETE RESTRICT | |
| name | VARCHAR(60) | NOT NULL | 同 IP 内唯一 |
| sort_order | INT | NOT NULL, DEFAULT 0 | |
| is_active | BOOLEAN | NOT NULL, DEFAULT true | |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`uk_characters_ip_name(ip_id, name)`。

#### tags（标签）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| name | VARCHAR(20) | NOT NULL, UNIQUE | |
| created_at | TIMESTAMPTZ | NOT NULL | |

> v2.0 说明：`ips` / `characters` / `tags` 及 `products.ip_id / character_id`、`product_tags` 作为扩展能力保留（后台「扩展功能」可维护），前台不再展示 IP / 角色 / 标签筛选与入口。

#### products（商品）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| title | VARCHAR(60) | NOT NULL | |
| subtitle | VARCHAR(100) | NULL | |
| product_type | VARCHAR(10) | NOT NULL | `doujin` / `official` |
| sale_mode | VARCHAR(10) | NOT NULL | `in_stock` / `presale` |
| status | VARCHAR(10) | NOT NULL, DEFAULT 'draft' | `draft` / `on_sale` / `off_sale` |
| category_id | BIGINT | NOT NULL, FK → categories.id ON DELETE RESTRICT | |
| ip_id | BIGINT | NULL, FK → ips.id ON DELETE SET NULL | |
| character_id | BIGINT | NULL, FK → characters.id ON DELETE SET NULL | 主角色，用于筛选 |
| studio_name | VARCHAR(50) | NULL | 社团 / 画师 |
| cover_url | VARCHAR(500) | NOT NULL | 封面图 |
| description | TEXT | NULL | Markdown，≤20000 字 |
| purchase_notice | TEXT | NULL | 购买须知，纯文本 ≤2000 字 |
| price_min | INT | NOT NULL, DEFAULT 0 | 启用 SKU 最低价（分），冗余字段，保存时重算 |
| price_max | INT | NOT NULL, DEFAULT 0 | 启用 SKU 最高价（分） |
| presale_end_at | TIMESTAMPTZ | NULL | **v2.0 新增**：预售截单时间（精确到分钟）；`sale_mode = presale` 时必填，且须晚于保存时刻；`in_stock` 时必须为 NULL |
| estimated_ship_at | DATE | NULL | 预售预计发货日期；`sale_mode = presale` 时必填，且不得早于 `presale_end_at` 所在自然日的次日 |
| max_per_user | INT | NULL | 预留限购字段，本期不校验、不展示 |
| sales_count | INT | NOT NULL, DEFAULT 0 | 销量（支付成功累加，退款通过回退，不低于 0） |
| view_count | INT | NOT NULL, DEFAULT 0 | 浏览量（访问详情 +1，可为空实现） |
| sort_weight | INT | NOT NULL, DEFAULT 0 | 综合排序权重，降序 |
| is_featured | BOOLEAN | NOT NULL, DEFAULT false | 首页推荐 |
| published_at | TIMESTAMPTZ | NULL | 首次上架时间 |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`idx_products_status_category(status, category_id)`、`idx_products_status_ip(status, ip_id)`（扩展保留）、`idx_products_status_sale(status, sale_mode)`、`idx_products_presale(status, sale_mode, presale_end_at)`、`idx_products_featured(is_featured) WHERE status = 'on_sale'`、`idx_products_published(published_at DESC)`。
说明：`presale_end_at` 与 `estimated_ship_at` 修改后，商品详情与后续新订单实时生效；历史订单项保存快照不受影响。**「已截单」为派生状态**：`sale_mode = 'presale' AND presale_end_at <= now()`，读取时判断，不落库、不修改 `status`、不依赖定时任务。首页热销与销量排序使用 `sales_count`；「新品现货」使用 `published_at >= now() - 30 天` 且 `sale_mode = 'in_stock'`。

#### product_images（商品图集）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| product_id | BIGINT | NOT NULL, FK → products.id ON DELETE CASCADE | |
| url | VARCHAR(500) | NOT NULL | 相对路径 `/uploads/...` |
| sort_order | INT | NOT NULL, DEFAULT 0 | 升序，首张为封面（同时冗余写入 `products.cover_url`） |
| created_at | TIMESTAMPTZ | NOT NULL | |

索引：`idx_product_images_product(product_id, sort_order)`。

#### product_tags（商品-标签）

| 字段 | 类型 | 约束 |
|---|---|---|
| product_id | BIGINT | NOT NULL, FK → products.id ON DELETE CASCADE |
| tag_id | BIGINT | NOT NULL, FK → tags.id ON DELETE CASCADE |

主键：`PK(product_id, tag_id)`；索引 `idx_product_tags_tag(tag_id)`。

#### product_specs（规格维度定义）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| product_id | BIGINT | NOT NULL, FK → products.id ON DELETE CASCADE | |
| name | VARCHAR(20) | NOT NULL | 维度名，如「角色」「款式」；同商品内唯一 |
| values | JSONB | NOT NULL | 有序字符串数组，如 `["星野","凛"]`，1–10 个 |
| sort_order | INT | NOT NULL, DEFAULT 0 | |

索引：`uk_product_specs_product_name(product_id, name)`。约束：每商品 0–2 个维度。

#### skus（最小可售单元）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| product_id | BIGINT | NOT NULL, FK → products.id ON DELETE CASCADE | |
| sku_code | VARCHAR(50) | NULL | 商家编码，选填 |
| spec_values | JSONB | NOT NULL, DEFAULT '{}' | 规格组合，键为维度名，如 `{"角色":"星野","款式":"吧唧"}`；无规格时为 `{}` |
| specs_text | VARCHAR(120) | NOT NULL, DEFAULT '' | 展示文案，如「星野 / 吧唧」，由服务层生成；无规格为空串 |
| price | INT | NOT NULL | 售价（分），1–9999999 |
| original_price | INT | NULL | 划线价（分），须 > price |
| stock | INT | NOT NULL, DEFAULT 0 | **可售库存**；`CHECK (stock >= 0)` |
| unlimited_stock | BOOLEAN | NOT NULL, DEFAULT false | 不限库存（预售常见）；为 true 时 stock 不参与校验与扣减 |
| image_url | VARCHAR(500) | NULL | SKU 图 |
| is_active | BOOLEAN | NOT NULL, DEFAULT true | 停用后前台不展示、不可售；被订单引用的旧 SKU 删除时改为停用 |
| sort_order | INT | NOT NULL, DEFAULT 0 | |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`idx_skus_product(product_id, is_active)`、`uk_skus_product_specs(product_id, specs_text)`（同一商品下规格文案不得重复）。
约束：每商品启用 SKU 数 ≤100。

### 3.3 交易域

#### cart_items（购物车项）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| user_id | BIGINT | NOT NULL, FK → users.id ON DELETE CASCADE | |
| sku_id | BIGINT | NOT NULL, FK → skus.id ON DELETE CASCADE | 商品 / SKU 被物理删除时同步删除（有订单引用的 SKU 不会被物理删除） |
| quantity | INT | NOT NULL, CHECK (quantity BETWEEN 1 AND 99) | |
| selected | BOOLEAN | NOT NULL, DEFAULT true | 结算勾选态，跨设备保留 |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`uk_cart_user_sku(user_id, sku_id)`。上限：单用户 200 条（服务层校验）。

#### orders（订单）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| order_no | VARCHAR(32) | NOT NULL, UNIQUE | `AC` + yyyyMMddHHmmss + 4 位随机数 |
| user_id | BIGINT | NOT NULL, FK → users.id ON DELETE RESTRICT | |
| status | VARCHAR(20) | NOT NULL | 见枚举 |
| goods_amount | INT | NOT NULL | 商品小计（分） |
| shipping_fee | INT | NOT NULL | 运费（分） |
| payable_amount | INT | NOT NULL | 应付 = goods_amount + shipping_fee |
| paid_amount | INT | NOT NULL, DEFAULT 0 | 实付（分）；支付成功时写入 |
| payment_method | VARCHAR(20) | NULL | 本期固定 `mock` |
| receiver_name | VARCHAR(30) | NOT NULL | 收货信息快照 |
| receiver_phone | VARCHAR(20) | NOT NULL | |
| receiver_province | VARCHAR(30) | NOT NULL | |
| receiver_city | VARCHAR(30) | NOT NULL | |
| receiver_district | VARCHAR(30) | NOT NULL | |
| receiver_detail | VARCHAR(120) | NOT NULL | |
| buyer_note | VARCHAR(200) | NULL | 买家备注 |
| admin_note | VARCHAR(500) | NULL | 运营内部备注（不对买家展示） |
| tracking_company | VARCHAR(30) | NULL | 快递公司 |
| tracking_no | VARCHAR(40) | NULL | 运单号 |
| cancel_reason | VARCHAR(200) | NULL | 取消 / 关闭原因 |
| cancelled_by | VARCHAR(10) | NULL | `user` / `admin` / `system` |
| client_token | VARCHAR(64) | NULL | 前端幂等令牌，`UNIQUE(user_id, client_token)` |
| expire_at | TIMESTAMPTZ | NOT NULL | 支付截止时间 = 创建时间 + `shop.order_timeout_minutes` |
| paid_at | TIMESTAMPTZ | NULL | |
| shipped_at | TIMESTAMPTZ | NULL | |
| completed_at | TIMESTAMPTZ | NULL | |
| cancelled_at | TIMESTAMPTZ | NULL | |
| refund_status | VARCHAR(12) | NOT NULL, DEFAULT 'none' | `none` / `requested` / `rejected` / `completed` |
| refund_reason | VARCHAR(200) | NULL | 买家申请原因 |
| refund_requested_at | TIMESTAMPTZ | NULL | |
| refund_reviewed_at | TIMESTAMPTZ | NULL | |
| refund_reject_reason | VARCHAR(200) | NULL | 拒绝原因 |
| refund_amount | INT | NOT NULL, DEFAULT 0 | 实际退回金额（分） |
| refunded_at | TIMESTAMPTZ | NULL | |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`uk_orders_order_no(order_no)`、`idx_orders_user_created(user_id, created_at DESC)`、`idx_orders_status_expire(status, expire_at)`、`idx_orders_refund(refund_status, refund_requested_at) WHERE refund_status = 'requested'`、`idx_orders_paid_at(paid_at)`、`uk_orders_user_client(user_id, client_token)`。
一致性约束（服务层 + 迁移中 CHECK 均可）：`payable_amount = goods_amount + shipping_fee`；`status = 'paid'` 时 `paid_at IS NOT NULL`。

#### order_items（订单项，下单时快照）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| order_id | BIGINT | NOT NULL, FK → orders.id ON DELETE CASCADE | |
| product_id | BIGINT | NOT NULL, FK → products.id ON DELETE RESTRICT | |
| sku_id | BIGINT | NOT NULL, FK → skus.id ON DELETE RESTRICT | |
| title | VARCHAR(60) | NOT NULL | 商品标题快照 |
| product_type | VARCHAR(10) | NOT NULL | 快照 |
| sale_mode | VARCHAR(10) | NOT NULL | 快照 |
| specs_text | VARCHAR(120) | NOT NULL, DEFAULT '' | 规格文案快照 |
| spec_values | JSONB | NOT NULL, DEFAULT '{}' | 规格组合快照 |
| image_url | VARCHAR(500) | NULL | 下单时 SKU 图 / 封面快照 |
| unit_price | INT | NOT NULL | 成交单价快照（分） |
| quantity | INT | NOT NULL, CHECK (quantity BETWEEN 1 AND 99) | |
| subtotal | INT | NOT NULL | `unit_price × quantity` |
| estimated_ship_at | DATE | NULL | 预售预计发货日快照 |
| stock_deducted | BOOLEAN | NOT NULL, DEFAULT true | 本项是否实际扣减了库存（不限库存 SKU 为 false） |
| restocked | BOOLEAN | NOT NULL, DEFAULT false | 是否已回补，防重复回补 |
| created_at | TIMESTAMPTZ | NOT NULL | |

索引：`idx_order_items_order(order_id)`、`idx_order_items_sku(sku_id)`、`idx_order_items_product(product_id)`。

#### payments（支付单）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| payment_no | VARCHAR(40) | NOT NULL, UNIQUE | `PAY` + yyyyMMddHHmmss + 6 位随机数 |
| order_id | BIGINT | NOT NULL, FK → orders.id ON DELETE RESTRICT | |
| user_id | BIGINT | NOT NULL, FK → users.id ON DELETE RESTRICT | |
| amount | INT | NOT NULL | 支付金额（分） |
| method | VARCHAR(20) | NOT NULL, DEFAULT 'mock' | 支付渠道，预留 `wechat` / `alipay` |
| status | VARCHAR(10) | NOT NULL, DEFAULT 'pending' | 见枚举 |
| transaction_id | VARCHAR(64) | NULL | 渠道流水号；模拟为 `MOCK` + 16 位数字 |
| paid_at | TIMESTAMPTZ | NULL | |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`idx_payments_order(order_id)`、`idx_payments_no(payment_no)`。业务约束：一个订单至多一条 `status = 'success'`（部分唯一索引 `WHERE status = 'success'`），后续再支付成功走新渠道不冲突的前提是改为「至多一条非退款成功单」；本期用部分唯一索引 `uk_payments_order_active ON payments(order_id) WHERE status IN ('success')` 保证只成功一次，退款时将原记录置 `refunded` 释放。

#### inventory_logs（库存流水）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| sku_id | BIGINT | NOT NULL, FK → skus.id ON DELETE RESTRICT | |
| product_id | BIGINT | NOT NULL, FK → products.id ON DELETE RESTRICT | 冗余，便于按商品筛选 |
| order_id | BIGINT | NULL, FK → orders.id ON DELETE SET NULL | 后台调整时为空 |
| type | VARCHAR(20) | NOT NULL | `order_deduct` / `order_release` / `refund_restock` / `admin_adjust` |
| delta | INT | NOT NULL | 正为增、负为减 |
| stock_after | INT | NOT NULL | 变动后可售库存 |
| operator_admin_id | BIGINT | NULL, FK → admin_users.id ON DELETE SET NULL | `admin_adjust` 时必填 |
| note | VARCHAR(200) | NULL | 调整原因 / 系统说明 |
| created_at | TIMESTAMPTZ | NOT NULL | |

索引：`idx_inventory_sku_created(sku_id, created_at DESC)`、`idx_inventory_order(order_id)`、`idx_inventory_type_created(type, created_at DESC)`。

### 3.4 运营域

#### banners（首页轮播）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| title | VARCHAR(40) | NOT NULL | 后台识别用，前台可作 alt |
| image_url | VARCHAR(500) | NOT NULL | |
| link_url | VARCHAR(500) | NULL | 站内路径（以 `/` 开头）或 `http(s)://` |
| sort_order | INT | NOT NULL, DEFAULT 0 | 升序 |
| is_active | BOOLEAN | NOT NULL, DEFAULT true | |
| start_at | TIMESTAMPTZ | NULL | 为空表示立即生效 |
| end_at | TIMESTAMPTZ | NULL | 为空表示长期有效 |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

#### announcements（公告）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| title | VARCHAR(60) | NOT NULL | |
| content | TEXT | NOT NULL | Markdown，≤20000 字 |
| is_pinned | BOOLEAN | NOT NULL, DEFAULT false | 置顶 |
| is_active | BOOLEAN | NOT NULL, DEFAULT true | |
| published_at | TIMESTAMPTZ | NOT NULL | 前台仅展示 `published_at <= now()` 的启用项 |
| created_at / updated_at | TIMESTAMPTZ | NOT NULL | |

索引：`idx_announcements_pub(is_active, is_pinned DESC, published_at DESC)`。

#### site_settings（站点配置，键值表）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| key | VARCHAR(64) | PK | 如 `shop.shipping_fee` |
| value | JSONB | NOT NULL | 带类型的值 |
| updated_by | BIGINT | NULL, FK → admin_users.id ON DELETE SET NULL | |
| updated_at | TIMESTAMPTZ | NOT NULL | |

配置键与默认值见 PRD §6.13 FR-A17（v2.0 共 10 个键，含 `shop.presale_notice` 预售说明）；种子脚本写入全部默认键。

### 3.5 审计域

#### admin_audit_logs（后台操作日志）

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| id | BIGSERIAL | PK | |
| admin_id | BIGINT | NULL, FK → admin_users.id ON DELETE SET NULL | 账号删除后保留日志 |
| admin_username | VARCHAR(20) | NOT NULL | 用户名快照 |
| action | VARCHAR(50) | NOT NULL | 动作编码，如 `product.create`、`order.refund_approve` |
| target_type | VARCHAR(30) | NOT NULL | 对象类型，如 `product`、`order`、`sku` |
| target_id | VARCHAR(64) | NOT NULL | 对象 ID 或编号（订单号） |
| detail | JSONB | NOT NULL, DEFAULT '{}' | 变更摘要，如 `{"from":"paid","to":"shipped"}`；禁止写入密码 |
| ip | VARCHAR(45) | NULL | 请求来源 IP |
| created_at | TIMESTAMPTZ | NOT NULL | |

索引：`idx_audit_created(created_at DESC)`、`idx_audit_admin(admin_id, created_at DESC)`、`idx_audit_action(action, created_at DESC)`。

**动作编码清单**：`auth.login`、`auth.password_change`、`product.create`、`product.update`、`product.status`、`product.delete`、`sku.stock_adjust`、`category.create/update/delete`、`ip.create/update/delete`、`character.create/update/delete`、`tag.create/update/delete`、`order.ship`、`order.refund_approve`、`order.refund_reject`、`order.close`、`order.complete`、`order.note`、`banner.create/update/delete`、`announcement.create/update/delete`、`settings.update`、`customer.status`、`admin_account.create/update/password/delete`、`upload.image`（可选不记）。

---

## 4. 关键数据流与并发设计

### 4.1 提交订单（单事务）

```
BEGIN
  1. 幂等检查：SELECT * FROM orders WHERE user_id=? AND client_token=?  → 存在则直接返回该订单
  2. 校验地址属于当前用户；校验 SKU 存在、is_active、所属商品 status='on_sale'；
     若商品 sale_mode='presale' 且 presale_end_at <= now() → 抛 PRESALE_ENDED（回滚）；
     数量 1–99；明细 ≤50
  3. 按 sku_id 升序对每个 SKU 执行条件扣减：
       UPDATE skus SET stock = stock - :q
       WHERE id = :sku_id AND is_active = true AND product_id IN (在售商品)
         AND (unlimited_stock = true OR stock >= :q)
     受影响行数 = 0 → 抛 SKU_OUT_OF_STOCK（回滚）
     unlimited_stock = true 时执行 UPDATE skus SET stock = stock WHERE id = :sku_id（仍校验 is_active）
     每项写 inventory_logs(type=order_deduct, delta=-q, stock_after=变更后值)
  4. 计算金额：goods_amount = Σ(price×qty)；shipping_fee 按设置；payable = goods + shipping
  5. INSERT orders(status='pending_payment', expire_at=now()+timeout, ...) 与 order_items(快照)
  6. 更新 products.sales_count？否，支付成功时才累加
  7. 删除本次已下单的 cart_items
COMMIT
```

并发安全要点：避免「先 SELECT stock 再 UPDATE」；两步之间存在竞态。条件 `UPDATE ... WHERE stock >= :q` 依赖行锁保证原子性；若同一事务中涉及多个 SKU，统一按 `sku_id` 升序更新避免互相等待。

### 4.2 支付（模拟）

```
BEGIN
  SELECT * FROM orders WHERE order_no=? FOR UPDATE
  校验归属；若 status='pending_payment' 且 now() > expire_at → 关闭订单 + 回补（同 4.3）后返回 ORDER_EXPIRED
  若 status != 'pending_payment' → 已支付返回 ORDER_ALREADY_PAID，其余 ORDER_STATUS_NOT_ALLOWED
  INSERT payments(status='success', transaction_id='MOCK...', paid_at=now())
  UPDATE orders SET status='paid', paid_at=now(), paid_amount=payable_amount, payment_method='mock'
  对每个 order_item：UPDATE products SET sales_count = sales_count + qty
COMMIT
```
部分唯一索引 `uk_payments_order_active` 保证并发下同一订单只会有一条成功支付单；订单行锁使并发请求串行化，后到者看到 `paid` 返回 `ORDER_ALREADY_PAID`。

### 4.3 关闭未支付订单 / 回补（用户取消、超时任务、运营关闭共用）

```
BEGIN
  SELECT * FROM orders WHERE id=? FOR UPDATE
  仅 status='pending_payment' 可关闭；置 status='cancelled', cancelled_by, cancel_reason, cancelled_at
  FOR each order_item WHERE stock_deducted = true AND restocked = false:
      UPDATE skus SET stock = stock + quantity WHERE id = sku_id
      UPDATE order_items SET restocked = true WHERE id = item.id
      INSERT inventory_logs(type= 'order_release' 或 refund_restock, delta=+qty, stock_after=...)
COMMIT
```
超时任务每轮按 `id` 升序取过期订单，逐单独立事务处理；单笔失败只记日志不阻塞其他订单。

### 4.4 退款审核通过

```
BEGIN
  SELECT * FROM orders WHERE id=? FOR UPDATE
  校验 status='paid' AND refund_status='requested'
  UPDATE orders SET status='refunded', refund_status='completed', refund_amount=payable_amount,
         refund_reviewed_at=now(), refunded_at=now()
  UPDATE payments SET status='refunded' WHERE order_id=? AND status='success'
  IF restock: 回补（同 4.3 的循环，type=refund_restock）
  UPDATE products SET sales_count = GREATEST(sales_count - qty, 0)（按订单项数量汇总）
COMMIT
```

### 4.5 销量与冗余字段

- `products.sales_count`：支付成功 `+quantity`；退款通过 `-quantity`（不低于 0）；取消 / 超时不影响。
- `products.price_min / price_max`：商品保存时由启用 SKU 重算；SKU 库存调整不触发重算。
- `products.cover_url`：保存商品时取图集第一张（或显式指定封面位）。

### 4.6 预售截单判定（读时派生）

- 判定：`presale_ended = (sale_mode == 'presale' and presale_end_at is not null and presale_end_at <= now())`；不落库、不改 `status`、不需要定时任务。
- 应用位置：① 商品卡 / 详情返回 `presale_ended` 字段；② 加购（U18）校验 → `409 PRESALE_ENDED`，合并（U22）记入 `skipped.reason = presale_ended`；③ 购物车项 `valid = false, invalid_reason = presale_ended`，不参与试算合计；④ 预览 / 提交订单（U28 / U29）校验 → `409 PRESALE_ENDED`；⑤ 首页预售入口与预售专区「预售中」：`sale_mode = 'presale' AND status = 'on_sale' AND presale_end_at > now()`；⑥ 预售专区「新品现货」：`sale_mode = 'in_stock' AND status = 'on_sale' AND published_at >= now() - 30 天`。
- 截单不影响已创建订单：支付仅校验 `status = 'pending_payment' AND now() <= expire_at`，不因截单提前关闭。
- 运营把 `presale_end_at` 改为未来时间即恢复可购买（无需改状态）。

### 4.7 收藏（幂等）

```
BEGIN
  校验商品存在且 status='on_sale'（否则 404 PRODUCT_NOT_FOUND）；当前收藏数 < 500（否则 FAVORITE_LIMIT_EXCEEDED）
  INSERT INTO product_favorites(user_id, product_id, created_at) VALUES (?, ?, now())
  ON CONFLICT (user_id, product_id) DO NOTHING;          -- 重复收藏幂等
COMMIT
-- 取消收藏：DELETE FROM product_favorites WHERE user_id=? AND product_id=?（不存在也返回 204）
-- 列表：JOIN products，按 created_at DESC 分页，返回 ProductCard + favored_at + 当前状态（在售 / 已下架 / 售罄 / 已截单）
```

> 订单项快照补充：`order_items.estimated_ship_at` 保留；截单时间不进入订单快照（订单创建即代表截单前已下单）。

---

## 5. 快照与引用策略

| 场景 | 策略 |
|---|---|
| 订单收货信息 | 下单时复制到 `orders.receiver_*`，不引用 `addresses` |
| 订单商品信息 | 下单时复制标题 / 规格 / 图片 / 单价 / 类型 / 预售日期到 `order_items`，之后商品改价改名不影响 |
| 删除商品 | 仅 `draft` 且无订单项引用时物理删除；其余情况只能下架 |
| 删除 SKU | 保存商品时被移除的 SKU：无订单项引用→物理删除；有引用→`is_active=false` |
| 删除分类 / IP / 角色 | 被引用时 RESTRICT 拒绝，并返回明确错误码 |
| 删除标签 | 允许，级联解除 `product_tags` 关联 |
| 收藏商品 | 收藏记录不保存商品快照，读取时 JOIN `products` 实时展示标题 / 价格 / 状态；商品下架不删除收藏 |
| 删除用户 | 本期不提供；仅停用 |
| 删除管理员账号 | 不物理删除；改为禁用（保留日志与操作人可追溯） |

---

## 6. 附：建议的 SQLAlchemy 模型清单

| 文件 | 模型 |
|---|---|
| `app/models/user.py` | `User`、`Address`、`ProductFavorite`（v2.0 新增） |
| `app/models/admin.py` | `AdminUser`、`AdminAuditLog` |
| `app/models/catalog.py` | `Category`、`Ip`、`Character`、`Tag`、`Product`、`ProductImage`、`ProductTag`、`ProductSpec`、`Sku` |
| `app/models/trade.py` | `CartItem`、`Order`、`OrderItem`、`Payment`、`InventoryLog` |
| `app/models/content.py` | `Banner`、`Announcement`、`SiteSetting` |

所有枚举以 Python `str, Enum` 定义并映射为数据库 `VARCHAR + CHECK`，接口层直接输出枚举值字符串。
