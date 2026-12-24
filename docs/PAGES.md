# 次元小铺（acg-mall）页面清单

| 项目 | 内容 |
|---|---|
| 文档版本 | v2.0（2026-12-23，替代 v1.0）；**阶段七审校（2026-12-24）：正文 P16–P18、A10、A11–A21、标记与商品扩展字段为旧版口径，实际实现以本文顶部「阶段七修订摘要」与 `frontend/src/app/router.tsx` 为准** |
| 前端形态 | 前台：移动端优先的响应式 H5（单页应用）；后台：PC 端管理系统（同一 SPA 内 `/admin` 独立布局与路由守卫，基于 Ant Design v5） |
| 技术栈 | 前台：React 18 + TypeScript + Vite + React Router v6 + TanStack Query v5 + Zustand（登录态 / 游客购物车）+ Tailwind CSS；后台：React + **Ant Design v5**（`antd` + `@ant-design/icons`）+ 布局参考 Ant Design Pro；图表 Recharts；Markdown 渲染 `react-markdown` + `rehype-sanitize` |
| 关联文档 | [PRD](./PRD.md) · [数据模型](./DATA_MODEL.md) · [接口清单](./API.md) |

> **阶段七修订摘要（2026-12-24，验收审校）**——正文 v2.0 页面清单与下面实际实现存在差异，逐段全文重写不在本次验收范围；实际路由与权限以 `frontend/src/app/router.tsx` 为准：
>
> - **已删除的页面与路由**：`/announcements`（P16）、`/announcements/:id`（P17）、`/about`（P18）于阶段五移除；A10 `/admin/ips`（IP 与角色管理）与 A11–A21 扩展页、商品编辑「关联 IP / 角色 / 标签」分组及 `GET /admin/ips`、`GET /admin/tags` 于阶段六移除（数据库 v3.0 已删 `ips`、`characters`、`tags`、`product_tags` 与 `admin_users`）。
> - **前台实际路由**：`/`、`/products`、`/products/:id`、`/presale`（`?tab=presale|new`，新增）、`/cart`、`/checkout`（需登录）、`/pay/:orderNo`、`/pay-result/:orderNo`、`/orders`、`/orders/:orderNo`、`/account`（新增）、`/account/addresses`（新增）、`/account/favorites`（新增）、`/login`、`/register`（独立全屏）、`*` 404；页面代号 S01–S14。
> - **后台实际路由**（均需管理员，`/admin` 为 Ant Design v5 布局，索引重定向 `/admin/dashboard`）：`/admin/login`、`/admin/dashboard`、`/admin/products`、`/admin/products/new`、`/admin/products/:id/edit`、`/admin/categories`、`/admin/orders`（`?tab=refund` 等筛选）、`/admin/orders/:orderNo`（`?refund=1` 自动打开退款审核）、`/admin/inventory`、`/admin/customers`（`?tab=admins` 管理员账号、`?tab=logs` 操作日志，仅超管可见/可访问）、`/admin/banners`、`/admin/announcements`、`/admin/settings`、`/admin/accounts`（仅超管）、`/admin/audit-logs`（仅超管）、`/admin/forbidden`（403）、`*` 404。运营越权访问受控页跳 `/admin/forbidden`。
> - **交互与字段口径**：结算页提交订单为模拟下单（`client_token` 幂等）；`/pay/:orderNo` 支付成功后停留在本页切换成功态（不自动跳转），`/pay-result/:orderNo` 可单独访问；订单退款审核前 `refund.amount` 为 0；商品详情库存字段为 `total_stock`；首页看板 `order_count = paid_order_count = 区间内支付成功订单数`（已退款/已取消不计）。
> - 验收证据：`docs/阶段报告/阶段七-联调与验收.md`（API 108/108、UI 链路 22/23 + 1 项脚本误判复核、53 页截图走查 53/53、数据对账 0 异常）。

---

## 1. 全局约定

### 1.1 路由总表

**前台（Storefront）**

| 编号 | 路由 | 页面 | 访问权限 | 备注 |
|---|---|---|---|---|
| P01 | `/` | 首页 | 公开 | 轮播、分类入口、新品推荐、热销商品、预售商品入口 |
| P02 | `/products` | 周边商城 | 公开 | 分类筛选、搜索、排序、分页写入 URL query |
| P03 | `/products/:id` | 商品详情 | 公开 | 收藏、加购、立即购买 |
| P04 | `/presale` | 预售专区 | 公开 | `?tab=presale|new&page=`；预售中、新品现货、预售说明 |
| P05 | `/cart` | 购物车 | 公开 | 游客展示本地购物车；登录用户走服务端 |
| P06 | `/checkout` | 确认订单 | 需登录 | `?mode=cart` 或 `?mode=buy&sku_id=8&quantity=1`；未登录跳 `/login?redirect=...` |
| P07 | `/pay/:orderNo` | 收银台 | 需登录 | 已支付 / 已关闭自动跳 `/pay-result/:orderNo` |
| P08 | `/pay-result/:orderNo` | 支付结果 | 需登录 | 状态以订单详情接口为准 |
| P09 | `/orders` | 我的订单 | 需登录 | `?status=all|pending_payment|paid|shipped|completed|closed&page=` |
| P10 | `/orders/:orderNo` | 订单详情 | 需登录 | |
| P11 | `/login` | 登录 | 游客 | 已登录访问自动跳首页或 `redirect` |
| P12 | `/register` | 注册 | 游客 | |
| P13 | `/account` | 我的 | 需登录 | 个人中心（我的订单 / 收货地址 / 我的收藏入口） |
| P14 | `/account/addresses` | 收货地址管理 | 需登录 | 新增 / 编辑用底部弹层 |
| P15 | `/account/favorites` | 我的收藏 | 需登录 | 取消收藏、去详情、加购 |
| P16 | `/announcements` | 公告列表（次级） | 公开 | 页脚 / 我的入口 |
| P17 | `/announcements/:id` | 公告详情（次级） | 公开 | |
| P18 | `/about` | 关于与售后（次级） | 公开 | 站点信息、客服、免责声明、备案号 |
| P19 | `*` | 404 | 公开 | 「回首页 / 去逛逛」 |

**后台（Admin，前缀 `/admin`）**

| 编号 | 路由 | 页面 | 权限（最低角色） | 菜单归属 |
|---|---|---|---|---|
| A01 | `/admin/login` | 后台登录 | 公开（已登录跳看板） | — |
| — | `/admin` | 重定向 `/admin/dashboard` | 运营 | — |
| A02 | `/admin/dashboard` | 数据看板 | 运营 | 主模块 |
| A03 | `/admin/categories` | 分类管理 | 运营 | 主模块 |
| A04 | `/admin/products` | 商品管理 · 列表 | 运营 | 主模块 |
| A05 | `/admin/products/new`、`/admin/products/:id/edit` | 商品管理 · 新建 / 编辑 | 运营 | 主模块（不进侧边栏高亮） |
| A06 | `/admin/orders` | 订单管理 · 列表 | 运营 | 主模块 |
| A07 | `/admin/orders/:orderNo` | 订单管理 · 详情 | 运营 | 主模块 |
| A08 | `/admin/customers` | 用户管理（Tab：用户列表 / 管理员账号） | 运营（管理员账号 Tab 仅超管） | 主模块 |
| A09 | `/admin/banners` | 首页轮播管理 | 运营 | 主模块 |
| A10 | `/admin/ips` | IP 与角色管理 | 运营 | 扩展功能 |
| A11 | `/admin/tags` | 标签管理 | 运营 | 扩展功能 |
| A12 | `/admin/inventory` | 库存流水 | 运营 | 扩展功能 |
| A13 | `/admin/announcements` | 公告管理 | 运营 | 扩展功能 |
| A14 | `/admin/settings` | 站点设置 | 运营只读 / 超管可改 | 扩展功能 |
| A15 | `/admin/audit-logs` | 操作日志 | 超管 | 扩展功能 |
| A16 | `/admin/*` 其他 | 后台 404；越权 403 | 运营 | — |

> 兼容：`/admin/accounts` 重定向到 `/admin/customers?tab=admin`；`/admin/accounts` 守卫为超管。

### 1.2 前台布局（主导航 5 项）

- **移动端（< 768px）**：顶部吸顶栏（站名 / Logo + 搜索入口，点击搜索进 `/products?focus=search` 聚焦）；底部固定 Tab Bar **5 项**：首页（`/`）、周边商城（`/products`）、预售专区（`/presale`）、购物车（`/cart`，角标 = 购物车总件数）、我的（`/account`，未登录跳 `/login?redirect=/account`）。当前路由对应 Tab 高亮（详情 / 结算等子页高亮所属 Tab 或不高亮）。
- **桌面端（≥ 1024px）**：顶部导航左侧 Logo + 5 项（首页、周边商城、预售专区、购物车、我的），右侧搜索框 + 购物车入口（角标）+ 登录 / 头像；内容区最大宽度 1200px 居中；不显示底部 Tab Bar。未登录点「我的」进登录页，已登录进 `/account` 并可通过页面内菜单进入订单 / 地址 / 收藏。
- 页脚（所有前台页面底部）：站名、关于与售后、公告、客服联系方式、免责声明入口、备案号；并有一行固定说明「站内商品名称、社团与图片均为虚构示例，仅用于课程设计演示」。
- 页面切换自动回到顶部；列表页返回时保留滚动位置与筛选条件（query 驱动）。

### 1.3 后台布局（Ant Design）

- 布局：`Layout`（`Sider` 宽 220px 可折叠 + `Header` + `Content`），参考 Ant Design Pro。
- `Sider`：顶部 Logo / 站名「次元小铺 · 后台」；`Menu` 分组：
  - **主模块**：数据看板、分类管理、商品管理、订单管理、用户管理、首页轮播管理；
  - **扩展功能**：IP 与角色、标签、库存流水、公告管理、站点设置、操作日志（仅超管可见）。
  - 运营不渲染「操作日志」；「用户管理」保留（页内「管理员账号」Tab 仅超管可见）。
- `Header`：左侧折叠按钮 + `Breadcrumb`（首页 / 当前模块 / 详情，详情页带上级可点）；右侧当前管理员显示名 + 角色 `Tag`、修改密码（Modal）、退出登录（`Popconfirm` / `Modal.confirm`）。
- `Content`：浅灰底 + 白色卡片；表格页统一「筛选区（`Form` 行内 / 栅格）+ 操作区 + `Table` + 分页」结构；表单页统一「分组卡片 + 右侧吸顶操作卡」；详情页统一「页头描述 + 左右两列 `Card` / `Descriptions`」。最小适配宽度 1280px。
- 权限：`RequireAdmin` 未登录跳 `/admin/login?redirect=`；`RequireSuperAdmin` 不足时渲染 403 页（`Result status="403"`），不跳转，菜单不渲染对应项。
- 反馈：统一使用 Ant Design `App`（`message` / `modal` / `notification`）与 `Popconfirm`；表格加载用 `Table loading`，页面级加载用 `Skeleton`；空状态用 `Empty`；接口错误用 `message.error(message)`。

### 1.4 通用状态与组件

| 场景 | 约定 |
|---|---|
| 加载 | 前台首屏骨架；后台表格 `loading` / 表单页 `Skeleton`；按钮提交中 loading 并禁用，防重复点击 |
| 空状态 | 前台：图标 + 一句说明 + 行动按钮（「去逛逛」「清空筛选」）；后台：`Empty` + 说明（必要时带新增按钮） |
| 错误 | 接口错误在顶部 Toast / `message.error` 展示 `message`；`SKU_OUT_OF_STOCK` 附加刷新商品 / 购物车；`PRESALE_ENDED` 提示已截单并引导回购物车 / 详情；页面级加载失败展示重试块 |
| 确认 | 删除、取消订单、确认收货、发货、退款审核、上下架、重置密码、禁用用户均弹确认框 |
| 登录失效 | `401` 自动刷新一次失败后清空登录态，前台跳 `/login?redirect=当前路径`，后台跳 `/admin/login` |
| 后台权限不足 | 403 页 + 返回看板按钮 |
| 金额展示 | 前台 `PriceText`：分转元，两位小数，`¥` 前缀，划线价灰色删除线；后台 `formatMoney` 元（`toFixed(2)`），输入时元 ↔ 分两位小数换算 |
| 时间展示 | 统一 `formatDateTime`（本地时区）；相对时间仅用于倒计时；预售截单时间展示到分钟（`yyyy-MM-dd HH:mm`） |
| 图片 | 懒加载、失效占位图；上传前前端校验类型与 5 MB 大小 |

**前台通用组件**：`AppHeader`、`TabBar`（5 项）、`SearchBar`、`BannerCarousel`、`CategoryGrid`、`ProductCard`（含 现货 / 预售 / 已截单 / 售罄 标签、截单时间、预计发货月份）、`PriceText`、`ProductGallery`、`SpecSelector`、`QuantityStepper`、`SkuActionBar`（收藏 / 加购 / 立即购买）、`FavoriteButton`、`PresaleNoticeBar`、`CartItemRow`、`AddressPicker`、`AddressFormSheet`、`OrderStatusBadge`、`OrderTimeline`、`Countdown`、`EmptyState`、`ConfirmDialog`、`Toast`、`InfiniteList` / `Pagination`。

**后台通用组件（Ant Design 封装）**：`AdminLayout`、`PageHeader`（标题 + 描述 + 右侧操作）、`FilterBar`（`Form` + `Space`）、`DataTable`（`Table` + 分页 + URL 同步）、`StatusTag`（`Tag`）、`ImageUploader` / `MultiImageUploader`（`Upload` + 拖拽排序 + 设封面）、`MarkdownEditor`（`Input.TextArea` + 预览切换）、`SpecEditor`、`SkuMatrixEditor`、`StatCard`（`Statistic` + `Card`）、`TrendChart`、`StatusPieChart`、`FormDrawer`（`Drawer`）、`ConfirmPop`（`Popconfirm` / `Modal.confirm`）。

### 1.5 游客购物车（本地）约定

- 存储键：`acg_guest_cart`，数组 `{ sku_id, product_id, title, specs_text, price, image_url, stock, unlimited_stock, sale_mode, presale_end_at, estimated_ship_at, quantity, added_at }`（加购时快照，仅用于展示）。
- 详情页加购时：未登录写入本地并合并同 SKU 数量（上限 99，超出提示）；已登录调 `POST /cart/items`。已截单预售商品不可加购。
- 购物车页未登录：展示本地快照列表，顶部提示「登录后价格与库存以实际为准」，可改数量 / 删除 / 清空；点「去结算」跳 `/login?redirect=/cart`。
- 登录成功（含注册）后：若本地购物车非空，先调 `POST /cart/merge`，成功后清空本地并刷新服务端购物车；`skipped` 中的条目用 Toast 提示「N 件商品已失效，未加入购物车」。
- 退出登录时：清空登录态，本地游客购物车保持为空（不复制服务端购物车为本地）。

### 1.6 视觉基调

| Token | 值 | 用途 |
|---|---|---|
| `brand` | `#E85D8A`（hover `#D94A79`） | 主按钮、选中态、价格强调、激活 Tab |
| `brand-soft` | `#FFF0F5` | 浅色标签底、选中背景 |
| `accent` | `#6C5CE7` | 预售标签、链接、次级强调 |
| `ink` | `#23202B` / 次要文字 `#6B6775` | 正文与辅助文字 |
| `bg` | `#FFF9FB` 页面底 / `#FFFFFF` 卡片 | |
| `border` | `#F0E4EA` | 分割线、输入框边框 |
| `success / warning / danger` | `#16A34A` / `#D97706` / `#DC2626` | 状态语义 |
| 圆角 / 间距 | 卡片 16px、按钮胶囊 999px、弹层 16px；4px 栅格 | |
| 字体 | 系统中文字体栈 + `PingFang SC` / `Microsoft YaHei`，标题加粗 600–700 | |

后台采用 Ant Design v5 默认视觉 + 品牌色 `colorPrimary: #E85D8A`、`borderRadius: 8` 的主题定制（前台与后台保持品牌色一致）。克制使用二次元元素：仅用于空状态插图、Banner 与徽标；移动端可点击区域高度 ≥ 40px。

---

## 2. 前台页面明细

### P01 首页 `/`

- **目标**：3 秒内让人知道「这里卖什么、什么在预售、什么时候截单」，并引导进分类、商品详情或预售专区。
- **区块（自上而下）**：
  1. 顶部栏：Logo / 站名（点击回首页）、搜索入口（移动端点击进 `/products?focus=search`；桌面端直接展示搜索框）。
  2. 轮播图（`BannerCarousel`）：自动播放 5s，可手动切换，点击按 `link_url` 跳转（站内路径用 Router，外链新窗口）；1 张时不显示箭头；无轮播时隐藏。
  3. 分类入口（`CategoryGrid`）：5 个一级分类（同人本、徽章挂件、色纸立牌、毛绒玩偶、其他周边），图标 / 色块 + 名称，点击进 `/products?category_id={id}`。
  4. 新品推荐：标题「新品推荐」，2 列网格（桌面 4–5 列）展示最多 8 个 `ProductCard`，右上「查看全部」进 `/products?sort=latest`。
  5. 热销商品：标题「热销商品」，同上最多 8 个，卡片显示销量，右上「查看全部」进 `/products?sort=sales`。
  6. 预售商品入口：标题「预售中」，最多 4 个预售卡片（显示截单时间与「预计 yyyy-MM 发货」），右上「查看全部预售」进 `/presale`；无预售商品时隐藏整个楼层（或展示空态文案）。
  7. 页脚。
- **接口**：`GET /home`（单请求）。
- **状态**：骨架屏；接口失败整页重试；某楼层为空则隐藏该楼层。
- **验收**：移动端首屏（375×667）无横向滚动；Banner / 分类 / 商品 / 预售入口跳转正确；首页不出现公告条与 IP 入口。

### P02 周边商城 `/products`

- **目标**：高效地按分类找商品、搜索商品并比较价格。
- **布局**：
  - 顶部：搜索框（`keyword`，回车 / 300ms 防抖提交，匹配标题、副标题、所属社团）+ 排序栏（综合 / 新品 / 销量 / 价格升序 / 价格降序）。
  - 分类筛选：移动端为横向滚动胶囊 +「筛选」弹层；桌面端为左侧固定分类列表（「全部」+ 5 个启用分类，选中高亮），单分类单选。
  - 已选条件以可关闭 Chip 展示在列表上方，附「清空筛选」。
  - 商品网格：移动端 2 列、平板 3 列、桌面 4 列；卡片含封面（角标：预售 / 现货 / 已截单 / 售罄）、标题（最多 2 行）、价格（区间或单一价，划线价）、销量；预售卡片显示「截单 MM-DD HH:mm」与「预计 yyyy-MM 发货」；已截单 / 售罄卡片仍可点进详情。
  - 加载：移动端触底加载更多；桌面分页器（页码写入 URL）。
- **URL 参数**：`keyword`、`category_id`、`sort`（`default|latest|sales|price_asc|price_desc`）、`page`、`focus=search`（聚焦搜索框）。
- **接口**：`GET /products`、`GET /categories`。
- **状态**：首次加载骨架 8 个卡片；空结果：「没有找到相关商品」+「清空筛选」；请求失败重试块。
- **验收**：任意分类 + 关键词 + 排序 + 页码刷新后结果一致；不出现 IP / 角色 / 标签 / 价格区间 / 类型等筛选项；从详情返回保留筛选与滚动位置。

### P03 商品详情 `/products/:id`

- **目标**：讲清商品信息（尤其预售截单与发货时间、规格），促成收藏、加购或立即购买。
- **布局**：
  1. 图集（移动端 1:1 轮播，右上 1/N 计数，点击全屏预览；桌面端左图右文）。
  2. 核心信息区：预售 / 现货徽标、分类；标题、副标题；价格（选中规格后为 SKU 价，否则区间价 + 划线价）；销量；所属社团；预售商品展示醒目提示卡：**「截单时间 yyyy-MM-dd HH:mm（距截单 xx:xx:xx / 已截单）」+「预计 yyyy-MM-dd 发货」**；已截单时提示卡变为灰色并显示「已截单，停止接单」。
  3. 规格选择区：每个维度一行，值以胶囊按钮呈现，缺货 / 停用组合置灰；选全后显示该 SKU 库存文案（不限量 / 有货 / 仅剩 N 件 / 售罄）与 SKU 图。
  4. 购买须知（折叠面板，默认展开）。
  5. 商品描述（`MarkdownView`，长文可折叠「展开全部」）。
  6. 相关推荐（同分类最多 4 个，横滑）。
  7. 底部吸底操作栏（移动端）：收藏图标、购物车图标（角标）、「加入购物车」「立即购买」；桌面端为页面内按钮。不展示 IP / 角色 / 标签。
- **交互**：
  - 收藏：未登录 → 跳 `/login?redirect=/products/{id}`；已登录 → 调收藏接口，图标与文案在「收藏 / 已收藏」间切换，失败回滚。
  - 加购：未选全规格提示「请选择规格」；已截单 / 售罄禁用；未登录写本地，已登录调 `POST /cart/items`；成功后 Toast「已加入购物车」+「去购物车」。
  - 立即购买：校验规格与可售状态后跳 `/checkout?mode=buy&sku_id={id}&quantity=1`。
- **接口**：`GET /products/{id}`、`POST /favorites` / `DELETE /favorites/{product_id}`、`POST /cart/items`。
- **状态**：骨架；`404 PRODUCT_NOT_FOUND` 展示「商品不存在或已下架」+ 去逛逛。
- **验收**：2 维规格切换价格与库存联动正确；已截单商品不显示可用的加购 / 立即购买按钮；游客点收藏跳登录后回到本页；Markdown 不执行脚本。

### P04 预售专区 `/presale`

- **目标**：集中查看预售商品、截单与预计发货时间，以及新品现货。
- **布局**：
  1. 页头：标题「预售专区」+ 副文案（「先下单、截单排产，预计发货时间见商品」）。
  2. **预售说明**（`PresaleNoticeBar`）：默认收起的一行横条「预售说明：截单时间、预计发货时间与退换规则」，点击展开显示 `settings.presale_notice` 全文；内容为空则隐藏。
  3. Tab（`?tab=presale|new`，默认 `presale`）：
     - **预售中**：卡片网格，展示截单时间（距截单 24 小时内显示倒计时）、预计发货月份、价格；按截单时间升序，分页 / 触底加载；空态「当前没有预售中的商品」+「去周边商城逛逛」。
     - **新品现货**：卡片带「新品」标签，展示价格与销量；按上架时间倒序；空态「近 30 天暂无新品上架」。
- **接口**：`GET /presale?tab=presale|new&page=&page_size=`、`GET /settings/public`。
- **交互**：切换 Tab 重置 `page=1` 并写入 URL；商品卡点击进详情。
- **验收**：已截单商品不出现在「预售中」；上架超过 30 天的现货不出现在「新品现货」；刷新后 Tab 与页码保持。

### P05 购物车 `/cart`

- **目标**：核对商品并进入结算。
- **布局**：
  - 列表项：勾选框（失效项禁用）、SKU 图（点击进详情）、标题、规格文案、售卖方式标签、单价、`QuantityStepper`（1–99，步进即时校验库存，超出提示）、小计、删除按钮；预售项显示截单时间 / 预计发货提示；已截单项标「已截单」。
  - 失效项：置灰 + 「已下架 / 已停用 / 已售罄 / 已截单」标签 + 不参与合计。
  - 顶部（存在失效项时）：提示条「N 件商品已失效」+「清除失效商品」（`DELETE /cart/invalid`）。
  - 底部吸底结算栏：全选、已选件数、已选小计、运费提示（「再买 ¥xx.xx 可包邮」/「已享包邮」/「运费 ¥8.00」）、去结算按钮（未选任何有效项时禁用）。
- **接口（登录）**：`GET /cart`、`PATCH /cart/items/{id}`、`DELETE /cart/items/{id}`、`DELETE /cart/invalid`；游客走本地。
- **交互**：数量 / 勾选变更乐观更新，失败回滚并 Toast；点「去结算」→ `/checkout?mode=cart`（使用服务端已勾选条目）；移除商品确认（可即时撤销 / 二次确认）。
- **状态**：空购物车「购物车还是空的」+「去逛逛」；游客提示「登录后结算，已选商品会自动合并」。
- **验收**：失效项（含已截单）不可勾选、不进入结算清单；勾选状态刷新后保留；数量不能超过可售上限。

### P06 确认订单 `/checkout`

- **访问**：需登录；未登录跳 `/login?redirect=<完整 checkout 地址>`。
- **布局**：
  1. 收货地址卡：已选地址 → 点击弹 `AddressPicker`（选择 / 新增 / 编辑）；无地址时引导新增。
  2. 商品清单：缩略图、标题、规格、单价 × 数量、小计、预售发货日期与截单提示。
  3. 买家备注：多行输入（0–200 字，带计数）。
  4. 金额明细：商品小计、运费（免运费时注明原因）、应付合计。
  5. 底部吸底栏：合计金额 + 「提交订单」（无地址时禁用并提示）。
- **数据**：地址来自 `GET /addresses`（默认选中默认地址，否则第一条）；进入页面、切换地址或来源变化后调 `POST /orders/preview`：`mode=cart` 传 `{address_id}`（省略 `cart_item_ids` 表示全部已勾选）；`mode=buy` 传 `{address_id, buy_now_items:[{sku_id, quantity}]}`。
- **交互**：`client_token` 存 `sessionStorage`，提交失败重试复用；成功清 token、失效购物车 / 订单缓存并 `navigate('/pay/' + order_no, { replace: true })`；`SKU_OUT_OF_STOCK` 弹层列明细并可「重新试算 / 返回购物车」；`PRESALE_ENDED` 弹层提示「商品已截单，无法下单」并可返回购物车 / 商品详情；`PRODUCT_NOT_ON_SALE`、`CART_ITEM_NOT_FOUND` 同理引导返回。
- **状态**：preview 加载中按钮禁用；购物车无勾选有效项时先显示空态，不调用 preview；总金额以最近一次 preview 响应为准。
- **验收**：金额与订单详情一致；切换地址后运费实时更新；连点提交只生成 1 个订单；含已截单商品的购物车无法提交。

### P07 收银台 `/pay/:orderNo`

- **布局**：倒计时卡片（「请在 mm:ss 内完成支付」，进度条）；订单号；应付金额（大字）；支付方式（固定「模拟支付（演示环境）」）；主按钮「确认支付 ¥xx.xx」；次按钮「取消订单」；链接「查看订单详情」。
- **数据**：`GET /orders/{order_no}`；倒计时用 `expire_at - server_time`。
- **状态分支**：`pending_payment` 且未过期正常展示；倒计时到 0 再拉取订单并禁用支付，提供「刷新状态」；`paid / shipped / completed` → `replace` 跳 `/pay-result/:orderNo`；`cancelled / refunded` 展示「订单已关闭」+「重新下单 / 去逛逛」；不存在显示 404 空态。
- **交互**：确认支付 → `POST /orders/{order_no}/pay`，成功跳结果页；`ORDER_EXPIRED` 刷新展示已关闭；`ORDER_ALREADY_PAID` 直接跳结果页；取消订单确认 → `POST /orders/{order_no}/cancel`。
- **验收**：倒计时结束前支付成功；跨标签页重复支付只有一个成功；刷新后状态正确。

### P08 支付结果 `/pay-result/:orderNo`

- **布局**：结果图标 + 标题（支付成功 / 已支付 / 订单已关闭 / 正在确认支付结果）+ 订单号、实付金额、支付方式、支付时间；按钮「查看订单详情」「继续逛逛」。
- **数据**：`GET /orders/{order_no}`；`paid` 及以上展示成功并跳转订单；`pending_payment` 展示「支付结果确认中」并每 2 秒轮询最多 5 次，仍为待付款提示「未收到支付结果，去收银台看看」；`cancelled / refunded` 展示已关闭。
- **验收**：直接访问已支付订单 URL 显示已支付；不信任 URL 中任何支付结果参数。

### P09 我的订单 `/orders`

- **布局**：状态 Tab（**全部、待付款、待发货、待收货、已完成、已取消**）同步 `?status=`；订单卡片列表：订单号 + 状态徽标、退款标签（退款审核中 / 已拒绝）、商品缩略图行（最多 2 件 + 共 N 件）、应付 / 实付金额、下单时间、操作按钮行；分页（移动端触底加载、桌面分页器）。
- **每卡操作**（按 `allowed_actions`）：`pay` 去支付、`cancel` 取消订单（确认弹窗）、`confirm_receipt` 确认收货（确认弹窗）、`apply_refund` 申请退款（底部弹层，原因必填 1–200 字）；固定「查看详情」。
- **接口**：`GET /orders?status=&page=&page_size=`、`POST /orders/{no}/cancel|confirm-receipt|refund`。
- **状态**：空态按 Tab 区分文案（「还没有待付款的订单」等）；操作成功后刷新列表并 Toast；`ORDER_EXPIRED` 提示已关闭并刷新。
- **验收**：`closed` Tab 同时包含已取消与已退款，卡片徽标区分「已取消 / 已退款」；「待收货」展示 `shipped` 订单；已完成订单只显示「查看详情」。

### P10 订单详情 `/orders/:orderNo`

- **布局**：
  1. 状态头部：状态文案 + 说明（待付款显示倒计时；待发货预售显示「预计 yyyy-MM-dd 发货」；待收货显示物流提示；退款中 / 已退款展示退款结果）。
  2. 收货信息卡。
  3. 商品清单（缩略图、标题、规格、单价、数量、小计、预售发货日期快照）。
  4. 金额明细：商品小计、运费、实付 / 应付金额、退款金额（如有）。
  5. 物流卡（`shipped` / `completed`）：快递公司、运单号（可复制）、发货时间（模拟发货说明：「演示环境，物流信息不实时更新」）。
  6. 退款卡（如有退款记录）：申请原因、状态、拒绝原因、退回金额。
  7. 订单信息：订单号（可复制）、下单时间、支付时间、支付方式、买家备注。
  8. 底部操作栏（移动端吸底，按 `allowed_actions`）：去支付 / 取消订单 / 申请退款 / 确认收货。
- **接口**：`GET /orders/{order_no}` + 对应操作接口。
- **验收**：`allowed_actions` 与按钮完全一致；`admin_note` 不展示给买家；已过期但仍在待付款的订单点支付提示已超时并刷新。

### P11 登录 `/login`、P12 注册 `/register`

- **登录页**：邮箱、密码（可切换明文）、「登录」、底部「还没有账号？去注册」；支持 `?redirect=` 回跳（仅站内相对路径）；顶部单独入口「管理员登录」→ `/admin/login`。
- **注册页**：邮箱、昵称（选填）、密码、确认密码；密码规则实时提示（8–32 位，含字母和数字）；成功即登录并按 `redirect` 跳转（默认回首页）。
- **错误提示**：`AUTH_INVALID_CREDENTIALS`「邮箱或密码错误」；`ACCOUNT_DISABLED`「账号已被禁用，请联系客服」；`RATE_LIMITED`「尝试次数过多，请 10 分钟后再试」；`EMAIL_ALREADY_REGISTERED` 提示并给「去登录」链接。
- **登录成功副作用**：本地购物车非空 → `POST /cart/merge` → 清空本地 → Toast 合并结果；写入登录态（`acg_auth`，含 access_token、refresh_token、user）。
- **验收**：已登录访问 `/login` 直接跳 `redirect` / 首页；`redirect` 为外链时忽略并回首页。

### P13 我的 `/account`

- **布局**：用户卡（昵称首字圆形头像、昵称、邮箱、注册时间）；订单状态快捷入口（待付款 / 待发货 / 待收货，点击跳 `/orders?status=`）；菜单列表：我的订单、收货地址、我的收藏、修改昵称（弹层）、修改密码（弹层）、公告、关于与售后、退出登录（确认弹窗）。
- **修改密码**：旧密码、新密码、确认新密码 → `PUT /users/me/password` → 成功清空登录态跳登录页并 Toast「密码已修改，请重新登录」。
- **退出登录**：清空令牌与用户信息 → 跳首页；购物车角标回 0（或切换为本地空购物车）。
- **验收**：菜单可进入 P09 / P14 / P15；未登录访问被守卫重定向到 `/login?redirect=/account`。

### P14 收货地址管理 `/account/addresses`

- **布局**：地址卡片列表（收货人、手机号、完整地址、默认标签、编辑、删除、设为默认）；底部「+ 新增收货地址」；`AddressFormSheet` 表单弹层（收货人、手机号、省 / 市 / 区文本输入、详细地址、邮编选填、设为默认开关）。
- **交互**：删除需确认；保存成功刷新并 Toast；`ADDRESS_LIMIT_EXCEEDED` 提示「最多保存 20 个地址」。
- **验收**：首条自动成为默认；设置默认后其他地址默认标记消失；订单内旧地址不受影响。

### P15 我的收藏 `/account/favorites`

- **布局**：列表 / 网格卡片：商品封面、标题、价格（若有 SKU 区间则显示区间）、状态标签（在售 / 已下架 / 已售罄 / 已截单）、收藏时间；操作：「取消收藏」（`Popconfirm` / 即时撤销 Toast）、「查看详情」（已下架不可点，提示「商品已下架」）、「加入购物车」（仅可售商品显示）。
- **交互**：取消收藏后列表即时移除并 Toast；分页 / 触底加载；空态「还没有收藏的商品」+「去逛逛」。
- **接口**：`GET /favorites?page=&page_size=`、`DELETE /favorites/{product_id}`、`POST /cart/items`。
- **验收**：取消收藏后 P03 详情按钮同步为「收藏」；已下架商品有明确标记且不可加购；游客访问跳登录。

### P16 公告列表 `/announcements`、P17 公告详情 `/announcements/:id`

- **列表**：标题 + 置顶标签 + 发布日期；分页 / 加载更多；空态。
- **详情**：标题、发布时间、正文（`MarkdownView`）、返回；404 展示「公告不存在或已下线」。
- **接口**：`GET /announcements`、`GET /announcements/{id}`。

### P18 关于与售后 `/about`

- 展示：站点 Logo / 名称、店铺简介、客服联系方式、预售与售后说明、免责声明 / 购买须知（`settings.disclaimer`）、备案号（如有）；固定声明「站内商品名称、社团与图片均为虚构示例，仅用于课程设计演示，不使用未经授权的动漫 IP 素材」。
- **接口**：`GET /settings/public`。

### P19 404 页

- 文案「页面走丢了」+「回首页」「去逛逛」。

---

## 3. 后台页面明细（Ant Design v5）

### A01 后台登录 `/admin/login`

- 居中 `Card`：站名 / Logo、`Form`（用户名、密码）、`Button type="primary"` 登录；底部「返回商城前台」；不做注册与找回密码（由超管重置）。
- 成功后写后台登录态（独立存储键 `acg_admin_auth`，与前台隔离，可同时登录），跳 `/admin/dashboard` 或 `redirect`。
- 错误处理同前台登录（`AUTH_INVALID_CREDENTIALS` / `ACCOUNT_DISABLED` / `RATE_LIMITED`）。
- 验收：前台令牌不满足后台守卫；清除后台登录态不影响前台登录态。

### A02 数据看板 `/admin/dashboard`

- **顶部**：`PageHeader` + 时间范围 `Segmented` / `Radio.Group`（今日 / 近 7 天 / 近 30 天，写入 `?range=`，默认 `7d`）。
- **指标卡 4 个**（`Row` + `Col` + `Card` + `Statistic`）：
  1. 商品数（全部商品；副文案「在售 N 个」）；
  2. 订单数（区间内支付成功订单数；副文案「客单价 ¥xx.xx」）；
  3. 销售额（区间 GMV，元两位小数）；
  4. 待处理（待发货 N + 退款待审核 M；分别可点击跳 `/admin/orders?status=paid`、`/admin/orders?refund_status=requested`；副文案可带低库存 SKU 数跳 `/admin/products?stock_warning=true`）。
- **图表区**（`Row` 两列）：左「订单状态分布」（环形图 + 图例，状态中文：待付款 / 待发货 / 待收货 / 已完成 / 已取消 / 已退款）；右「销售趋势」（按自然日折线 / 柱线组合：销售额 + 订单数）。
- **接口**：`GET /admin/dashboard/overview?range=`。
- **状态**：`Skeleton`；指标为 0 正常展示；接口失败重试块。
- **验收**：切换范围数据变化且口径与 PRD §8.7 一致；指标卡跳转后的筛选条件在目标页生效；无 Top5 列表（已移除）。

### A03 分类管理 `/admin/categories`

- **顶部**：`PageHeader` +「+ 新增分类」按钮。
- **表格**（`Table`）：名称、排序值、是否启用（`Switch` 或 `Tag`）、商品数、创建时间、操作（编辑、启用 / 停用、删除）。一级平铺，无树形层级。
- **弹层**（`Modal` + `Form`）：名称（1–30 字）、排序值（`InputNumber` 0–9999）、是否启用（`Switch`）；不提供上级分类字段。
- **交互**：新增 / 编辑表单校验；删除用 `Popconfirm`，被引用时展示 `CATEGORY_HAS_PRODUCTS` 的可读提示；名称重复展示 `CATEGORY_NAME_EXISTS`；启停即时生效。
- **接口**：`GET/POST/PATCH/DELETE /admin/categories`。
- **验收**：默认 5 个分类（同人本、徽章挂件、色纸立牌、毛绒玩偶、其他周边）；改名后前台分类入口与筛选同步；被占用分类不可删除。

### A04 商品管理 · 列表 `/admin/products`

- **筛选区**（`FilterBar`，写入 URL query）：关键词（标题 / 社团）、状态（全部 / 草稿 / 在售 / 已下架）、分类、售卖方式（全部 / 现货 / 预售）、仅看「低库存 / 售罄」开关、「查询」「重置」。
- **操作区**：「+ 新建商品」。
- **表格列**：封面（`Image` 缩略图）、标题（+ 副标题小字）、分类、售卖方式（预售显示「截单 MM-DD HH:mm」；已截单显示 `Tag`「已截单」）、价格区间、库存（`不限` `Tag` / 总库存；低库存橙色、售罄红色）、销量、状态 `Tag`、更新时间、操作（编辑、上架 / 下架、删除——仅草稿显示）。
- **交互**：上架 / 下架 / 删除均 `Popconfirm` / `Modal.confirm`；上架校验失败 `message.error` 并给「去编辑」；删除成功刷新列表。
- **接口**：`GET /admin/products`、`PATCH /admin/products/{id}/status`、`DELETE /admin/products/{id}`、`GET /admin/categories`。
- **验收**：分页 / 筛选一致；低库存、售罄、已截单标识与数据一致。

### A05 商品管理 · 新建 / 编辑 `/admin/products/new`、`/admin/products/:id/edit`

- **布局**：`PageHeader`（标题、返回列表、状态 `Tag`）+ 左右分栏：左侧分组 `Card` 表单，右侧吸顶「保存操作卡」。
- **分组 1 基本信息**：标题（`Input`，1–60 字）、副标题（≤100 字）、分类（`Select`，5 个一级分类，必选）、所属社团（`Input`，≤50 字）、商品类型（`Radio.Group`：同人制品 / 原创周边）、售卖方式（`Radio.Group`：现货 / 预售）；选「预售」时显示 **截单时间**（`DatePicker showTime` 精确到分钟）与 **预计发货日期**（`DatePicker`），并用 `Alert` 提示「截单后前台不可购买；预计发货日期不得早于截单日次日」；选「现货」时隐藏。
- **分组 2 图片**：`MultiImageUploader`（`Upload listType="picture-card"`，最多 10 张，单张 ≤5 MB，jpg/png/webp），支持拖拽排序、设为首图（封面）、删除；首图带「封面」角标；上传中 loading；失败 `message.error`。
- **分组 3 描述与须知**：商品描述（`MarkdownEditor`：`Input.TextArea` + 预览切换 `MarkdownView`，≤20000 字，带字数）；购买须知（纯文本多行，≤2000 字）。
- **分组 4 规格与 SKU（`SpecEditor` + `SkuMatrixEditor`）**：
  - 规格维度：0–2 个；「+ 添加规格」→ 维度名（占位「如：尺寸」「如：版本」）+ 规格值标签（回车添加，最多 10 个，可删）；删除维度需确认并提示会清空 SKU 表。
  - SKU 矩阵（`Table`）：列 = 规格组合列 + 价格（元，`InputNumber` 两位小数，内部转分）+ 划线价（选填）+ 库存 + 不限库存 `Switch`（开启时库存禁用）+ SKU 图（`Upload` 单图）+ 商家编码 + 启用 `Switch` + 操作；支持「批量填充」一行（价格 / 库存 / 不限库存）应用到全部行。
  - 无规格时仅 1 行（默认规格）；组合去重；校验内联在单元格下方（价格必填 > 0、划线价 > 价格、库存为 ≥0 整数）。
- **分组 5 展示设置**：推荐标记（`Switch`，仅作综合排序同分参考）、排序权重（`InputNumber` 0–9999）。
- **分组 6 扩展字段（折叠，可选）**：关联 IP / 角色（`Select`，来自 `/admin/ips`）、标签（`Select mode="multiple"`，来自 `/admin/tags`）；前台不展示这些字段的筛选。
- **右侧保存操作卡**：当前状态；「保存草稿」「保存并上架」（新建）/「保存」（编辑）；「上架 / 下架」（编辑时，按状态显示）；必填项检查清单（标题、分类、图片、SKU、预售截单与发货日期）；更新时间 / 上架时间。
- **保存逻辑**：
  - 新建：「保存草稿」→ `POST /admin/products` `status=draft`；「保存并上架」→ `status=on_sale`（服务端校验失败时 `message.error` 并滚动到对应分组）。
  - 编辑：「保存」→ `PUT /admin/products/{id}`；草稿 / 已下架可上架（`PATCH status`）；在售可下架（确认）；保存成功 Toast 并（新建时）跳编辑页；未保存离开弹确认（路由拦截 + `beforeunload`）。
  - 预售校验：`presale_end_at` 须晚于当前时间；`estimated_ship_at` 不得早于截单日次日；不满足时阻止提交并定位字段。
- **接口**：`POST/PUT /admin/products`、`GET /admin/products/{id}`、`PATCH /admin/products/{id}/status`、`POST /admin/uploads/images`、`GET /admin/categories`、`GET /admin/ips`、`GET /admin/tags`。
- **验收**：2 维度各 2 值自动生成 4 行 SKU；修改规格值后旧 SKU 按「移除行不提交，后端按订单引用停用或删除」保存；价格元 ↔ 分不丢精度；把截单时间改到过去（不允许保存为过去时间——需改为未来才可保存）可用「改为 1 分钟后」验证前台已截单表现。

### A06 订单管理 · 列表 `/admin/orders`

- **顶部聚合 Tab（带计数）**：全部、待发货（`status=paid`）、退款申请中（`refund_status=requested`）、待收货（`status=shipped`）；Tab 与查询参数联动。
- **筛选区**：关键词（订单号 / 收货人 / 手机号）、订单状态（全部 / 待付款 / 待发货 / 待收货 / 已完成 / 已取消 / 已退款）、退款状态、下单时间起止（`DatePicker.RangePicker showTime`）、商品名称关键词、买家用户 ID；写入 URL query。
- **表格列**：订单号（可复制）、买家（昵称 + 邮箱）、商品摘要（首件标题 + 共 N 件）、应付 / 实付、状态 `Tag`、退款状态 `Tag`（有则显示）、下单时间、操作（详情 + 快捷按钮：待付款「关闭」、待发货「发货」、待收货「完成」、退款申请中「审核」）。
- **交互**：发货弹 `Modal`（快递公司、运单号，必填并校验 `^[A-Za-z0-9-]+$`）；关闭弹 `Modal` 必填原因；「完成」`Popconfirm` 确认；快捷审核跳详情页；成功后局部刷新并 `message.success`。
- **接口**：`GET /admin/orders`、`POST /admin/orders/{no}/ship|close|complete`。
- **验收**：聚合计数与列表一致；`product_keyword` 能匹配订单项标题快照；筛选刷新后保留；「已取消」筛选同时返回 `cancelled` 与 `refunded`（或通过退款状态筛选区分，默认按状态精确筛选并在徽标区分）。

### A07 订单管理 · 详情 `/admin/orders/:orderNo`

- **布局**：
  - `PageHeader`：订单号（可复制）、状态 `Tag`、退款状态 `Tag`、返回列表；右侧操作按钮组（按 `allowed_actions`：发货、通过退款、拒绝退款、关闭订单、完成订单）。
  - 左列：商品明细 `Card`（缩略图、标题、规格、单价、数量、小计、预售日期快照、是否占库 / 已回补标记）；金额 `Descriptions`（商品小计、运费、应付、实付、退款金额）；支付记录 `Table`（支付单号、渠道、金额、状态、交易号、支付时间）。
  - 右列：买家信息 `Descriptions`（昵称、邮箱、用户 ID，点击跳用户管理并带入关键词）；收货信息；物流 `Descriptions`（待收货 / 已完成时显示快递公司、运单号、发货时间）；`Timeline`（创建 / 支付 / 发货 / 完成 / 取消 / 退款申请 / 退款审核 / 退款完成）；退款信息 `Card`；管理员备注 `Card`（`Input.TextArea` ≤500 字，可编辑保存，仅内部可见）。
- **操作弹层**：
  - 发货：快递公司、运单号；提交前二次确认（`Modal.confirm` 或弹层内确认），提示「模拟发货，不会调用真实物流」。
  - 通过退款：展示退款原因与金额，`Switch`「回补库存」（默认开），确认后调用 `approve`。
  - 拒绝退款：`Input.TextArea` 必填原因（1–200 字）。
  - 关闭订单：必填原因（1–200 字）。
  - 完成订单：`Popconfirm`。
- **接口**：`GET /admin/orders/{order_no}` + 操作接口 + `PATCH /admin/orders/{order_no}/note`。
- **验收**：非法状态操作按钮不显示（直接调接口返回 `ORDER_STATUS_NOT_ALLOWED`）；退款通过后页面展示已退款、库存流水可查；时间线与时间字段一致；顶部「查看库存流水」链接到 `/admin/inventory?order_no=`。

### A08 用户管理 `/admin/customers`（含管理员账号 Tab）

- **布局**：`PageHeader` + `Tabs`（`?tab=users|admin`，默认 `users`）：
  - **Tab 1 用户列表（运营可见）**：筛选关键词（邮箱 / 昵称）、状态（全部 / 启用 / 禁用）；`Table` 列：邮箱、昵称、状态 `Tag`、订单数、累计实付、注册时间、最近登录时间、操作（查看详情、启用 / 禁用）。详情用 `Drawer`：基本资料 `Descriptions` + 订单统计 + 最近 5 笔订单摘要 + 「查看该用户订单」（跳 `/admin/orders?user_id=`）。禁用 / 启用 `Popconfirm`（提示「禁用后该用户将无法登录和下单」）。
  - **Tab 2 管理员账号（仅超管可见）**：`Table` 列：用户名、显示名、角色 `Tag`、状态、最近登录、创建时间、操作（编辑、重置密码、启用 / 禁用）；「+ 新建管理员」弹 `Modal`（用户名 4–20 位字母数字下划线、显示名、初始密码、角色、状态）；编辑弹层（显示名、角色、状态；自己所在行的状态 / 角色控件禁用并提示）；重置密码弹层（新密码 + 确认，成功后 Toast「已重置，对方需重新登录」）。
- **权限**：运营访问 `?tab=admin`（或 `/admin/accounts` 重定向）显示 403 内容块；菜单不显示该 Tab。
- **接口**：`GET /admin/customers`、`GET /admin/customers/{id}`、`PUT /admin/customers/{id}/status`、`GET /admin/orders?user_id=`；`GET/POST/PATCH /admin/accounts`、`PUT /admin/accounts/{id}/password`。
- **验收**：禁用用户后其前台请求返回 `ACCOUNT_DISABLED` 并被迫退出；累计实付口径与 PRD 一致；系统始终至少保留一个启用超管（`LAST_SUPER_ADMIN` 可读提示）。

### A09 首页轮播管理 `/admin/banners`

- **布局**：`PageHeader` + 顶部提示「当前启用 x / 10」+「+ 新增轮播」。
- **表格列**：预览图（`Image`）、标题、**跳转目标摘要**（如「商品：星海旅人 星野 亚克力立牌」「分类：徽章挂件」「预售专区」「自定义：/products」）、排序、启用 `Tag`、生效时间窗、操作（编辑、删除）。
- **弹层表单**（`Modal` + `Form`）：
  - 标题（1–40 字）、图片（`ImageUploader` 单图）、跳转目标类型（`Select`：商品详情 / 分类 / 预售专区 / 周边商城 / 自定义链接）：
    - 选「商品详情」→ 商品 `Select`（`showSearch`，选项来自 `GET /admin/products`，自动生成 `link_url = /products/{id}`）；
    - 选「分类」→ 分类 `Select`（`/admin/categories`，生成 `/products?category_id={id}`）；
    - 选「预售专区」→ `/presale`；选「周边商城」→ `/products`；
    - 选「自定义链接」→ `Input`（站内 `/` 开头或 `https://`）。
  - 排序（0–9999）、启用 `Switch`、开始 / 结束时间（`DatePicker showTime`，选填，开始须早于结束）。
- **交互**：保存校验；启用超限 `BANNER_LIMIT_EXCEEDED` 提示；删除 `Popconfirm`。
- **接口**：`GET/POST/PATCH/DELETE /admin/banners`、`GET /admin/products`、`GET /admin/categories`。
- **验收**：新增 / 修改后首页轮播顺序与跳转立即生效；停用、过期或未到开始时间的项前台不可见；跳转商品的轮播点击后进入对应商品详情。

### A10 IP 与角色管理 `/admin/ips`（扩展）

- 左侧 IP 列表（封面缩略图、名称、启用、排序、操作），右侧选中 IP 的「角色」列表（名称、排序、启用、操作）；窄屏上下堆叠。
- IP：新增 / 编辑（`Modal`：名称、封面上传、简介、排序、启用）、删除（有角色 / 商品引用报错）。
- 角色：新增（名称、排序）、编辑、删除（被引用时报错）、启停。
- **接口**：`GET/POST/PATCH/DELETE /admin/ips`、`POST/PATCH/DELETE /admin/characters`。
- **说明**：本页为扩展功能，前台不展示 IP / 角色筛选。

### A11 标签管理 `/admin/tags`（扩展）

- `Table`：标签名、关联商品数、操作（改名、删除）；顶部「+ 新增标签」；删除 `Popconfirm` 提示「仅解除与商品的关联，不会删除商品」。
- **接口**：`GET/POST/PATCH/DELETE /admin/tags`。

### A12 库存流水 `/admin/inventory`（扩展）

- 筛选：SKU / 商品关键词、类型（下单占库 / 关闭回补 / 退款回补 / 后台调整）、订单号、时间起止。
- `Table`：时间、商品（标题 + 规格）、类型 `Tag`、变动量（+ 红 / - 绿，注意按业务语义）、变动后库存、关联订单号（链接到订单详情）、操作人、备注。
- **接口**：`GET /admin/inventory-logs`。

### A13 公告管理 `/admin/announcements`（扩展）

- 筛选：关键词、状态（全部 / 启用 / 停用）；「+ 新建公告」。
- `Table`：标题（置顶标记）、状态、发布时间、更新时间、操作（编辑、删除）。
- 编辑弹层：标题、正文（`MarkdownEditor`）、置顶 `Switch`、启用 `Switch`、发布时间（`DatePicker showTime`，可排期到未来）。
- **接口**：`GET/POST/PATCH/DELETE /admin/announcements`、`GET /admin/announcements/{id}`。
- **说明**：前台仅在公告列表 / 详情与页脚展示，首页不展示公告条。

### A14 站点设置 `/admin/settings`（扩展，超管可改）

- 表单分组（`Card` + `Form`）：
  1. 基础信息：站点名称、Logo 上传 / 清除、客服联系方式、备案号。
  2. 交易规则：统一运费（元，两位小数转分）、包邮门槛（元；0 表示关闭包邮）、支付超时时长（分钟，5–120）、低库存阈值（件）。
  3. 文案：免责声明与购买须知（多行文本 + 字数计数）、**预售说明**（`shop.presale_notice`，多行文本，展示在预售专区顶部）。
- 运营角色：所有输入只读，顶部 `Alert`「仅超级管理员可修改」，不展示保存按钮；超管展示保存 / 放弃按钮，未修改时禁用；后端 `SETTING_INVALID` 定位到字段。
- **接口**：`GET /admin/settings`、`PUT /admin/settings`。
- **验收**：修改运费 / 包邮门槛后新订单按新规则计算，旧订单不变；修改预售说明后预售专区说明同步；修改超时时间不影响已创建订单。

### A15 操作日志 `/admin/audit-logs`（扩展，超管）

- 筛选：操作人（`Select`，来自 `GET /admin/accounts`）、动作（`Select`，来自 `GET /admin/audit-logs/actions`）、时间起止。
- `Table`：时间、操作人、动作（中文名称映射 + 编码小字）、对象类型 / ID、摘要（点击行 `expand` 显示完整 `detail` JSON）、IP。只读，不可删除或修改。
- **接口**：`GET /admin/audit-logs`、`GET /admin/audit-logs/{id}`、`GET /admin/audit-logs/actions`。

### A16 后台 403 / 404

- 403：Ant Design `Result status="403"` + 「当前账号无权访问该页面」+「返回数据看板」；不跳转，保留 URL。
- 404：`Result status="404"` + 「页面不存在」+「返回数据看板」。

---

## 4. 前端目录结构建议

```
frontend/src/
  app/            router.tsx、providers.tsx、guards.tsx
  api/            http.ts（请求层 + 刷新令牌）、auth.ts、catalog.ts、cart.ts、orders.ts、favorites.ts、admin/*.ts
  components/ui/          前台原子组件
  components/storefront/  前台业务组件（TabBar、ProductCard、FavoriteButton、PresaleNoticeBar 等）
  components/admin/       后台业务组件（基于 Ant Design 封装：DataTable、ImageUploader、SkuMatrixEditor 等）
  layouts/        StorefrontLayout、AdminLayout、AuthLayout
  pages/storefront/  P01–P19
  pages/admin/       A01–A16
  stores/         auth.ts、adminAuth.ts、guestCart.ts、toast.ts
  lib/            money.ts、time.ts、validation.ts、constants.ts
  styles/         tailwind 入口 + antd 主题（ConfigProvider token）
```

**路由守卫**：`RequireUser`（无前台登录态 → `/login?redirect=`）、`RequireAdmin`（无后台登录态 → `/admin/login?redirect=`）、`RequireSuperAdmin`（角色不足 → 403 页）、`GuestOnly`（已登录访问 `/login`、`/register` 自动跳转）。

**Ant Design 接入**：`ConfigProvider` 配置 `locale={zhCN}`、`theme.token.colorPrimary = "#E85D8A"`、`borderRadius: 8`；根组件包裹 `App` 以使用 `message` / `modal`；`dayjs` 使用中文 locale；后台路由与前台路由共享同一 Vite 工程，后台样式与 Tailwind 通过 `preflight` 兼容（或后台页面容器加 `antd-scope`）。

---

## 5. 页面—接口对照速查

| 页面 | 主要接口 |
|---|---|
| P01 首页 | `GET /home` |
| P02 周边商城 | `GET /products`、`GET /categories` |
| P03 详情 | `GET /products/{id}`、`POST /favorites`、`DELETE /favorites/{product_id}`、`POST /cart/items` |
| P04 预售专区 | `GET /presale`、`GET /settings/public` |
| P05 购物车 | `GET /cart`、`PATCH/DELETE /cart/items/{id}`、`DELETE /cart/invalid`、`POST /cart/merge` |
| P06 结算 | `GET/POST /addresses`、`POST /orders/preview`、`POST /orders` |
| P07 收银台 | `GET /orders/{no}`、`POST /orders/{no}/pay`、`POST /orders/{no}/cancel` |
| P08 支付结果 | `GET /orders/{no}` |
| P09 订单列表 | `GET /orders`、`POST /orders/{no}/cancel|confirm-receipt|refund` |
| P10 订单详情 | `GET /orders/{no}` + 同上操作 |
| P11/P12 登录注册 | `POST /auth/login|register`、`POST /cart/merge` |
| P13 我的 | `GET /auth/me`、`PATCH /users/me`、`PUT /users/me/password` |
| P14 地址 | `GET/POST/PATCH/DELETE /addresses`、`PUT /addresses/{id}/default` |
| P15 我的收藏 | `GET /favorites`、`DELETE /favorites/{product_id}`、`POST /cart/items` |
| P16/P17 公告 | `GET /announcements`、`GET /announcements/{id}` |
| P18 关于 | `GET /settings/public` |
| A01 后台登录 | `POST /admin/auth/login` |
| A02 数据看板 | `GET /admin/dashboard/overview` |
| A03 分类管理 | `GET/POST/PATCH/DELETE /admin/categories` |
| A04/A05 商品管理 | `GET/POST/PUT/DELETE /admin/products*`、`PATCH /admin/products/{id}/status`、`POST /admin/uploads/images`、`GET /admin/categories` |
| A06/A07 订单管理 | `GET /admin/orders*`、`POST /admin/orders/{no}/ship|close|complete|refund/approve|refund/reject`、`PATCH /admin/orders/{no}/note` |
| A08 用户管理 | `GET /admin/customers*`、`PUT /admin/customers/{id}/status`；`/admin/accounts*` |
| A09 轮播管理 | `GET/POST/PATCH/DELETE /admin/banners`、`GET /admin/products`、`GET /admin/categories` |
| A10 IP/角色 | `/admin/ips*`、`/admin/characters*` |
| A11 标签 | `/admin/tags*` |
| A12 库存流水 | `GET /admin/inventory-logs` |
| A13 公告 | `/admin/announcements*` |
| A14 设置 | `GET/PUT /admin/settings` |
| A15 日志 | `GET /admin/audit-logs*` |
