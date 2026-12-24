# 次元小铺（acg-mall）· 目录结构、Python 虚拟环境与启动说明

> 课程设计演示商城（FastAPI + React），站内商品 / 社团 / 图片均为虚构示例。
> 本文件说明三端（FastAPI 后端、前台商城、后台管理）的目录对应关系、Python 虚拟环境激活命令与各端启动方式。
> 接口契约见 `docs/API.md`，数据库设计以 v3.0 为准，原型见 `prototype/`，各阶段验收见 `docs/阶段报告/`。

---

## 1. 三部分工程与目录对应关系

预期的三目录为 `api/`（FastAPI 后端）、`frontend/`（前台商城）、`backend/`（后台管理）。经确认本项目**保持现有目录不变**，实际对应关系如下：

| 业务组成 | 现有目录 | 技术栈 | 启动后访问 |
|---|---|---|---|
| **FastAPI 后端**（原计划 `api/`） | `backend/`（已含虚拟环境 `backend/.venv`） | Python 3.11+（当前 3.13.14）· FastAPI · SQLAlchemy 2 · SQLite | `http://127.0.0.1:8000/api/v1`，接口文档 `/docs`，健康检查 `/health` |
| **前台商城**（`frontend/`） | `frontend/`（路由 `/`、`/products`、`/cart`、`/checkout`、`/orders`、`/account` 等） | React 18 · Vite 6 · Tailwind CSS · React Query · Zustand | `http://localhost:5173/` |
| **后台管理**（原计划 `backend/`） | **同一个 `frontend/` 工程的 `/admin/*` 路由** | React 18 · Vite 6 · Ant Design v5 | `http://localhost:5173/admin/login` |

> 前台与后台是同一个 Vite 工程的两个路由域（共用类型、API 封装与工具库），**只需启动一个前端进程**即可同时访问前台和后台，不需要为后台单独起服务。前端开发服务器会把 `/api`、`/uploads` 代理到 `http://127.0.0.1:8000`（见 `frontend/vite.config.ts`）。

```
D:/项目实战档
├── backend/                 # ★ FastAPI 后端（对应原计划 api/）
│   ├── app/                 #   路由 api/v1、服务 services、模型 models、schema、core
│   ├── alembic/  scripts/  tests/  uploads/
│   ├── acg_mall.db          #   默认 SQLite 数据库（v3.0，含演示数据）
│   ├── requirements.txt     #   Python 依赖
│   ├── .venv/               #   Python 虚拟环境（本说明第 2 节）
│   └── README.md            #   后端详细说明（建库 / 种子 / 测试 / 环境变量）
├── frontend/                # ★ 前台商城 + 后台管理（同一 Vite 应用）
│   ├── src/pages/storefront/  # 前台页面 S01–S14
│   ├── src/pages/admin/       # 后台页面 A01–A09 + 扩展页（Ant Design v5）
│   ├── src/api/  src/stores/  src/lib/  src/components/  src/styles/
│   ├── vite.config.ts         # 端口 5173，代理 /api、/uploads → 8000
│   └── package.json
├── docs/                    # 需求 / 数据库 / 接口 / 技术文档 / 阶段报告
├── prototype/               # 高保真原型（storefront.html、admin.html）
└── README.md                # 本文件
```

---

## 2. Python 虚拟环境（沿用 `backend/.venv`）

当前已存在且可用的虚拟环境：**`backend/.venv`**，Python **3.13.14**，已按 `backend/requirements.txt` 安装依赖（fastapi 0.168.4、uvicorn、sqlalchemy 2.1.10、pydantic 2.14.4、PyJWT、bcrypt、pillow、pytest 9.2.0 等）。

### 2.1 激活命令（在项目根目录 `D:/项目实战档` 执行）

**Git Bash（Windows）**

```bash
source backend/.venv/Scripts/activate
```

**PowerShell**

```powershell
.\backend\.venv\Scripts\Activate.ps1
```

**cmd（命令提示符）**

```bat
backend\.venv\Scripts\activate.bat
```

**macOS / Linux（如把工程拷到类 Unix 系统）**

```bash
source backend/.venv/bin/activate
```

激活成功后命令行前面会出现 `(.venv)`，可用 `python -V` 确认指向 3.13.14；退出虚拟环境执行 `deactivate`。

> 说明：
> - **不激活也可运行**：直接使用 `backend/.venv/Scripts/python.exe -m uvicorn ...` / `-m pip ...`（本文件与 `backend/README.md` 的命令都兼容这两种方式）。
> - PowerShell 若提示「禁止运行脚本」，先在当前窗口执行 `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`，再执行 `Activate.ps1`；或改用 Git Bash / cmd。

### 2.2 如果需要重建虚拟环境（在 `backend/` 目录）

```bash
cd backend
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt    # Windows
# macOS / Linux: .venv/bin/python -m pip install -r requirements.txt
```

---

## 3. 每个目录的启动方式

推荐启动顺序：**先启动 `backend/`（8000）→ 再启动 `frontend/`（5173）**。

### 3.1 FastAPI 后端：`backend/`（原计划 `api/`）

```bash
cd backend
# 方式 A：先激活虚拟环境（Git Bash: source .venv/Scripts/activate）
.venv/Scripts/activate
uvicorn app.main:app --reload --port 8000

# 方式 B：不激活，直接用虚拟环境解释器
.venv/Scripts/python.exe -m uvicorn app.main:app --reload --port 8000
```

- 启动参数 `--reload` 仅开发时使用（改代码自动重载）；生产/演示可用 `.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`。
- 默认连接 `backend/acg_mall.db`（`sqlite:///./acg_mall.db`，需在 `backend/` 目录下启动）；重置 / 种子数据见 `backend/README.md` §2、§3。
- 常用自检：
  - 健康检查：`curl http://127.0.0.1:8000/health` → `{"status":"ok","env":"development","version":"3.0.0"}`
  - 接口文档：`http://127.0.0.1:8000/docs`
  - 图片静态目录：`/uploads/**` → `backend/uploads`
- 后端测试：`.venv/Scripts/python.exe -m pytest`（75 passed）。
- 常用环境变量（详见 `backend/README.md`）：`DATABASE_URL`（默认 `sqlite:///./acg_mall.db`）、`ORDER_CLOSER_ENABLED=false`（关闭 60 秒超时关单扫描）、`ORDER_CLOSER_INTERVAL_SECONDS`、`UPLOAD_DIR`、`JWT_SECRET`、`ENV`。
- 首次启动前若没有 `backend/acg_mall.db`：先建表（`alembic upgrade head` 或 `docs/sql/schema_sqlite.sql`）再执行 `.venv/Scripts/python.exe scripts/seed.py` 写入演示数据，步骤见 `backend/README.md`。

### 3.2 前台商城：`frontend/`（路由 `/`）

```bash
cd frontend
npm install          # 首次或依赖变更后执行
npm run dev          # 启动开发服务器 → http://localhost:5173/
```

- 前台路由：`/` 首页、`/products` 商品列表、`/products/:id` 商品详情、`/presale` 预售专区、`/cart` 购物车、`/checkout` 结算（需登录）、`/pay/:orderNo` 模拟收银台、`/orders` 我的订单、`/account` 我的账户、`/account/addresses` 收货地址、`/account/favorites` 我的收藏、`/login` 登录、`/register` 注册。
- 前端已配置代理：`/api`、`/uploads` → `http://127.0.0.1:8000`，因此**必须先启动后端**，否则页面会提示接口错误。
- 节点环境：已用 Node 22 / npm 10 验证；`npm run dev` 默认端口 5173，被占用时加 `-- --port 5174 --strictPort`（但后台登录与文档以 5173 为准，建议保持 5173）。

### 3.3 后台管理：`frontend/` 工程内的 `/admin/*` 路由（原计划 `backend/`）

后台管理**不需要单独启动**：按 3.2 启动 `npm run dev` 后直接访问：

- 登录页：`http://localhost:5173/admin/login`（登录成功进入 `/admin/dashboard`）
- 页面：`/admin/dashboard` 数据看板、`/admin/products` 商品管理（`/admin/products/new`、`/admin/products/:id/edit`）、`/admin/categories` 分类管理、`/admin/orders` 订单管理（`/admin/orders/:orderNo` 详情）、`/admin/customers` 用户管理（超管多一个「管理员账号」Tab）、`/admin/banners` 首页轮播管理、`/admin/inventory` 库存流水、`/admin/announcements` 公告管理、`/admin/settings` 站点设置、`/admin/accounts` 管理员账号（仅超管）、`/admin/audit-logs` 操作日志（仅超管）。
- 权限：运营（operator）访问超级管理员专属页面会看到 403 页；站点设置为只读视图。

### 3.4 生产构建（可选，前台后台一起打包）

```bash
cd frontend
npm run typecheck    # TypeScript 检查（应为 0 错误）
npm run build        # 产物输出到 frontend/dist
npm run preview      # 预览构建产物 → http://localhost:4173（同样代理 /api、/uploads → 8000）
```

---

## 4. 演示账号

| 角色 | 账号 | 密码 | 登录入口 |
|---|---|---|---|
| 超级管理员（显示名「店主」） | `admin` | `Admin@123456` | 后台登录页，可点「填入超管」 |
| 运营（显示名「小运营」） | `operator` | `Operator@123456` | 后台登录页，可点「填入运营」；不可访问管理员账号 / 操作日志 |
| 演示买家（昵称「小星」） | `demo@example.com` | `Demo@123456` | 前台登录页，可点「一键填入」 |

---

## 5. 端口一览

| 端口 | 服务 | 说明 |
|---|---|---|
| 8000 | FastAPI（uvicorn） | `/api/v1/**`、`/docs`、`/health`、`/uploads/**` |
| 5173 | Vite 开发服务器（**前台 + 后台**） | `/` 前台商城、`/admin/*` 后台管理；代理 `/api`、`/uploads` 到 8000 |
| 4173 | Vite 预览服务器（可选） | `npm run preview` 预览 `dist/` |

---

## 6. 常见问题

- **前台页面接口全部失败 / 图片 404**：后端未启动或不在 8000 端口；先起 `backend/` 再刷新前端。
- **8000 被占用**：给 uvicorn 换端口时需同步改 `frontend/vite.config.ts` 中 `server.proxy` 与 `preview.proxy` 的 `target`。
- **后台登录成功但页面报 401/403**：确认该账号角色（运营看不到管理员账号 / 操作日志属于预期行为）；令牌失效会自动刷新或跳回 `/admin/login`。
- **修改了后端代码不生效**：启动 uvicorn 时加 `--reload`，或重启后端进程。
- **想清空演示数据**：参考 `backend/README.md` §2 重新建库并执行 `scripts/seed.py`（请先备份 `backend/acg_mall.db`）。
