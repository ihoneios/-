# 次元小铺（acg-mall）后端 · 本地运行说明

> 数据库口径：**v3.0**（《动漫周边商城数据库设计文档》+ `docs/sql/schema_sqlite.sql`）。
> 阶段一～阶段四（数据库骨架、鉴权、商品/分类/上传/内容/收藏、交易主链路与后台看板）已完成，全部业务接口冻结（69 个 OpenAPI path），路由表见 `app/api/router.py`。
> 阶段五（前台页面 S01–S14）与阶段六（后台页面 A01–A09 + 扩展页，Ant Design v5 迁移）均已完成（前端 `typecheck` / `build` 通过，无头 Chrome 后台走查 28/28）。
> 阶段七（联调与验收）已完成（2026-12-24）：后端代码与测试未变（`pytest` 75 项全绿）；真实库副本上 API 全链路 108/108、数据对账 0 异常、浏览器 UI 全链路与 53 页截图走查通过；详见 `docs/阶段报告/阶段七-联调与验收.md`。

## 1. 环境准备（在 `backend/` 目录）

```bash
python -m venv .venv
.venv/Scripts/python.exe -m pip install --no-cache-dir -r requirements.txt   # Windows
# macOS / Linux: source .venv/bin/activate && pip install --no-cache-dir -r requirements.txt
```

本地配置（可选）：复制 `.env.example` 为 `.env`，按需改 `DATABASE_URL` / `JWT_SECRET` / `UPLOAD_DIR`。
不建 `.env` 时默认连 `backend/acg_mall.db`，`ENV=development`。

## 2. 建库的三条路径（按场景选一条）

| 场景 | 做法 |
|---|---|
| **新库（推荐，与 DDL 完全等价）** | `alembic upgrade head`，或直接执行 `docs/sql/schema_sqlite.sql` / `schema_postgres.sql` |
| **旧 v2.0 库升级** | `python docs/sql/migrate_v2_to_v3.py --src acg_mall.v2.bak.db --dst acg_mall.db`（带数据迁移与校验），随后 `alembic stamp head` |
| **已有 v3.0 库但没迁移记录** | 仅 `alembic stamp head`（不要 `upgrade`，会重复建表） |

Alembic 收敛为**单一基线版本** `3f8c1d2a9b47`（v3.0）。v2.0 的两个历史迁移（`b4d7a243d624`、`c1f0a9b2d7e4`）已移入 `legacy_v2/alembic_versions/`，**不再参与运行**（Alembic 会递归扫描 `alembic/versions/`，放子目录会导致父版本找不到而报错）。

```bash
alembic upgrade head     # 空库建到 v3.0
alembic downgrade base   # 回退到空库（仅保留 alembic_version）
alembic current          # 当前版本，应为 3f8c1d2a9b47
```

> ⚠️ `alembic revision --autogenerate` **不会**生成两类对象：列内匿名 `CheckConstraint`（`schema_sqlite.sql` 中的列级 `CHECK (...)`）与表达式索引（`text("col DESC")` 这类列）。新增 / 修改模型后请人工核对这两项，并跑 `pytest tests/test_alembic_baseline.py`（与 DDL 做结构零差异断言）。

## 3. 种子数据（幂等，可重复执行）

```bash
.venv/Scripts/python.exe scripts/seed.py
```

输出「本次新建：…」为 0 即表示无缺口。演示账号：

| 角色 | 账号 | 口令 |
|---|---|---|
| 超管 | `admin` | `Admin@123456` |
| 运营 | `operator` | `Operator@123456` |
| 买家 | `demo@example.com` | `Demo@123456` |

说明：设置按 key 补、账号按 email / username 判重、分类按 parent+name 判重、商品按 title 判重、公告按 title 判重；**轮播若库中已有任何一条则整体跳过**（避免与旧库数据叠加超过启用上限）。

## 4. 启动与自检

```bash
.venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000
```

- 健康检查：`GET http://127.0.0.1:8000/health`（`/api/v1/health` 同一实现）→ `{"status":"ok","env":"development","version":"3.0.0"}`
- 接口文档：`http://127.0.0.1:8000/docs`
- 静态图片：`/uploads/**` 映射到 `UPLOAD_DIR`（默认 `backend/uploads`）

### 鉴权（阶段二已冻结）

- 前台：`POST /api/v1/auth/register|login|refresh`、`GET /api/v1/auth/me`、`PATCH /api/v1/users/me`、`PUT /api/v1/users/me/password`（`scope=user`）。
- 后台：`POST /api/v1/admin/auth/login|refresh`、`GET /api/v1/admin/auth/me`、`PUT /api/v1/admin/auth/password`（`scope=admin`）；超管专属 `/api/v1/admin/accounts`、`/api/v1/admin/audit-logs`。
- v3.0 管理员与买家同在 `users` 表，按 `role` 区分；JWT 带 `scope / role / ver`，每次请求回库校验 `role / status / token_version`。禁用、降级、改密、重置密码均递增 `token_version` 使旧令牌立即失效。
- 限流：登录失败按账号 + IP 双维度 5 次 / 10 分钟；注册按同 IP 10 次 / 10 分钟；触发返回 `429 RATE_LIMITED` + `Retry-After`（进程内存储，多实例需换 Redis）。

### 商品 / 分类 / 内容 / 上传 / 收藏（阶段三已冻结）

- 公开：`/home`（6 字段）、`/settings/public`、`/categories`（两级树，`level` 为生成列只读）、`/banners`、`/announcements`、`/products`、`/products/{id}`、`/presale?tab=presale|new`、`/favorites`；`/ips`、`/tags` 已移除。
- 后台：`/admin/categories`、`/admin/products`、`/admin/skus/{id}/stock`、`/admin/uploads/images`、`/admin/banners`、`/admin/announcements`、`/admin/settings`（PUT 仅超管）。
- 接口字段沿用 `studio_name / description`，对应数据库 `products.circle_name / detail_html`；轮播用 `theme / eyebrow / sub_copy / link_type`（无 `image_url`）。
- 商品保存、SKU 库存调整后调用 `recalc_product_summary` 重算 `price_min / price_max / stock_total / has_unlimited_stock`；库存类变更不刷新 `products.updated_at`。
- 上传 `POST /admin/uploads/images`：Pillow 按文件头识别 JPEG/PNG/WEBP、≤5 MB、≤4000 万像素，落盘 `UPLOAD_DIR/YYYYMM/<uuid>.<ext>`，静态挂载 `/uploads`。
- 所有后台写操作（分类 / 商品 / 库存 / 轮播 / 公告 / 设置）在同一事务内写 `admin_audit_logs`。

### 交易 / 后台看板（阶段四已冻结）

- 前台：`/cart`（U17–U22，含游客合并与失效项清理）、`/addresses`（U23–U27）、`/orders`（U28–U35，含 `/preview`、模拟支付、取消、确认收货、退款申请）。
- 后台：`/admin/orders`（A29–A36，含发货 / 退款审核 / 关闭 / 完成 / 备注）、`/admin/inventory-logs`（A37）、`/admin/customers`（A38–A40，仅 `role='user'`）、`/admin/dashboard/overview`（A05，含 `product_count / order_count`）。
- 下单按 `(user_id, client_token)` 幂等、条件扣库存防超卖、`stock_deducted=1 AND restocked=0` 保证回补只一次；库存变动同事务写 `inventory_logs` 并重算 `products.stock_total`；四条对账 SQL 返回空集。
- 超时关单：`main.py` lifespan 每 60 秒扫描一次（可用 `ORDER_CLOSER_ENABLED` / `ORDER_CLOSER_INTERVAL_SECONDS` 调整；`ENV=test` 时不启动），支付 / 取消 / 下单 / 后台列表入口亦有兜底。

## 5. 测试

```bash
.venv/Scripts/python.exe -m pytest          # 阶段四：75 passed（结构 4 + 种子 7 + Alembic 1 + 健康检查 4 + 鉴权 23 + 商品分类/内容/上传/收藏 18 + 交易 18）
.venv/Scripts/python.exe docs/sql/verify_sqlite.py   # 在项目根目录跑：139/139
```

- 测试库由 `docs/sql/schema_sqlite.sql` 现场建立（不再 `create_all`），每次用例前重建。
- 临时文件用 `conftest.py` 的 `work_tmp` fixture，**不要用 pytest 自带 `tmp_path`**（它会在下次运行时清理系统 Temp 旧目录，在本项目的受限环境下会被拦截）。
- `tests/schema_utils.py` 提供结构签名抽取：`signature(conn)` / `diff_signatures(expected, actual)` / `totals(sig)`，后续阶段的迁移与模型改动都用它做对拍。

## 6. 目录约定

```
backend/
├── app/
│   ├── api/router.py      # v3.0 路由汇总（阶段二～四全部挂载）
│   ├── core/              # config / errors / security / rate_limit / timeutil / deps / defaults
│   ├── db/                # base（命名约定 + NOW_SQL）/ session（SQLite PRAGMA）/ types（IdType/JSONType/UTCDateTime/BoolType）
│   ├── models/            # 17 表 ORM，与 DDL 逐项等价
│   ├── schemas/           # common / auth / admin_ops / catalog / content / trade / admin_trade
│   └── services/          # audit / auth / admin_account / taxonomy / product / catalog / favorite /
│                          # settings / upload / admin_content / pricing / cart / address / order /
│                          # admin_order / customer / dashboard
├── alembic/versions/      # 仅 3f8c1d2a9b47（v3.0 基线）
├── legacy_v2/             # v2.0 旧实现归档（只读参考，禁止导入）
├── scripts/seed.py        # v3.0 幂等种子
└── tests/                 # 基座 + 结构/种子/Alembic/健康检查/鉴权/商品分类/内容/上传/收藏/交易
```
