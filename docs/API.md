# 次元小铺（acg-mall）接口清单（API v1）

| 项目 | 内容 |
|---|---|
| 文档版本 | v2.1（2026-12-24，阶段七验收审校：正文保留 v2.0 契约，v3.0 实现差异以顶部「实现状态 / 阶段回写」为准；接口前缀仍为 `/api/v1`） |
| Base URL | `/api/v1`（本地开发 `http://localhost:8000/api/v1`） |
| 风格 | REST + JSON；UTF-8；请求 / 响应 `Content-Type: application/json`（上传接口为 `multipart/form-data`） |
| 关联文档 | [PRD](./PRD.md) · [数据模型](./DATA_MODEL.md) · [页面清单](./PAGES.md) |

> **实现状态（2026-12-24，阶段四完成）**：按数据库 v3.0 口径，已实现并冻结 **U01–U09、U12–U39、A01–A10、A22–A59**（全部业务接口，共 69 个 OpenAPI path）；阶段五已完成前台页面、阶段六已完成后台页面（Ant Design v5 迁移）、阶段七已完成联调与验收（2026-12-24，见下方「阶段七回写」）。详见 `docs/阶段报告/阶段一-数据库与后端骨架.md`、`阶段二-鉴权.md`、`阶段三-商品分类与上传接口.md`、`阶段四-购物车地址与订单.md`。
>
> **前台页面实现回写（2026-12-24，阶段五完成）**：前台 S01–S14 共 14 个页面已按 `prototype/storefront.html`、UI/UX 规范 v1.1 与本文 v3.0 契约重做并接入 U01–U09、U12–U39 全部前台接口（后端 69 个 path 未改动）。前台路由：移除 `/announcements`、`/announcements/:id`、`/about`，新增 `/presale`、`/account/favorites`；登录/注册为顶层全屏页；列表参数统一为 `?category=&q=&sort=&page=`，结算支持 `?mode=buy&sku_id=&qty=`，订单列表 `?status=&page=`。详情与验收见 `docs/阶段报告/阶段五-前台页面.md`。
>
> **后台页面实现回写（2026-12-24，阶段六完成）**：后台 15 个页面已按 `prototype/admin.html` 与 Ant Design v5 重写并接入全部后台接口（A01–A10、A22–A59，后端 69 个 path 未改动）：`antd@5` + `@ant-design/icons@5` + `ConfigProvider zhCN`（主色 `#1677ff`）+ `.admin-root` 隔离；`AdminLayout` 改为 AntD Layout/Menu（208px `#001529` 侧栏、≤860px 收为 64px、56px 白顶栏）；覆盖 A01 登录、A02 看板、A03 分类、A04/A05 商品（规格 SKU 编辑与上架校验）、A06/A07 订单（发货 / 退款审核 / 关闭 / 完成）、A08 用户与管理员账号（管理员 Tab 仅超管）、A09 轮播，以及库存流水、公告管理、站点设置（超管可写、运营只读）、操作日志（超管）；已删除 v2 遗留的 IP / 标签页与菜单、旧 `AdminUI` 与 `src/types/admin.ts`。前端 `typecheck` 0 错、`build` 通过，无头 Chrome 走查 28/28 通过（超管 / 运营权限矩阵：运营访问管理员账号与操作日志 403）。详情与验收见 `docs/阶段报告/阶段六-后台页面.md`。
>
> **联调验收回写（2026-12-24，阶段七完成）**：前后端联调与验收已全部通过——后端 `pytest` 75 项全绿、`docs/sql/verify_sqlite.py` 139/139、迁移脚本在备份库复跑通过、OpenAPI 实测 69 个 path 与本文已实现清单一致；在副本库上完成 API 全链路 **108/108** 项断言（注册/登录/改密/令牌刷新、浏览检索与预售、收藏、游客购物车合并、地址、预览、下单幂等、模拟支付、发货、确认收货、退款通过〔回补与不回补库存〕、退款拒绝、买家取消、后台关闭、超时自动关单、手工调库存、看板与列表筛选、运营越权 403、登录限流 429、审计），数据对账（§4.6 汇总漂移 / §5.5 库存与流水 / §5.6 对账 SQL / 金额等式 1–6 / 库存与销量复算）全部 0 行异常；浏览器 UI 走查 22/23（1 项为脚本选择器误判，已复核截图与 DOM）、页面截图走查 53/53（桌面 1440、移动 390、后台 1024/800 均无横向溢出、0 控制台错误）。记录见 `docs/阶段报告/阶段七-联调与验收.md`。
>
> **正文旧口径提示（阶段七审校）**：本文正文仍为 v2.0 时编写，以下内容**不再适用**：§4 中的 `GET /ips`（U10）、`GET /tags`（U11）与后台 `A11–A21`（IP / 角色 / 标签）已随数据库 v3.0 删除；§6 提到的 `admin_users.token_version` 已合并为 `users.token_version`（买家与管理员共用，按 `role` 区分）；`categories` 已恢复两级（非「一级平铺」）。实际接口、字段与错误码以本文顶部阶段三/四回写 + `backend` OpenAPI（`/openapi.json`）为准。
>
> **v3.0 口径覆盖本文 v2.0 正文的差异**（以数据库设计文档 v3.0 与上述阶段报告为准，阶段七已完成审校）：
> - **分类恢复两级**：`GET /categories` 返回两级树（含 `level` 生成列，只读）；`POST/PATCH /admin/categories` 接受 `parent_id`（必须为启用的一级分类），删除有子级返回 `409 CATEGORY_HAS_CHILDREN`；`CATEGORY_DEPTH_EXCEEDED` 不再使用。商品只挂叶子分类；按一级筛选展开启用二级。
> - **已移除 IP / 角色 / 标签**：U10、U11、A11–A21 不再存在；`ProductCard` 不再含 `ip / character / tags`。
> - **字段映射**：接口沿用 `studio_name` / `description`（减少前端契约变动），内部映射到 `products.circle_name` / `products.detail_html`；`AdminProductListItem` 增 `total_stock / has_unlimited / low_stock`（对应 `products.stock_total / has_unlimited_stock`）。
> - **轮播字段改版**：v3.0 无 `image_url`，改为 `theme ∈ {A,B,C}` + `eyebrow / sub_copy / link_type`；同时启用 ≤5、总数 ≤10，外链须 `https://`，站内须 `/` 开头；A06 上传仍可正常落盘与静态访问。
> - **鉴权限流**：登录失败按账号 + IP 双维度 5 次 / 10 分钟锁定；注册按同 IP 10 次 / 10 分钟锁定，均返回 `429 RATE_LIMITED` + `Retry-After`；后台账号合并到 `users` 表（`display_name` 是 `nickname` 的计算属性）。
> - **交易域遵循 v3.0 约束**：`inventory_logs.operator_id` 指向 `users.id` 且非 `admin_adjust` 流水必须 `order_id` 非空、`operator_id` 为空；订单取消 / 超时 / 退款回补只执行一次（`stock_deducted=1 AND restocked=0`）；每次库存变动同事务重算 `products.stock_total`，不刷 `updated_at`；`A38–A40` 买家列表仅含 `role='user'`，不列后台账号；`A05` 看板补 `product_count / order_count`；超时关单后台任务每 60 秒扫描（测试环境不自动启动）。

**v2.0 变更摘要**（相对 v1.0；接口前缀与既有接口路径不变，未提及部分同 v1.0）

- **收藏（新增 U36–U38）**：`GET /favorites`、`POST /favorites`、`DELETE /favorites/{product_id}`；商品详情新增 `is_favorited`。
- **预售专区（新增 U39）**：`GET /presale?tab=presale|new&page=&page_size=`。
- **首页 U07 字段调整**：返回 `settings / banners / categories / new_products / hot_products / presale_products`；移除 `featured_products / announcements / ips`。
- **预售截单**：`ProductCard` / `ProductDetail` / `AdminProductDetail` 新增 `presale_end_at` 与派生字段 `presale_ended`；A23 / A25 预售必填 `presale_end_at` 且校验 `estimated_ship_at`；加购 / 合并 / 预览 / 下单在截单后按 `PRESALE_ENDED` 处理；新增错误码 `PRESALE_ENDED`。
- **分类一级平铺**：`GET /categories` 返回扁平数组；`POST/PATCH /admin/categories` 不再接受非空 `parent_id`（传入非空返回 `400 VALIDATION_ERROR`，`details[].field = "parent_id"`）；新增 `CATEGORY_NAME_EXISTS`；`CATEGORY_DEPTH_EXCEEDED` / `CATEGORY_HAS_CHILDREN` 不再使用。
- **数据看板 A05**：响应新增 `product_count`、`order_count`；口径见 PRD §8.7。
- **站点设置**：新增键 `shop.presale_notice`（共 10 个键）；`GET /settings/public` 返回 `presale_notice`。
- **轮播**：接口字段不变（仍为 `link_url`）；后台提供跳转目标选择（商品 / 分类 / 预售专区 / 周边商城 / 自定义），最终写入 `link_url`。

---

## 1. 通用约定

### 1.1 认证

- 登录 / 注册成功返回 `access_token`（JWT，2 小时有效）与 `refresh_token`（JWT，7 天有效），请求头携带 `Authorization: Bearer <access_token>`。
- JWT payload：`{ "sub": "<用户ID>", "scope": "user" | "admin", "role": "super_admin" | "operator"（仅后台）, "type": "access" | "refresh", "iat", "exp" }`。
- 前台令牌 `scope=user` 与后台令牌 `scope=admin` 相互隔离：用前台令牌访问 `/admin/*` 返回 `401 AUTH_UNAUTHORIZED`（或 `403 AUTH_FORBIDDEN`，实现统一取 `401`），后台令牌访问前台需登录接口同理。
- 每次鉴权查询账号状态：被禁用返回 `403 ACCOUNT_DISABLED`。
- 本清单「权限」列含义：`公开` 无需登录；`用户` 需 `scope=user`；`运营` 需 `scope=admin`（两种角色均可）；`超管` 需 `role=super_admin`。

### 1.2 响应结构

- 成功：HTTP `200`（创建类返回 `201` 或 `200`，见各接口）；响应体直接为数据对象或分页对象，**不包一层 code/data**。
- 失败：HTTP 状态码语义化，响应体统一：
```json
{
  "code": "SKU_OUT_OF_STOCK",
  "message": "库存不足，请调整数量或重新选择规格",
  "details": { "sku_id": 12, "available": 0 }
}
```
- 校验失败（FastAPI 422）统一转换为：
```json
{ "code": "VALIDATION_ERROR", "message": "请求参数有误", "details": [{ "field": "email", "msg": "邮箱格式不正确" }] }
```
- 分页响应：`{ "items": [...], "total": 123, "page": 1, "page_size": 20 }`。`page` 默认 1；`page_size` 默认 20，最大 100。
- 金额字段一律为**整数分**（如 `3500` 表示 ¥35.00）；时间字段为 ISO 8601 UTC 字符串（如 `2026-12-23T01:35:00Z`）；日期字段为 `YYYY-MM-DD`。
- 退出登录由前端清空令牌；不提供黑名单接口（被禁用账号由鉴权即时拦截）。

### 1.3 频控与幂等

| 对象 | 规则 | 失败返回 |
|---|---|---|
| 前台登录 / 后台登录 / 注册 | 同邮箱（后台为同用户名）或同 IP 10 分钟内失败 5 次后锁定 10 分钟 | `429 RATE_LIMITED` |
| 提交订单 | 请求体 `client_token`（1–64 字符）唯一幂等，同用户同 token 重复提交返回已创建订单（`200`，`replayed=true` 不再新建） | — |
| 支付 | 状态机天然幂等：已支付返回 `409 ORDER_ALREADY_PAID` | — |

### 1.4 枚举

| 字段 | 取值 |
|---|---|
| `product_type` | `doujin` 同人制品 / `official` 原创周边 |
| `sale_mode` | `in_stock` 现货 / `presale` 预售 |
| `product.status` | `draft` / `on_sale` / `off_sale` |
| `order.status` | `pending_payment` / `paid` / `shipped` / `completed` / `cancelled` / `refunded` |
| `order.refund_status` | `none` / `requested` / `rejected` / `completed` |
| `order.allowed_actions[]` | `pay` / `cancel` / `confirm_receipt` / `apply_refund` |
| `payments.method` | `mock`（预留 `wechat` / `alipay`） |
| `payments.status` | `pending` / `success` / `failed` / `refunded` |
| `admin.role` | `super_admin` / `operator` |
| `inventory_logs.type` | `order_deduct` / `order_release` / `refund_restock` / `admin_adjust` |
| `dashboard.range` | `today` / `7d` / `30d` |
| `favorites.state` | `on_sale` / `off_sale` / `sold_out` / `presale_ended`（v2.0） |
| `presale.tab` | `presale` 预售中 / `new` 新品现货（v2.0） |

### 1.5 接口总览

| 分组 | 数量 | 前缀 |
|---|---|---|
| 前台 · 认证与账户 | 6 | `/auth/*`、`/users/me/*` |
| 前台 · 内容与商品 | 11 | `/home`、`/settings/public`、`/categories`、`/ips`、`/tags`、`/products/*`、`/presale`、`/announcements/*` |
| 前台 · 购物车 | 6 | `/cart/*` |
| 前台 · 地址 | 5 | `/addresses/*` |
| 前台 · 订单 | 8 | `/orders/*` |
| 前台 · 收藏（v2.0） | 3 | `/favorites*` |
| 后台 · 认证与概览 | 6 | `/admin/auth/*`、`/admin/dashboard/*`、`/admin/uploads/*` |
| 后台 · 商品中心 | 22 | `/admin/categories*`、`/admin/ips*`、`/admin/characters*`、`/admin/tags*`、`/admin/products*`、`/admin/skus/*` |
| 后台 · 交易 | 9 | `/admin/orders*`、`/admin/inventory-logs` |
| 后台 · 用户与运营 | 15 | `/admin/customers*`、`/admin/banners*`、`/admin/announcements*`、`/admin/settings` |
| 后台 · 系统 | 7 | `/admin/accounts*`、`/admin/audit-logs` |

---

## 2. 前台接口（`/api/v1`）

### 2.1 认证与账户（6）

| # | 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|---|
| U01 | POST | `/auth/register` | 公开 | 注册并直接登录 |
| U02 | POST | `/auth/login` | 公开 | 邮箱密码登录 |
| U03 | POST | `/auth/refresh` | 公开 | 用刷新令牌换新令牌对 |
| U04 | GET | `/auth/me` | 用户 | 当前用户资料 |
| U05 | PATCH | `/users/me` | 用户 | 修改昵称 |
| U06 | PUT | `/users/me/password` | 用户 | 修改密码（旧 Refresh Token 失效，需重新登录） |

**U01** `POST /auth/register`
```json
{ "email": "demo@example.com", "password": "Demo@123456", "nickname": "小星" }
```
- `nickname` 可省略，默认取邮箱 @ 前部分（≤20 字符）。密码 8–32 位且含字母与数字。
- `201`：
```json
{
  "access_token": "eyJ...", "refresh_token": "eyJ...", "token_type": "bearer", "expires_in": 7200,
  "user": { "id": 1, "email": "demo@example.com", "nickname": "小星", "status": "active", "created_at": "2026-12-23T01:35:00Z" }
}
```
- 错误：`VALIDATION_ERROR`、`EMAIL_ALREADY_REGISTERED`(409)、`RATE_LIMITED`(429)。

**U02** `POST /auth/login` — 请求 `{email, password}`，响应同 U01。错误：`AUTH_INVALID_CREDENTIALS`(401，不区分邮箱不存在或密码错)、`ACCOUNT_DISABLED`(403)、`RATE_LIMITED`(429)。

**U03** `POST /auth/refresh` — 请求 `{refresh_token}`，响应 `{access_token, refresh_token, token_type, expires_in}`。错误：`AUTH_TOKEN_INVALID`(401)、`ACCOUNT_DISABLED`(403)。

**U04** `GET /auth/me` → `{ "id", "email", "nickname", "status", "created_at", "last_login_at" }`。

**U05** `PATCH /users/me` — `{ "nickname": "新昵称" }`（1–30 字符）→ 更新后的 user 对象。

**U06** `PUT /users/me/password` — `{ "old_password", "new_password" }` → `204`。错误：`AUTH_INVALID_CREDENTIALS`(旧密码错)、`VALIDATION_ERROR`。

### 2.2 内容与商品（10）

| # | 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|---|
| U07 | GET | `/home` | 公开 | 首页聚合数据 |
| U08 | GET | `/settings/public` | 公开 | 公开站点配置 |
| U09 | GET | `/categories` | 公开 | 分类列表（一级平铺，仅启用项，v2.0） |
| U10 | GET | `/ips` | 公开 | IP 列表（含启用角色） |
| U11 | GET | `/tags` | 公开 | 标签列表 |
| U12 | GET | `/products` | 公开 | 商品列表 / 搜索 / 筛选 / 排序 |
| U13 | GET | `/products/{id}` | 公开 | 商品详情 |
| U14 | GET | `/announcements` | 公开 | 公告列表（启用且已到发布时间） |
| U15 | GET | `/announcements/{id}` | 公开 | 公告详情 |
| U16 | GET | `/banners` | 公开 | 生效轮播（首页已含，独立提供便于复用） |

**U07** `GET /home` →
```json
{
  "settings": { "site_name": "次元小铺", "logo_url": null, "shipping_fee": 800, "free_shipping_threshold": 9900, "contact": "...", "disclaimer": "...", "icp_no": "", "presale_notice": "..." },
  "banners": [{ "id": 1, "title": "...", "image_url": "/uploads/...", "link_url": "/products/3" }],
  "categories": [ /* 同 U09：5 个启用分类，扁平数组 */ ],
  "new_products": [ /* 新品推荐：在售、published_at DESC，最多 8 个 ProductCard */ ],
  "hot_products": [ /* 热销商品：在售、sales_count DESC, published_at DESC，最多 8 个 ProductCard */ ],
  "presale_products": [ /* 预售入口：在售且未截单的预售、presale_end_at ASC，最多 4 个 ProductCard */ ]
}
```
> v2.0：不再返回 `featured_products`、`announcements`、`ips`；首页不展示公告条与 IP 入口。

**U08** `GET /settings/public` → `{ "site_name", "logo_url", "shipping_fee", "free_shipping_threshold", "contact", "disclaimer", "icp_no", "presale_notice" }`。

**U09** `GET /categories` →（v2.0 一级平铺，扁平数组，仅启用，按 `sort_order ASC, id ASC`）
```json
[
  { "id": 1, "name": "同人本", "parent_id": null, "children": [] },
  { "id": 2, "name": "徽章挂件", "parent_id": null, "children": [] },
  { "id": 3, "name": "色纸立牌", "parent_id": null, "children": [] },
  { "id": 4, "name": "毛绒玩偶", "parent_id": null, "children": [] },
  { "id": 5, "name": "其他周边", "parent_id": null, "children": [] }
]
```
`children` 恒为空数组（兼容 v1.0 结构，v2.0 无二级分类）。

**U10** `GET /ips` →
```json
[{ "id": 1, "name": "星海旅人", "cover_url": "/uploads/...", "characters": [{ "id": 3, "name": "星野" }] }]
```

**U11** `GET /tags` → `[{ "id": 1, "name": "限定" }]`。

> v2.0：U10 / U11 接口保留（兼容与后台复用），前台商城不展示 IP / 角色 / 标签筛选与入口。

**U12** `GET /products`

| 参数 | 类型 | 说明 |
|---|---|---|
| `keyword` | string | 匹配标题 / 副标题 / 所属社团 `studio_name`（v2.0 前台搜索口径；实现可继续兼容 IP / 角色名） |
| `category_id` | int | 一级分类精确匹配（v2.0 无二级分类） |
| `ip_id` / `character_id` / `tag_id` | int | v2.0 保留兼容参数，前台不使用 |
| `product_type` | enum | `doujin` / `official`（保留兼容） |
| `sale_mode` | enum | `in_stock` / `presale`（保留兼容；前台不作为筛选露出） |
| `is_featured` | bool | 保留兼容 |
| `sort` | enum | 默认 `default`（`sort_weight DESC, published_at DESC`）；`latest`（`published_at DESC`）；`price_asc`；`price_desc`；`sales`（`sales_count DESC, published_at DESC`） |
| `page` / `page_size` | int | |

- 仅 `status = on_sale`；售罄商品照常返回，`sold_out = true`；已截单的预售商品照常返回 `presale_ended = true`（列表仍可见、详情不可购买）。前台 v2.0 实际使用参数为 `keyword`、`category_id`、`sort`、`page`、`page_size`。
- 响应：`{ items: ProductCard[], total, page, page_size }`。`ProductCard` 见 §4.1。

**U13** `GET /products/{id}` → `ProductDetail`（§4.2）。未上架 / 不存在返回 `404 PRODUCT_NOT_FOUND`。每次访问 `view_count + 1`（尽力而为，失败不影响响应）。v2.0：请求带前台用户令牌时 `is_favorited` 返回真实收藏状态，未登录 / 无令牌恒为 `false`；预售商品返回 `presale_end_at` 与 `presale_ended`。

**U14** `GET /announcements?page=&page_size=` → 分页列表项 `{id, title, is_pinned, published_at}`（不返回正文）；置顶优先，其次 `published_at DESC`。

**U15** `GET /announcements/{id}` → `{id, title, content, is_pinned, published_at}`；未启用或未到发布时间返回 `404 NOT_FOUND`。

**U16** `GET /banners` → `[{id, title, image_url, link_url}]`，仅启用且 `start_at <= now() <= end_at`（空值视为不限），按 `sort_order ASC`。

### 2.3 购物车（6）

> 全部需登录（`用户`）。除 U17 外，所有写操作成功均返回**最新完整购物车视图**（§4.3）。

| # | 方法 | 路径 | 说明 |
|---|---|---|---|
| U17 | GET | `/cart` | 获取购物车视图 |
| U18 | POST | `/cart/items` | 加购 / 累加，body `{sku_id, quantity}`（quantity 1–99，默认 1） |
| U19 | PATCH | `/cart/items/{item_id}` | 改数量或勾选，body `{quantity?, selected?}`（至少一项） |
| U20 | DELETE | `/cart/items/{item_id}` | 删除单项 |
| U21 | DELETE | `/cart/invalid` | 清除全部失效项 |
| U22 | POST | `/cart/merge` | 登录后合并本地购物车，body `{items: [{sku_id, quantity}]}`（≤200 项） |

- U18 错误：`SKU_NOT_FOUND`(404)、`PRODUCT_NOT_ON_SALE`(409)、`SKU_OUT_OF_STOCK`(409，`details.available` 给可售上限)、`CART_QUANTITY_LIMIT`(400，累加后超 99 或超库存)、`CART_ITEM_LIMIT`(400，购物车超 200 条)。
- U19 错误：`CART_ITEM_NOT_FOUND`(404，含他人条目)、`SKU_OUT_OF_STOCK`(409)、`CART_QUANTITY_LIMIT`(400)。
- U22 规则：逐项尝试合并；已失效 SKU 跳过并在响应 `skipped` 中列出；同 SKU 数量相加后按 99 截断并校验库存，超库存则截到可售上限（可售为 0 则跳过）。
```json
{ "cart": { /* 同 §4.3 */ }, "merged": 2, "skipped": [{ "sku_id": 31, "reason": "sold_out" }] }
```
- v2.0 预售截单：`skipped[].reason` 增加 `presale_ended`；U18 对已截单商品返回 `409 PRESALE_ENDED`；购物车视图中 `invalid_reason` 增加 `presale_ended`（该项 `valid = false`，不参与合计，不可勾选）。

### 2.4 收货地址（5）

| # | 方法 | 路径 | 说明 |
|---|---|---|---|
| U23 | GET | `/addresses` | 地址列表，默认地址置顶，其余按 `updated_at DESC` |
| U24 | POST | `/addresses` | 新增，返回 `201` 地址对象；首条自动设为默认 |
| U25 | PATCH | `/addresses/{id}` | 编辑（字段同新增，均可选但至少一项） |
| U26 | DELETE | `/addresses/{id}` | 删除，`204` |
| U27 | PUT | `/addresses/{id}/default` | 设为默认，返回地址对象 |

地址对象：
```json
{ "id": 5, "receiver_name": "星野", "phone": "13800001234", "province": "上海市", "city": "上海市", "district": "徐汇区", "detail": "某某路 1 号 101 室", "postal_code": null, "is_default": true }
```
字段校验：`receiver_name` 1–30 字；`phone` 正则 `^1[3-9]\d{9}$`；省 / 市 / 区 1–30 字；`detail` 1–120 字；`postal_code` 选填 6 位数字。错误：`VALIDATION_ERROR`、`ADDRESS_NOT_FOUND`(404，含他人地址)、`ADDRESS_LIMIT_EXCEEDED`(400，超 20 条)。

### 2.5 订单与支付（8）

| # | 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|---|
| U28 | POST | `/orders/preview` | 用户 | 结算试算（不落库、不占库） |
| U29 | POST | `/orders` | 用户 | 提交订单（占库 + 生成待支付订单） |
| U30 | GET | `/orders` | 用户 | 我的订单列表 |
| U31 | GET | `/orders/{order_no}` | 用户 | 订单详情 |
| U32 | POST | `/orders/{order_no}/pay` | 用户 | 模拟支付 |
| U33 | POST | `/orders/{order_no}/cancel` | 用户 | 取消待支付订单 |
| U34 | POST | `/orders/{order_no}/confirm-receipt` | 用户 | 确认收货 |
| U35 | POST | `/orders/{order_no}/refund` | 用户 | 申请退款（仅待发货订单） |

**U28** `POST /orders/preview`（请求体同 U29，`client_token` 不需要）
```json
{ "address_id": 5, "cart_item_ids": [11, 12], "buy_now_items": [{ "sku_id": 8, "quantity": 1 }], "buyer_note": "请包装结实一点" }
```
- 结算来源：`cart_item_ids` 与 `buy_now_items` 二选一。`cart_item_ids` **省略或为空、且 `buy_now_items` 缺省**时，取服务端购物车中全部已勾选条目（`mode=cart`）；同时传入两种来源或都为空且购物车无勾选项 → `VALIDATION_ERROR`。`buyer_note` 选填 ≤200 字。
- 响应：
```json
{
  "items": [{ "sku_id": 8, "product_id": 3, "title": "星海旅人 星野 亚克力立牌", "product_type": "doujin", "sale_mode": "presale",
              "specs_text": "星野 / 立牌", "image_url": "/uploads/...", "unit_price": 3500, "quantity": 1, "subtotal": 3500,
              "estimated_ship_at": "2026-03-15", "available": true, "available_stock": 20, "unlimited_stock": false }],
  "goods_amount": 3500, "shipping_fee": 800, "payable_amount": 4300,
  "free_shipping_threshold": 9900, "shipping_fee_rule": 800,
  "address": { /* 地址快照对象，无地址时为 null */ }
}
```
- 错误：`SKU_NOT_FOUND`(404)、`PRODUCT_NOT_ON_SALE`(409)、`PRESALE_ENDED`(409，v2.0：预售商品已截单，`details` 列出 `sku_id` 与 `presale_end_at`)、`SKU_OUT_OF_STOCK`(409，`details` 列出全部不足 SKU)、`CART_ITEM_NOT_FOUND`(404)、`ADDRESS_NOT_FOUND`(404)、`ORDER_ITEM_LIMIT`(400，超 50 个明细)。

**U29** `POST /orders`
```json
{ "address_id": 5, "cart_item_ids": [11, 12], "buyer_note": "请包装结实一点", "client_token": "9f1c0b1e-6a3e-4a0e-9a54-6b0d0c1a2f33" }
```
- 成功 `201`：`OrderDetail`（§4.4）。幂等命中返回 `200` 同一订单。
- 错误：同 U28 + `CART_ITEM_NOT_FOUND`、`ORDER_ITEM_LIMIT`、`SKU_OUT_OF_STOCK`、`PRESALE_ENDED`；`client_token` 重复但参数不同仍返回原订单。

**U30** `GET /orders?status=all&page=&page_size=`
- `status`：`all`（默认）/ `pending_payment` / `paid` / `shipped` / `completed` / `closed`（= `cancelled` + `refunded`）。
- 响应分页，`items[]` 为 `OrderListItem`（§4.5）。

**U31** `GET /orders/{order_no}` → `OrderDetail`（§4.4），含 `server_time` 与 `allowed_actions`。不存在或非本人返回 `404 ORDER_NOT_FOUND`。

**U32** `POST /orders/{order_no}/pay` — 无请求体。成功返回 `200` `OrderDetail`（`status = paid`，`payment.status = success`）。
- 错误：`ORDER_NOT_FOUND`(404)、`ORDER_EXPIRED`(409，已触发关闭与回补)、`ORDER_ALREADY_PAID`(409)、`ORDER_STATUS_NOT_ALLOWED`(409)。

**U33** `POST /orders/{order_no}/cancel` — 请求体 `{ "reason": "拍错了" }`（选填 ≤200 字）。成功返回 `OrderDetail`（`cancelled`）。错误：`ORDER_NOT_FOUND`(404)、`ORDER_STATUS_NOT_ALLOWED`(409，非待支付)。

**U34** `POST /orders/{order_no}/confirm-receipt` — 无请求体。成功返回 `OrderDetail`（`completed`）。错误：`ORDER_NOT_FOUND`、`ORDER_STATUS_NOT_ALLOWED`(409，非已发货)。

**U35** `POST /orders/{order_no}/refund` — 请求体 `{ "reason": "不想等了" }`（必填 1–200 字）。成功返回 `OrderDetail`（`refund_status = requested`）。错误：`ORDER_NOT_FOUND`、`ORDER_STATUS_NOT_ALLOWED`(409，非 `paid`)、`REFUND_ALREADY_REQUESTED`(409)、`REFUND_NOT_ALLOWED`(409，如 `refund_status = completed`)。

> 预留（本期不实现）：`POST /payments/callback/{channel}` 供真实支付渠道异步通知；订单详情增加 `payment_status` 轮询字段。本期收银台直接轮询 `GET /orders/{order_no}`。

### 2.6 收藏与预售专区（v2.0 新增，4）

| # | 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|---|
| U36 | GET | `/favorites` | 用户 | 我的收藏，`?page=&page_size=`，按收藏时间倒序 |
| U37 | POST | `/favorites` | 用户 | 收藏商品，body `{product_id}`；重复收藏幂等 |
| U38 | DELETE | `/favorites/{product_id}` | 用户 | 取消收藏 → `204`（未收藏也返回 `204`） |
| U39 | GET | `/presale` | 公开 | 预售专区，`?tab=presale|new&page=&page_size=` |

**U36** `GET /favorites` → 分页，`items[]` 为收藏项：
```json
{
  "items": [{
    "product": { /* ProductCard，见 §4.1 */ },
    "favored_at": "2026-12-23T02:10:00Z",
    "state": "on_sale"
  }],
  "total": 3, "page": 1, "page_size": 20
}
```
- `state`：`on_sale` 在售 / `off_sale` 已下架 / `sold_out` 已售罄 / `presale_ended` 已截单（按当前时间实时判定；用于收藏列表标签与「加入购物车」按钮可用性）。
- 接口不返回已物理删除的商品（仅草稿可删且草稿不可被收藏，正常无残留）。

**U37** `POST /favorites` — 请求 `{ "product_id": 3 }` → 成功 `201` `{ "product_id": 3, "favored_at": "..." }`；重复收藏返回 `200` 原记录（幂等）。
- 错误：`PRODUCT_NOT_FOUND`(404，商品不存在或未上架)、`FAVORITE_LIMIT_EXCEEDED`(400，超过 500 个)。

**U38** `DELETE /favorites/{product_id}` → `204`（幂等，未收藏不报错）。

**U39** `GET /presale`
- 参数：`tab = presale`（默认，预售中）/ `new`（新品现货）；`page`（默认 1）；`page_size`（默认 20，最大 100）。
- `tab=presale`：`status = on_sale`、`sale_mode = presale` 且 `presale_end_at > now()`，按 `presale_end_at ASC, id ASC`。
- `tab=new`：`status = on_sale`、`sale_mode = in_stock` 且 `published_at >= now() - 30 天`，按 `published_at DESC, id DESC`。
- 响应：
```json
{
  "tab": "presale",
  "notice": "预售说明：截单后不再接单，预计发货时间以商品页为准；流团全额退款……",
  "items": [ /* ProductCard（含 presale_end_at / presale_ended） */ ],
  "total": 6, "page": 1, "page_size": 20
}
```
- `notice` 取自站点设置 `shop.presale_notice`，为空串表示未配置（前端隐藏说明横条）。无数据时 `items: []`、`total: 0`（不凑数）。

---

## 3. 后台接口（`/api/v1/admin`）

### 3.1 认证、概览与上传（6）

| # | 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|---|
| A01 | POST | `/admin/auth/login` | 公开 | 后台登录，body `{username, password}` |
| A02 | POST | `/admin/auth/refresh` | 公开 | 刷新令牌，body `{refresh_token}`（须 `scope=admin`） |
| A03 | GET | `/admin/auth/me` | 运营 | 当前管理员 `{id, username, display_name, role, status}` |
| A04 | PUT | `/admin/auth/password` | 运营 | 修改本人密码，body `{old_password, new_password}` → `204` |
| A05 | GET | `/admin/dashboard/overview` | 运营 | 仪表盘数据，`?range=today|7d|30d`（接口默认 `today`；前台看板未指定时默认传 `7d`） |
| A06 | POST | `/admin/uploads/images` | 运营 | 上传图片，`multipart/form-data` 字段 `file` |

- A01 响应同前台结构，`user` 换为 `admin` 对象（含 `role`）；`scope=admin`。错误：`AUTH_INVALID_CREDENTIALS`、`ACCOUNT_DISABLED`、`RATE_LIMITED`。
- A06 限制：`jpg/jpeg/png/webp`，≤5 MB，按文件头识别真实类型；成功 `201`：`{ "url": "/uploads/202612/3f2c....png", "width": 1200, "height": 1600, "size": 348221 }`。错误：`UPLOAD_INVALID_TYPE`(400)、`UPLOAD_TOO_LARGE`(413)。
- A05 响应：
```json
{
  "range": "7d",
  "product_count": 12, "on_sale_product_count": 9,
  "order_count": 12, "paid_order_count": 12, "gmv": 123400, "avg_order_value": 10283,
  "pending_ship_count": 3, "refund_requested_count": 1, "low_stock_sku_count": 2,
  "sales_trend": [{ "date": "2026-12-17", "gmv": 0, "order_count": 0 }],
  "status_distribution": [{ "status": "paid", "count": 3 }],
  "top_products": [{ "product_id": 1, "title": "星海旅人 星野 亚克力立牌", "sold_quantity": 20, "gmv": 70000 }]
}
```
- v2.0：新增 `product_count`（全部商品数，含草稿 / 在售 / 下架）与 `order_count`（区间内支付成功订单数，与 `paid_order_count` 等值，保留旧字段兼容）；`on_sale_product_count`、`pending_ship_count`、`refund_requested_count`、`low_stock_sku_count` 继续返回，用于指标卡副文案与「待处理」快捷入口；`top_products` 保留为兼容字段，v2.0 看板不再展示。
- 口径见 PRD §8.7；`sales_trend` 按自然日升序，`today` 返回 1 个点，`7d` / `30d` 含今天在内补零；`status_distribution` 为当前全部订单按状态计数（不限时间范围，含 `cancelled` / `refunded`）。

### 3.2 商品中心（22）

| # | 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|---|
| A07 | GET | `/admin/categories` | 运营 | 全部分类（含停用，一级平铺，按 `sort_order ASC, id ASC`），带 `product_count` |
| A08 | POST | `/admin/categories` | 运营 | 新增，body `{name, sort_order?, is_active?}` → `201`（v2.0 不再接受 `parent_id`） |
| A09 | PATCH | `/admin/categories/{id}` | 运营 | 修改 `{name?, sort_order?, is_active?}` |
| A10 | DELETE | `/admin/categories/{id}` | 运营 | 删除 → `204`；错误 `CATEGORY_HAS_PRODUCTS` / `CATEGORY_NOT_FOUND`（v2.0 新增 `CATEGORY_NAME_EXISTS`；不再出现 `CATEGORY_HAS_CHILDREN` / `CATEGORY_DEPTH_EXCEEDED`） |
| A11 | GET | `/admin/ips?keyword=` | 运营 | IP 列表（含停用，每个 IP 带 `characters` 数组） |
| A12 | POST | `/admin/ips` | 运营 | 新增 `{name, cover_url?, description?, sort_order?}` → `201` |
| A13 | PATCH | `/admin/ips/{id}` | 运营 | 修改（字段同上 + `is_active`） |
| A14 | DELETE | `/admin/ips/{id}` | 运营 | 删除 → `204`；有角色或商品引用返回 `409 IP_IN_USE` |
| A15 | POST | `/admin/characters` | 运营 | 新增 `{ip_id, name, sort_order?}` → `201` |
| A16 | PATCH | `/admin/characters/{id}` | 运营 | 修改 `{name?, sort_order?, is_active?}` |
| A17 | DELETE | `/admin/characters/{id}` | 运营 | 删除 → `204`；被商品引用返回 `409 CHARACTER_IN_USE` |
| A18 | GET | `/admin/tags` | 运营 | 标签列表，带 `product_count` |
| A19 | POST | `/admin/tags` | 运营 | 新增 `{name}` → `201`（重名 `409 TAG_NAME_EXISTS`） |
| A20 | PATCH | `/admin/tags/{id}` | 运营 | 改名 `{name}` |
| A21 | DELETE | `/admin/tags/{id}` | 运营 | 删除并解除商品关联 → `204` |
| A22 | GET | `/admin/products` | 运营 | 商品列表（含全部状态） |
| A23 | POST | `/admin/products` | 运营 | 新建商品（草稿或直接上架）→ `201` 返回 `AdminProductDetail` |
| A24 | GET | `/admin/products/{id}` | 运营 | 商品详情（含停用 SKU 与规格） |
| A25 | PUT | `/admin/products/{id}` | 运营 | 整体保存（基本信息、图集、描述、规格与 SKU、展示设置），不改变状态 |
| A26 | PATCH | `/admin/products/{id}/status` | 运营 | 上架 / 下架，body `{status: "on_sale" | "off_sale"}` |
| A27 | DELETE | `/admin/products/{id}` | 运营 | 仅 `draft` 且无订单引用可删 → `204`；否则 `409 PRODUCT_HAS_ORDERS` / `PRODUCT_DELETE_NOT_ALLOWED` |
| A28 | PATCH | `/admin/skus/{sku_id}/stock` | 运营 | 调整库存 `{stock?, unlimited_stock?, note?}` |

**A22** `GET /admin/products` 参数：`keyword`、`status`、`category_id`、`ip_id`、`product_type`、`sale_mode`、`stock_warning`（bool，仅看低库存或售罄）、`page`、`page_size`。响应分页，item 为 `AdminProductListItem`（§4.6）。

**A23 / A25 请求体（`AdminProductUpsert`）**
```json
{
  "title": "星海旅人 星野 亚克力立牌",
  "subtitle": "同人社团星屑社 二创周边",
  "product_type": "doujin",
  "sale_mode": "presale",
  "category_id": 12,
  "ip_id": 1,
  "character_id": 3,
  "studio_name": "星屑社",
  "images": [{ "url": "/uploads/202612/a.png", "sort_order": 0 }, { "url": "/uploads/202612/b.png", "sort_order": 1 }],
  "description": "## 材质\n- 亚克力 …",
  "purchase_notice": "预售商品，预计 2026 年 3 月发货，流团全额退款…",
  "presale_end_at": "2026-03-01T12:00:00Z",
  "estimated_ship_at": "2026-03-15",
  "is_featured": false,
  "sort_weight": 100,
  "specs": [
    { "id": null, "name": "角色", "values": ["星野", "凛"], "sort_order": 0 },
    { "id": null, "name": "款式", "values": ["立牌", "吧唧"], "sort_order": 1 }
  ],
  "skus": [
    { "id": null, "spec_values": { "角色": "星野", "款式": "立牌" }, "price": 3500, "original_price": 4500, "stock": 100, "unlimited_stock": false, "image_url": null, "sku_code": null, "is_active": true, "sort_order": 0 }
  ]
}
```
- A23 可附加 `"status": "draft" | "on_sale"`（默认 `draft`）；选 `on_sale` 时执行上架校验。
- 校验规则（`VALIDATION_ERROR`，`details` 指明字段）：
  - `title` 1–60 字；`subtitle` ≤100；`studio_name` ≤50；`description` ≤20000 字；`purchase_notice` ≤2000 字。
  - `images` 1–10 张（草稿可为 0 张，上架时至少 1 张）；第一张作为封面；`cover_url = images[0].url`。
  - `specs` 0–2 个；维度名 1–20 字且不重复；`values` 1–10 个且不重复；`skus` 1–100 行。
  - 每个 SKU 的 `spec_values` 必须恰好覆盖全部规格维度；组合不得重复（按规格值排序后比较）；`price` 1–9999999 的整数；`original_price` 若填须 > `price`；`stock` 0–999999 整数。
  - `sale_mode = presale` 时 `presale_end_at`（截单时间，ISO 8601，精确到秒）与 `estimated_ship_at` 均必填：新建商品（A23）时 `presale_end_at` 须晚于保存时刻（`Asia/Shanghai` 口径）；编辑已有商品（A25）时可改为过去时刻（即提前截单，读时 `presale_ended` 立即为 `true`），但重新上架时须为未来时间；`estimated_ship_at` 不得早于 `presale_end_at` 所在自然日（`Asia/Shanghai`）的次日，新建 / 修改 / 上架时还须不早于明天。`sale_mode = in_stock` 时两项必须为 `null`（传入非空返回 `VALIDATION_ERROR`）。
  - `category_id` 必须存在且启用；`ip_id` / `character_id` 必须存在且 `character.ip_id = ip_id`；`character_id` 存在时 `ip_id` 必填。
  - SKU 保存语义：带 `id` 更新、无 `id` 新增、缺席的旧 SKU 无订单引用则物理删除否则 `is_active = false`；价格变动只会影响之后的新订单。
  - `price_min / price_max` 由启用 SKU 重算。
- 错误：`CATEGORY_NOT_FOUND`(404)、`IP_NOT_FOUND` / `CHARACTER_NOT_FOUND`(404)、`SKU_IN_USE`?（不返回，自动停用）、`PRODUCT_NOT_FOUND`(404)。

**A26** `PATCH /admin/products/{id}/status` — `{ "status": "on_sale" }` → 返回 `AdminProductDetail`。上架校验同 A23 的 `on_sale` 规则；`draft → off_sale` 不允许（`409 PRODUCT_STATUS_NOT_ALLOWED`）。

**A28** `PATCH /admin/skus/{sku_id}/stock` — `{ "stock": 50, "note": "盘点修正" }` 或 `{ "unlimited_stock": true }`；至少提供 `stock` / `unlimited_stock` 之一；`stock` 为调整后的绝对值；写 `inventory_logs(type=admin_adjust, delta=新值-旧值)`；返回更新后的 SKU 对象（同 §4.2 SKU 结构 + `product_id`）。

> 分类说明（v2.0）：一级平铺；A08 / A09 的 `parent_id` 字段不再接受（传入非 null 返回 `400 VALIDATION_ERROR`）；名称唯一（`409 CATEGORY_NAME_EXISTS`）；删除被商品占用返回 `409 CATEGORY_HAS_PRODUCTS`。默认 5 个种子分类：同人本、徽章挂件、色纸立牌、毛绒玩偶、其他周边。

### 3.3 交易（9）

| # | 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|---|
| A29 | GET | `/admin/orders` | 运营 | 订单列表 |
| A30 | GET | `/admin/orders/{order_no}` | 运营 | 订单详情（`AdminOrderDetail`） |
| A31 | POST | `/admin/orders/{order_no}/ship` | 运营 | 发货 `{tracking_company, tracking_no}` |
| A32 | POST | `/admin/orders/{order_no}/refund/approve` | 运营 | 退款通过 `{restock: true}` |
| A33 | POST | `/admin/orders/{order_no}/refund/reject` | 运营 | 退款拒绝 `{reason}` |
| A34 | POST | `/admin/orders/{order_no}/close` | 运营 | 关闭待支付订单 `{reason}` |
| A35 | POST | `/admin/orders/{order_no}/complete` | 运营 | 人工完成已发货订单 |
| A36 | PATCH | `/admin/orders/{order_no}/note` | 运营 | 修改内部备注 `{admin_note}`（≤500 字，可为空清除） |
| A37 | GET | `/admin/inventory-logs` | 运营 | 库存流水 |

**A29** 参数：`keyword`（订单号 / 收货人 / 手机号）、`status`、`refund_status`、`user_id`、`product_keyword`、`created_from`、`created_to`（ISO 日期时间）、`page`、`page_size`。响应分页；另返回聚合计数 `summary: { "pending_ship": 3, "refund_requested": 1 }`（不受筛选条件影响）。
- `AdminOrderListItem`：`{order_no, status, refund_status, user: {id, nickname, email}, items_summary: [{title, specs_text, quantity, image_url}], item_count, payable_amount, paid_amount, created_at, paid_at, allowed_actions: ["ship","approve_refund","reject_refund","close","complete"]}`（`allowed_actions` 由服务端状态推导）。

**A31** 校验：`tracking_company` 1–30 字、`tracking_no` 1–40 字且匹配 `^[A-Za-z0-9-]+$`；仅 `paid` 可发货 → 返回 `AdminOrderDetail`。错误：`ORDER_STATUS_NOT_ALLOWED`(409)。

**A32** `{ "restock": true }`（默认 true）；仅 `paid` 且 `refund_status = requested` → 返回 `AdminOrderDetail`（`refunded`）。错误：`ORDER_STATUS_NOT_ALLOWED`、`REFUND_NOT_REQUESTED`(409)。

**A33** `{ "reason": "商品已进入生产排期" }`（必填 1–200 字）→ 返回 `AdminOrderDetail`（`paid`，`refund_status = rejected`）。

**A34** `{ "reason": "..." }`（必填 1–200 字）；仅 `pending_payment`，回补库存 → 返回 `AdminOrderDetail`（`cancelled`，`cancelled_by = admin`）。

**A35** 无请求体；仅 `shipped` → `completed`。

**A37** 参数：`sku_id`、`product_id`、`order_no`、`type`、`date_from`、`date_to`、`page`、`page_size`。item：`{id, created_at, type, delta, stock_after, note, sku: {id, specs_text, product: {id, title}}, order_no, operator: {id, username} | null}`。

### 3.4 用户与运营（15）

| # | 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|---|
| A38 | GET | `/admin/customers` | 运营 | 用户列表，`?keyword=&status=&page=&page_size=`，item 含 `order_count`、`total_paid_amount` |
| A39 | GET | `/admin/customers/{id}` | 运营 | 用户详情（资料 + 统计），不存在 `404 USER_NOT_FOUND` |
| A40 | PUT | `/admin/customers/{id}/status` | 运营 | `{status: "active" | "disabled"}`，返回用户对象 |
| A41 | GET | `/admin/banners` | 运营 | 全部轮播，按 `sort_order` |
| A42 | POST | `/admin/banners` | 运营 | 新增 `{title, image_url, link_url?, sort_order?, is_active?, start_at?, end_at?}` → `201` |
| A43 | PATCH | `/admin/banners/{id}` | 运营 | 修改（字段同上） |
| A44 | DELETE | `/admin/banners/{id}` | 运营 | 删除 → `204` |
| A45 | GET | `/admin/announcements` | 运营 | 公告列表（含未启用），`?keyword=&is_active=` |
| A46 | POST | `/admin/announcements` | 运营 | 新增 `{title, content, is_pinned?, is_active?, published_at?}` → `201` |
| A47 | PATCH | `/admin/announcements/{id}` | 运营 | 修改（字段同上） |
| A48 | DELETE | `/admin/announcements/{id}` | 运营 | 删除 → `204` |
| A49 | GET | `/admin/settings` | 运营 | 全部配置键值 `{ "site.name": "次元小铺", "shop.shipping_fee": 800, ... }` |
| A50 | PUT | `/admin/settings` | 超管 | 批量保存 `{ "settings": { "shop.shipping_fee": 1000, ... } }`，只允许 PRD FR-A17 列出的 10 个键（v2.0 新增 `shop.presale_notice`），逐键校验，整体生效，返回全部配置 |
| A51 | GET | `/admin/announcements/{id}` | 运营 | 公告详情（后台编辑用，含未启用） |
| A52 | GET | `/admin/banners/{id}` | 运营 | 轮播详情（可省略，列表已含全部字段） |

- 轮播校验：`title` 1–40 字；`image_url` 必填；`link_url` 若填须以 `/` 开头或匹配 `^https?://`；`start_at < end_at`（同时填写时）；启用项总数 ≤10（`409 BANNER_LIMIT_EXCEEDED`）。
- 公告校验：`title` 1–60 字；`content` 1–20000 字；`published_at` 省略时保存为当前时间；`is_pinned` 置顶数量不限制。
- 设置校验失败：`422 SETTING_INVALID`，`details: [{key, msg}]`；非超管调用 A50 返回 `403 AUTH_FORBIDDEN`（前端对运营隐藏保存按钮，仅可读）。
- A38 的 `total_paid_amount` = 该用户 `paid / shipped / completed` 订单 `paid_amount` 之和；`order_count` = 该用户全部订单数（不含已取消）。

### 3.5 系统（7）

| # | 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|---|
| A53 | GET | `/admin/accounts` | 超管 | 管理员列表 `{id, username, display_name, role, status, last_login_at, created_at}` |
| A54 | POST | `/admin/accounts` | 超管 | 新建 `{username, display_name, password, role, status?}` → `201` |
| A55 | PATCH | `/admin/accounts/{id}` | 超管 | 修改 `{display_name?, role?, status?}`；不能禁用 / 降级自己（`409 CANNOT_MODIFY_SELF`）；不能使启用超管数归零（`409 LAST_SUPER_ADMIN`） |
| A56 | PUT | `/admin/accounts/{id}/password` | 超管 | 重置密码 `{new_password}` → `204`（目标账号的旧令牌失效） |
| A57 | GET | `/admin/audit-logs` | 超管 | 操作日志，`?admin_id=&action=&date_from=&date_to=&page=&page_size=` |
| A58 | GET | `/admin/audit-logs/{id}` | 超管 | 日志详情（含完整 `detail`） |
| A59 | GET | `/admin/audit-logs/actions` | 超管 | 动作编码枚举列表（供筛选下拉） |

- 账号校验：`username` 4–20 位 `^[A-Za-z0-9_]+$` 且唯一（`409 ADMIN_USERNAME_EXISTS`）；`display_name` 1–30 字；`password` 规则同前台；`role ∈ {super_admin, operator}`。
- 管理员令牌失效策略：修改密码 / 重置密码 / 禁用后，持旧令牌请求返回 `401 AUTH_UNAUTHORIZED`；实现可在 JWT 中加入 `pwd_ver`（`admin_users` 增加 `token_version INT DEFAULT 0`，改密时 +1，鉴权比对）——**模型补充字段**：`admin_users.token_version`，`users.token_version` 同理用于修改密码后旧 Refresh Token 失效。

---

## 4. 关键响应 Schema

### 4.1 ProductCard

```json
{
  "id": 3,
  "title": "星海旅人 星野 亚克力立牌",
  "subtitle": "同人社团星屑社 二创周边",
  "product_type": "doujin",
  "sale_mode": "presale",
  "cover_url": "/uploads/202612/a.png",
  "price_min": 3500,
  "price_max": 4500,
  "original_price": 4500,
  "category": { "id": 12, "name": "亚克力立牌" },
  "ip": { "id": 1, "name": "星海旅人" },
  "character": { "id": 3, "name": "星野" },
  "tags": [{ "id": 1, "name": "限定" }],
  "sold_out": false,
  "sales_count": 12,
  "presale_end_at": "2026-03-01T12:00:00Z",
  "presale_ended": false,
  "estimated_ship_at": "2026-03-15",
  "is_featured": true,
  "created_at": "2026-12-01T08:00:00Z"
}
```
说明：`original_price` 取启用 SKU 中非空的最高划线价，无则为 `null`；`sold_out` = 不存在可售启用 SKU（`is_active` 且（不限库存或 `stock > 0`））；`presale_end_at` 仅预售商品有值（现货为 `null`）；`presale_ended` = `sale_mode = presale` 且 `presale_end_at <= now()`（现货恒为 `false`）。

### 4.2 ProductDetail

在 `ProductCard` 基础上增加 / 替换：
```json
{
  "images": ["/uploads/202612/a.png", "/uploads/202612/b.png"],
  "description": "## 材质 …",
  "purchase_notice": "预售商品 …",
  "studio_name": "星屑社",
  "is_favorited": true,
  "view_count": 128,
  "specs": [
    { "id": 1, "name": "角色", "values": ["星野", "凛"], "sort_order": 0 },
    { "id": 2, "name": "款式", "values": ["立牌", "吧唧"], "sort_order": 1 }
  ],
  "skus": [
    { "id": 8, "spec_values": { "角色": "星野", "款式": "立牌" }, "specs_text": "星野 / 立牌",
      "price": 3500, "original_price": 4500, "stock": 20, "unlimited_stock": false,
      "available": true, "image_url": "/uploads/202612/a.png", "sku_code": "XY-LL-01" }
  ],
  "related_products": [ /* ProductCard × 最多 4 */ ]
}
```
- 只返回 `is_active` 的 SKU；`available` = `unlimited_stock || stock > 0`；库存展示由前端换算：不限库存显示「不限量」，`stock > 5` 显示「有货」，`1 ≤ stock ≤ 5` 显示「仅剩 N 件」，`0` 显示「售罄」。
- `related_products`：同 `category_id` 的在售商品（v2.0 按新分类口径），按 `sales_count DESC` 取 4 个，排除自身。

### 4.3 CartView

```json
{
  "items": [
    { "id": 11, "sku_id": 8, "product_id": 3, "title": "星海旅人 星野 亚克力立牌", "cover_url": "/uploads/202612/a.png",
      "specs_text": "星野 / 立牌", "price": 3500, "quantity": 2, "subtotal": 7000, "selected": true,
      "stock": 20, "unlimited_stock": false, "sale_mode": "presale", "presale_end_at": "2026-03-01T12:00:00Z",
      "estimated_ship_at": "2026-03-15",
      "valid": true, "invalid_reason": null }
  ],
  "total_quantity": 2,
  "selected_quantity": 2,
  "selected_goods_amount": 7000,
  "shipping_fee_rule": 800,
  "free_shipping_threshold": 9900,
  "estimated_shipping_fee": 800,
  "invalid_count": 0
}
```
- `items` 按 `created_at DESC` 排列，失效项排在末尾；`valid = false` 时 `invalid_reason ∈ {off_sale, sku_disabled, sold_out, presale_ended}`（`presale_ended` 为 v2.0 预售已截单），`subtotal` 仍按当前价计算但前端不计入合计。
- `estimated_shipping_fee`：`selected_quantity = 0` 时为 0；否则按 §PRD 7.1 规则对 `selected_goods_amount` 计算。

### 4.4 OrderDetail（买家视图）

```json
{
  "order_no": "AC202612230935001234",
  "status": "pending_payment",
  "goods_amount": 7000, "shipping_fee": 0, "payable_amount": 7000, "paid_amount": 0,
  "payment_method": null,
  "receiver": { "name": "星野", "phone": "13800001234", "province": "上海市", "city": "上海市", "district": "徐汇区", "detail": "某某路 1 号 101 室" },
  "buyer_note": "请包装结实一点",
  "tracking": null,
  "expire_at": "2026-12-23T01:50:00Z",
  "server_time": "2026-12-23T01:35:10Z",
  "paid_at": null, "shipped_at": null, "completed_at": null, "cancelled_at": null,
  "cancel_reason": null,
  "refund": null,
  "payment": null,
  "items": [
    { "product_id": 3, "sku_id": 8, "title": "星海旅人 星野 亚克力立牌", "specs_text": "星野 / 立牌", "image_url": "/uploads/202612/a.png",
      "product_type": "doujin", "sale_mode": "presale", "unit_price": 3500, "quantity": 2, "subtotal": 7000, "estimated_ship_at": "2026-03-15" }
  ],
  "allowed_actions": ["pay", "cancel"],
  "created_at": "2026-12-23T01:35:00Z"
}
```
- 已支付后 `payment` 为 `{ "payment_no", "method": "mock", "status": "success", "paid_at", "transaction_id" }`；发货后 `tracking` 为 `{ "company", "tracking_no", "shipped_at" }`；有退款时 `refund` 为 `{ "status", "reason", "reject_reason", "amount", "requested_at", "reviewed_at", "refunded_at" }`。
- `allowed_actions` 推导：`pay`（`pending_payment` 且 `now <= expire_at`）；`cancel`（`pending_payment`）；`confirm_receipt`（`shipped`）；`apply_refund`（`paid` 且 `refund_status ∈ {none, rejected}`）。点击已过期订单的支付由服务端返回 `ORDER_EXPIRED` 兜底。

### 4.5 OrderListItem

```json
{ "order_no": "AC...", "status": "paid", "refund_status": "none", "item_count": 2,
  "items_preview": [{ "title": "...", "specs_text": "星野 / 立牌", "image_url": "/...", "quantity": 2 }],
  "payable_amount": 7000, "paid_amount": 7000, "created_at": "...", "allowed_actions": ["apply_refund"] }
```
`items_preview` 最多返回前 2 个订单项，商品总数用 `item_count`。

### 4.6 AdminProductListItem / AdminProductDetail

`AdminProductListItem`：
```json
{ "id": 3, "title": "...", "cover_url": "/...", "product_type": "doujin", "sale_mode": "presale", "status": "on_sale",
  "category": { "id": 12, "name": "亚克力立牌" }, "ip": { "id": 1, "name": "星海旅人" },
  "price_min": 3500, "price_max": 4500, "total_stock": 140, "has_unlimited": false,
  "low_stock": false, "sold_out": false, "sales_count": 12, "is_featured": false,
  "presale_end_at": "2026-03-01T12:00:00Z", "presale_ended": false, "updated_at": "..." }
```
- `total_stock` = 启用且非不限库存 SKU 的 `stock` 之和；`has_unlimited` = 存在启用且不限库存的 SKU；`low_stock` = 存在启用且非不限库存 SKU 的 `stock ≤ 低库存阈值`（含 0）；`sold_out` 同前台定义。

`AdminProductDetail`：`AdminProductListItem` 全部字段 + `subtitle`、`studio_name`、`description`、`purchase_notice`、`estimated_ship_at`、`sort_weight`、`published_at`、`created_at`、`character`、`tags`、`images`（有序 URL 数组）、`specs`（含未启用商品的全部维度）、`skus`（含 `is_active = false` 的停用 SKU，字段同 §4.2 SKU 外加 `stock`、`unlimited_stock`、`sku_code`、`sort_order`、`is_active`）、`stock_warning` 说明字段。

### 4.7 AdminOrderDetail

`OrderDetail` 的全部字段（另加后台专属）：
```json
{
  "user": { "id": 1, "email": "demo@example.com", "nickname": "小星" },
  "admin_note": "已确认地址",
  "cancelled_by": null,
  "refund": { "status": "requested", "reason": "不想等了", "reject_reason": null, "amount": 0, "requested_at": "...", "reviewed_at": null, "refunded_at": null },
  "allowed_actions": ["ship", "approve_refund", "reject_refund"],
  "payments": [{ "payment_no": "PAY...", "method": "mock", "status": "success", "amount": 7000, "transaction_id": "MOCK...", "paid_at": "..." }]
}
```
- 订单动作：`ship`（`paid`）；`approve_refund` / `reject_refund`（`paid` 且 `refund_status = requested`）；`close`（`pending_payment`）；`complete`（`shipped`）。

### 4.8 FavoriteItem / PresaleZone（v2.0）

`FavoriteItem`（`GET /favorites` 的 `items[]`）：
```json
{
  "product": { /* ProductCard（§4.1） */ },
  "favored_at": "2026-12-23T02:10:00Z",
  "state": "on_sale"
}
```
- `state ∈ {on_sale, off_sale, sold_out, presale_ended}`：由服务端按当前时间与商品状态实时计算；`off_sale` 表示商品已下架或不存在，`sold_out` 表示无可售 SKU，`presale_ended` 表示预售已截单。

`PresaleZone`（`GET /presale`）：
```json
{
  "tab": "presale",
  "notice": "预售说明：……",
  "items": [ /* ProductCard（§4.1） */ ],
  "total": 6, "page": 1, "page_size": 20
}
```

---

## 5. 错误码表

| HTTP | code | 说明 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | 参数校验失败（422 统一映射见 §1.2，业务规则类 400 用具体码） |
| 400 | `CART_QUANTITY_LIMIT` | 数量超限（>99 或超库存上限） |
| 400 | `CART_ITEM_LIMIT` | 购物车条目超 200 |
| 400 | `ORDER_ITEM_LIMIT` | 单次订单明细超 50 |
| 400 | `ADDRESS_LIMIT_EXCEEDED` | 地址超 20 条 |
| 400 | `FAVORITE_LIMIT_EXCEEDED` | 收藏超过 500 个（v2.0） |
| 400 | `CATEGORY_DEPTH_EXCEEDED` | 分类超过两级（v2.0 起不再使用：分类一级平铺） |
| 400 | `UPLOAD_INVALID_TYPE` | 图片格式不支持 |
| 401 | `AUTH_UNAUTHORIZED` | 未登录 / 令牌缺失或无效 / 令牌域不匹配 |
| 401 | `AUTH_TOKEN_INVALID` | 刷新令牌无效或过期 / 令牌版本失效 |
| 401 | `AUTH_INVALID_CREDENTIALS` | 邮箱 / 用户名或密码错误，旧密码错误 |
| 403 | `AUTH_FORBIDDEN` | 已登录但权限不足（运行需超管接口） |
| 403 | `ACCOUNT_DISABLED` | 账号已禁用 |
| 404 | `NOT_FOUND` | 通用资源不存在（公告、分类等） |
| 404 | `PRODUCT_NOT_FOUND` / `SKU_NOT_FOUND` / `CART_ITEM_NOT_FOUND` / `ADDRESS_NOT_FOUND` / `ORDER_NOT_FOUND` / `USER_NOT_FOUND` / `CATEGORY_NOT_FOUND` / `IP_NOT_FOUND` / `CHARACTER_NOT_FOUND` / `BANNER_NOT_FOUND` / `ANNOUNCEMENT_NOT_FOUND` / `TAG_NOT_FOUND` | 对应资源不存在或不可见（越权一律按不存在处理） |
| 409 | `EMAIL_ALREADY_REGISTERED` | 邮箱已注册 |
| 409 | `PRODUCT_NOT_ON_SALE` | 商品未上架 |
| 409 | `SKU_OUT_OF_STOCK` | 库存不足（`details` 给 `sku_id`, `available`） |
| 409 | `PRESALE_ENDED` | 预售商品已截单，不可加购 / 下单（`details: [{sku_id, presale_end_at}]`）（v2.0） |
| 409 | `ORDER_EXPIRED` | 订单已过期（已关闭并回补） |
| 409 | `ORDER_ALREADY_PAID` | 订单已支付，勿重复支付 |
| 409 | `ORDER_STATUS_NOT_ALLOWED` | 当前状态不允许该操作 |
| 409 | `REFUND_ALREADY_REQUESTED` | 退款申请中，勿重复提交 |
| 409 | `REFUND_NOT_ALLOWED` | 当前退款状态不允许申请 |
| 409 | `REFUND_NOT_REQUESTED` | 订单没有待审核的退款申请 |
| 409 | `CATEGORY_HAS_PRODUCTS` / `CATEGORY_NAME_EXISTS` | 分类被商品引用不可删除 / 分类名称重复（v2.0；`CATEGORY_HAS_CHILDREN` 不再使用） |
| 409 | `IP_IN_USE` / `CHARACTER_IN_USE` | IP / 角色被引用 |
| 409 | `TAG_NAME_EXISTS` / `IP_NAME_EXISTS` / `CHARACTER_NAME_EXISTS` | 名称重复 |
| 409 | `PRODUCT_HAS_ORDERS` / `PRODUCT_DELETE_NOT_ALLOWED` | 商品有订单引用 / 非草稿不可删 |
| 409 | `PRODUCT_STATUS_NOT_ALLOWED` | 商品状态流转不允许 |
| 409 | `BANNER_LIMIT_EXCEEDED` | 启用轮播超 10 个 |
| 409 | `ADMIN_USERNAME_EXISTS` | 管理员用户名重复 |
| 409 | `CANNOT_MODIFY_SELF` / `LAST_SUPER_ADMIN` | 不能禁用 / 降级自己；必须保留至少一个启用超管 |
| 413 | `UPLOAD_TOO_LARGE` | 图片超 5 MB |
| 422 | `SETTING_INVALID` | 站点设置键值非法（`details: [{key, msg}]`） |
| 422 | `VALIDATION_ERROR` | 请求体校验失败（FastAPI 默认 422 亦转换为此码） |
| 429 | `RATE_LIMITED` | 登录 / 注册失败次数过多 |
| 500 | `INTERNAL_ERROR` | 服务端异常（不泄露堆栈；记录请求 ID 到日志） |

> 约定：所有 404 不区分「不存在」与「无权访问」（订单、地址、购物车条目等用户资源）；后台接口的「已登录但角色不足」返回 403。

---

## 6. 前后端对接备注

1. 前端统一封装请求层：注入 `Authorization`；收到 `401 AUTH_UNAUTHORIZED` / `AUTH_TOKEN_INVALID` 时用 `refresh_token` 调对应域的 `/auth/refresh` 重放一次，仍失败则清空令牌并跳登录页。
2. 结算页与收银台必须使用服务端返回金额与 `server_time + expire_at` 倒计时；提交订单前生成 `client_token` 并随表单保存，重试时复用。
3. 401 与 403 的区分：前台令牌失效走刷新；`ACCOUNT_DISABLED` 直接登出并提示。
4. 图片 URL 为相对路径，前端按 `VITE_API_BASE_URL` 拼接；生产环境可改由 Nginx / CDN 同域托管 `/uploads`。
5. 列表页筛选与分页状态放 URL query，保证可刷新、可回退（见《页面清单》路由参数约定）。
6. v2.0 前台实际使用的筛选参数：周边商城 `keyword / category_id / sort / page / page_size`；预售专区 `tab / page / page_size`；我的订单 `status / page / page_size`（`closed` 同时返回 `cancelled` 与 `refunded`）。
7. 预售截单相关提示统一由前端根据错误码 `PRESALE_ENDED` 与字段 `presale_ended` 处理：列表 / 卡片标「已截单」，详情隐藏购买按钮，购物车项置灰，试算 / 提交失败弹出说明并引导返回。
8. 收藏按钮状态以 `ProductDetail.is_favorited` 初始化，操作成功后就地更新；`/favorites` 列表项用 `state` 决定是否可加购。
