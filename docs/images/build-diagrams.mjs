// 生成《动漫周边商城开发技术文档》所需 SVG 图表
// 运行：node docs/images/build-diagrams.mjs
// 说明：纯 SVG（无外部依赖），按 diagram-builder skill 的分层布局、marker、防压字规范绘制。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = path.dirname(fileURLToPath(import.meta.url));
const FONT = `'Microsoft YaHei','PingFang SC','Noto Sans SC',sans-serif`;
const MONO = `'Cascadia Mono','JetBrains Mono',Consolas,monospace`;

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* ==========================================================================
 * 通用：标题区、分层容器、卡片、层间箭头
 * ========================================================================== */

function header({ w, title, subtitle, badge, badgeFill, badgeStroke, badgeColor, accent }) {
  return `
  <rect x="0" y="0" width="${w}" height="6" fill="${accent}"/>
  <text x="40" y="46" font-size="25" font-weight="700" fill="#1D1B2E">${esc(title)}</text>
  <text x="40" y="69" font-size="12.5" fill="#6B7280">${esc(subtitle)}</text>
  <rect x="${w - 40 - 178}" y="30" width="178" height="30" rx="15" fill="${badgeFill}" stroke="${badgeStroke}"/>
  <text x="${w - 40 - 89}" y="49" text-anchor="middle" font-size="11.5" font-weight="600" fill="${badgeColor}">${esc(badge)}</text>`;
}

function band({ x = 40, y, w = 920, h, title, desc, tone }) {
  return `
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="#FFFFFF" stroke="#E3DFF2" stroke-width="1.2"/>
  <rect x="${x + 16}" y="${y + 12}" width="118" height="24" rx="7" fill="${tone.light}" stroke="${tone.border}"/>
  <text x="${x + 75}" y="${y + 28}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${tone.dark}">${esc(title)}</text>
  <text x="${x + 146}" y="${y + 28}" font-size="10.5" fill="#8A869F">${esc(desc)}</text>`;
}

const TONE = {
  purple: { accent: "#6C5CE7", light: "#EFECFF", border: "#CFC8F7", dark: "#4C3FD0" },
  blue: { accent: "#1677FF", light: "#E6F4FF", border: "#91CAFF", dark: "#0958D9" },
  amber: { accent: "#D97706", light: "#FFFBEB", border: "#F3D79B", dark: "#B45309" },
  teal: { accent: "#0E7490", light: "#ECFEFF", border: "#A5F3FC", dark: "#155E75" },
};

function card({ x, y, w, h, title, sub, lines = [], tone = TONE.purple, legacy = false }) {
  const cls = legacy ? `class="card card-legacy"` : `class="card"`;
  const stroke = legacy ? "#E7C987" : "#DDD8F0";
  const fill = legacy ? "#FFFDF6" : "#FCFBFF";
  const tColor = legacy ? "#92400E" : "#26233A";
  let out = `<rect ${cls} x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}"/>`;
  out += `<rect x="${x + 1}" y="${y + 13}" width="3.5" height="15" rx="1.7" fill="${tone.accent}"/>`;
  out += `<text x="${x + 14}" y="${y + 19}" font-size="12.5" font-weight="700" fill="${tColor}">${esc(title)}</text>`;
  if (sub) {
    out += `<text x="${x + 14}" y="${y + 35}" font-size="10" font-weight="600" fill="${tone.accent}">${esc(sub)}</text>`;
  }
  const startY = sub ? y + 52 : y + 37;
  lines.forEach((ln, i) => {
    out += `<text x="${x + 14}" y="${startY + i * 15}" font-size="10.5" fill="#4B4860">${esc(ln)}</text>`;
  });
  return out;
}

function downArrow({ x = 500, y1, y2, label, color = "#8B88A6", marker = "arrow", labelColor = "#6B6884" }) {
  const rectW = Math.max(96, label.length * 9 + 16);
  const base = y2 - 7;
  return `
  <line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="${color}" stroke-width="1.7" marker-end="url(#${marker})"/>
  <rect x="${x + 12}" y="${base - 13}" width="${rectW}" height="17" rx="4" fill="#FFFFFF" fill-opacity="0.95"/>
  <text x="${x + 19}" y="${base}" font-size="10.5" font-weight="500" fill="${labelColor}">${esc(label)}</text>`;
}

/* ==========================================================================
 * 1. 前台系统模块架构图
 * ========================================================================== */

function buildStorefront() {
  const W = 1000, H = 960;
  const t = TONE.purple;
  const bands = [
    {
      y: 96, h: 142, title: "① 页面模块层", desc: "pages/storefront · 14 个页面（S01–S14）", cardH: 94,
      cards: [
        { title: "商品导购", sub: "S01–S04 · 逛与看", lines: ["首页 S01 · 周边商城 S02", "商品详情 S03", "预售专区 S04（v2 新增）"] },
        { title: "交易结算", sub: "S05 · S06 · S14", lines: ["购物车 S05 · 确认订单 S06", "模拟收银台 S14（倒计时）", "地址选择在 S06 内完成"] },
        { title: "订单中心", sub: "S10 · S11", lines: ["我的订单 S10（6 个状态 Tab）", "订单详情 S11", "取消 / 退款 / 确认收货"] },
        { title: "账户中心", sub: "S07 · S08 · S09 · S12 · S13", lines: ["登录 S07 · 注册 S08", "我的 S09 · 收货地址 S12", "我的收藏 S13（v2 新增）"] },
      ],
    },
    {
      y: 274, h: 100, title: "② 布局与路由层", desc: "layouts/ · app/ · 路由与访问控制", cardH: 52,
      cards: [
        { title: "StorefrontLayout", sub: "顶栏 64px · 页脚 · Tab Bar 58px" },
        { title: "app/router.tsx", sub: "createBrowserRouter · 路由表 / 404" },
        { title: "app/guards.tsx", sub: "RequireUser：未登录跳 /login" },
        { title: "AppProviders", sub: "QueryClient · Router · ToastHost" },
      ],
    },
    {
      y: 410, h: 110, title: "③ 业务组件层", desc: "components/ · 可复用 UI，无路由耦合", cardH: 62,
      cards: [
        { title: "商品展示组件", lines: ["ProductCard · BannerCarousel", "Badges（状态 / 标签徽章）"] },
        { title: "交易交互组件", lines: ["QuantityStepper · OrderActionButtons", "AddressFormSheet（地址表单抽屉）"] },
        { title: "通用 UI 基础件", lines: ["components/ui.tsx：Modal / Toast", "Empty / Skeleton / Pagination"] },
        { title: "格式化展示", lines: ["format.tsx：金额 / 时间格式化", "订单状态文案与语义色映射"] },
      ],
    },
    {
      y: 556, h: 118, title: "④ 状态与工具层", desc: "TanStack Query · Zustand · hooks/ · lib/", cardH: 70,
      cards: [
        { title: "TanStack Query v5", lines: ["服务端缓存 · useQuery / useMutation", "失效重取 · 4xx 不重试 · staleTime 15s"] },
        { title: "Zustand 客户端状态", lines: ["useAuthStore（键 acg_auth）", "useGuestCartStore 游客购物车 · toast"] },
        { title: "自定义 Hooks", lines: ["useCartCount：顶栏购物车角标", "useCountdown：待付款 15 分钟倒计时"] },
        { title: "lib/* 工具库", lines: ["asset · money · time · validation", "clipboard · afterLogin · types.ts"] },
      ],
    },
    {
      y: 710, h: 118, title: "⑤ API 接入层", desc: "api/ · 统一请求内核与领域接口模块", cardH: 70,
      cards: [
        { w: 294, title: "api/http.ts · 请求内核", lines: ["fetch 封装 · Bearer(user) 注入 · 错误归一", "401 单飞刷新重放 · Query 序列化 · 204"] },
        { w: 294, title: "业务 API 模块", lines: ["auth / catalog / cart / addresses / orders", "v2 待补：favorites.ts（U36–U38）"] },
        { w: 276, title: "协议与资源", lines: ["REST /api/v1 · JSON（金额分 / UTC Z）", "图片 /uploads 经 assetUrl() 补全地址"] },
      ],
    },
  ];

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto">
      <path d="M1 2 L8 5 L1 8" fill="none" stroke="#8B88A6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
  </defs>
  <rect width="${W}" height="${H}" fill="#FBFAFF"/>`;

  s += header({
    w: W,
    title: "前台系统模块架构图",
    subtitle: "次元小铺 Storefront · React 18 + Vite 6 + Tailwind CSS · 路由前缀 /",
    badge: "前台 SPA · S01–S14",
    badgeFill: "#EFECFF",
    badgeStroke: "#CFC8F7",
    badgeColor: "#4C3FD0",
    accent: "#6C5CE7",
  });

  bands.forEach((b, bi) => {
    s += band({ y: b.y, h: b.h, title: b.title, desc: b.desc, tone: t });
    let x = 56;
    const gap = 12;
    b.cards.forEach((c, ci) => {
      const w = c.w || Math.floor((888 - gap * (b.cards.length - 1)) / b.cards.length);
      s += card({
        x, y: b.y + 38, w, h: b.cardH,
        title: c.title, sub: c.sub, lines: c.lines || [],
        tone: ci === b.cards.length - 1 && bi >= 2 ? TONE.teal : t,
      });
      x += w + gap;
    });
    if (bi < bands.length - 1) {
      const next = bands[bi + 1];
      const labels = ["路由匹配并包裹布局", "页面编排业务组件", "读写状态 / 触发变更", "useQuery / useMutation"];
      s += downArrow({ y1: b.y + b.h + 7, y2: next.y - 6, label: labels[bi] });
    }
  });

  // 后端服务条
  const bx = 40, by = 864, bw = 920, bh = 52;
  s += `
  <line x1="500" y1="835" x2="500" y2="858" stroke="#8B88A6" stroke-width="1.7" marker-end="url(#arrow)"/>
  <rect x="512" y="841" width="132" height="17" rx="4" fill="#FBFAFF"/>
  <text x="519" y="854" font-size="10.5" font-weight="500" fill="#6B6884">HTTP / JSON · Bearer</text>
  <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="12" fill="#2A237E"/>
  <circle cx="${bx + 26}" cy="${by + 26}" r="5" fill="#8DE8C5"/>
  <text x="${bx + 42}" y="${by + 31}" font-size="13.5" font-weight="700" fill="#FFFFFF">后端服务 · FastAPI（/api/v1）</text>
  <text x="${bx + bw - 18}" y="${by + 31}" text-anchor="end" font-size="11" fill="#D9D4FF">JWT user 域 · 统一响应体 · 静态资源 /uploads · SQLite / PostgreSQL</text>`;

  s += `
  <text x="40" y="940" font-size="10.5" fill="#85819B">注：页面编号对应《UI/UX 设计规范》S01–S14；组件层只负责展示与交互编排，不直接发起请求；v2 新增模块依赖 §13.2 迁移项。</text>
  <text x="40" y="955" font-size="10.5" fill="#85819B">源文件：docs/images/storefront-architecture.svg · 由 architecture-diagram 规范绘制</text>
  </svg>`;
  return s;
}

/* ==========================================================================
 * 2. 后台系统模块架构图
 * ========================================================================== */

function buildAdmin() {
  const W = 1000, H = 1040;
  const t = TONE.blue;
  const bands = [
    {
      y: 96, h: 176, title: "① 页面模块层", desc: "pages/admin · A01–A09（+ 存量过渡模块）", cardH: 128,
      cards: [
        { title: "登录与概览", sub: "A01 · A02", lines: ["后台登录 A01", "数据看板 A02（4 统计卡）", "销售趋势 / 状态环形图", "最近订单 5 条 / 库存提醒"] },
        { title: "商品中心", sub: "A03 · A04 · A05", lines: ["分类管理 A03", "商品列表 A04（筛选 + 上下架）", "商品编辑 A05（图集 / Markdown）", "SKU 规格矩阵 · 发布 / 草稿"] },
        { title: "交易履约", sub: "A06 · A07", lines: ["订单列表 A06（4 Tab + 筛选）", "订单详情 A07（步骤 / 时间线）", "发货 / 关闭 / 完成", "退款审核 / 管理员备注"] },
        { title: "用户与运营", sub: "A08 · A09 · 系统（超管）", lines: ["用户管理 A08（用户 / 管理员）", "首页轮播管理 A09（实时预览）", "站点设置 · 操作日志", "过渡：IP / 标签 / 公告（v2 下线）"] },
      ],
    },
    {
      y: 308, h: 114, title: "② 布局与路由层", desc: "layouts/AdminLayout · app/ · 权限守卫", cardH: 66,
      cards: [
        { title: "AdminLayout 壳", lines: ["侧栏 208px · 顶栏 56px", "内容区 20px · ≤860px 折叠图标栏"] },
        { title: "app/router.tsx", lines: ["/admin/login 独立 · /admin/* 嵌套", "默认重定向 /admin/dashboard"] },
        { title: "app/guards.tsx", lines: ["RequireAdmin：未登录 → /admin/login", "RequireSuperAdmin：超管页 → 403"] },
        { title: "adminAuth + 主题", lines: ["Zustand adminAuth（独立存储）", "AntD 主题：#1677FF · 圆角 6"] },
      ],
    },
    {
      y: 458, h: 126, title: "③ 业务与通用组件层", desc: "Ant Design v5 · Recharts · 业务组件", cardH: 78,
      cards: [
        { title: "AntD 基础组件", lines: ["Table · Form · Modal · Drawer", "Upload · DatePicker · Segmented", "message / App.useApp() 反馈"] },
        { title: "后台业务组件", lines: ["SKU 规格矩阵 · 图片上传（≤10 张）", "Markdown 预览 · 轮播实时预览", "订单处理弹窗（发货 / 关闭 / 退款）"] },
        { title: "图表组件（Recharts）", lines: ["销售趋势：柱 + 双轴折线", "订单状态分布：环形图 + 图例", "统计卡（29px 数值 + 脚注）"] },
        { title: "公共壳 AdminUI（过渡）", lines: ["自绘表格 / 表单 / 弹窗基础件", "迁移 AntD 后逐步删除", "见 §3.5 与 §13.2"], legacy: true },
      ],
    },
    {
      y: 620, h: 126, title: "④ 状态与工具层", desc: "TanStack Query · Zustand · URL · 表单", cardH: 78,
      cards: [
        { title: "TanStack Query v5", lines: ["列表缓存 · 精准失效 · 写后刷新", "4xx 不重试 · staleTime 15s", "详情 / 看板按 queryKey 取数"] },
        { title: "Zustand + URL 状态", lines: ["adminAuth / toast", "Tab / 筛选 / 分页写入 URL", "刷新可回放查询条件"] },
        { title: "AntD Form 表单状态", lines: ["字段级校验 · 提交 loading", "VALIDATION_ERROR → details[].field", "弹窗关闭前确认未保存改动"] },
        { title: "lib/* 工具库", lines: ["money（分→元）· time（UTC→东八区）", "validation · asset · constants", "types.ts 与后端 Schema 对齐"] },
      ],
    },
    {
      y: 782, h: 126, title: "⑤ API 接入层", desc: "api/ · 与前台共用 http.ts，按 token 域隔离", cardH: 78,
      cards: [
        { w: 294, title: "api/http.ts（共享内核）", lines: ["Bearer（admin scope）注入 · ApiError 归一", "401 单飞刷新重放 · FormData 原样发送", "后台刷新路径 /admin/auth/refresh"] },
        { w: 294, title: "管理 API 模块", lines: ["adminAuth · adminCatalog · adminProducts", "adminOrders · adminOps", "按接口分组导出 xxxApi 对象"] },
        { w: 276, title: "管理协议与上传", lines: ["/api/v1/admin/* · JSON（金额分）", "multipart 上传（≤5MB，Pillow 校验）", "/uploads/YYYYMM/ 静态资源"] },
      ],
    },
  ];

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto">
      <path d="M1 2 L8 5 L1 8" fill="none" stroke="#8B88A6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
  </defs>
  <rect width="${W}" height="${H}" fill="#F7FAFF"/>`;

  s += header({
    w: W,
    title: "后台系统模块架构图",
    subtitle: "次元小铺 Admin Console · React 18 + Ant Design v5 + Tailwind CSS（布局辅助）· 路由前缀 /admin",
    badge: "后台 SPA · A01–A09",
    badgeFill: "#E6F4FF",
    badgeStroke: "#91CAFF",
    badgeColor: "#0958D9",
    accent: "#1677FF",
  });

  bands.forEach((b, bi) => {
    s += band({ y: b.y, h: b.h, title: b.title, desc: b.desc, tone: t });
    let x = 56;
    const gap = 12;
    b.cards.forEach((c, ci) => {
      const w = c.w || Math.floor((888 - gap * (b.cards.length - 1)) / b.cards.length);
      s += card({
        x, y: b.y + 38, w, h: b.cardH,
        title: c.title, lines: c.lines || [], sub: c.sub,
        tone: c.legacy ? TONE.amber : (ci === b.cards.length - 1 && bi >= 2 ? TONE.teal : t),
        legacy: !!c.legacy,
      });
      x += w + gap;
    });
    if (bi < bands.length - 1) {
      const next = bands[bi + 1];
      const labels = ["侧栏 / 顶栏 / 守卫包裹页面", "页面编排 AntD 与业务组件", "Query / Form 读写数据", "useQuery / useMutation / Upload"];
      s += downArrow({ y1: b.y + b.h + 7, y2: next.y - 6, label: labels[bi] });
    }
  });

  const bx = 40, by = 944, bw = 920, bh = 52;
  s += `
  <line x1="500" y1="915" x2="500" y2="938" stroke="#8B88A6" stroke-width="1.7" marker-end="url(#arrow)"/>
  <rect x="512" y="921" width="150" height="17" rx="4" fill="#F7FAFF"/>
  <text x="519" y="934" font-size="10.5" font-weight="500" fill="#6B6884">HTTP / JSON · Bearer(admin)</text>
  <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="12" fill="#001529"/>
  <circle cx="${bx + 26}" cy="${by + 26}" r="5" fill="#4FC3F7"/>
  <text x="${bx + 42}" y="${by + 31}" font-size="13.5" font-weight="700" fill="#FFFFFF">后端管理接口 · FastAPI（/api/v1/admin/*）</text>
  <text x="${bx + bw - 18}" y="${by + 31}" text-anchor="end" font-size="11" fill="#C6E2FF">JWT admin 域 · RBAC super_admin / operator · 审计日志 · /uploads</text>`;

  s += `
  <text x="40" y="1020" font-size="10.5" fill="#85819B">注：页面编号对应 UI/UX 规范 A01–A09；「过渡 / 存量」为当前仓库 v1 模块，迁移目标见 §13.2；前台与后台共用同一 Vite 工程与 http.ts。</text>
  <text x="40" y="1035" font-size="10.5" fill="#85819B">源文件：docs/images/admin-architecture.svg · 由 architecture-diagram 规范绘制</text>
  </svg>`;
  return s;
}

/* ==========================================================================
 * 3. 数据库 E-R 图（全库 22 表）
 * ========================================================================== */

const DOMAIN = {
  account: { label: "账户域", header: "#6D28D9", light: "#F5F3FF", border: "#C4B5FD", chip: "#DDD6FE" },
  catalog: { label: "商品域", header: "#0E7490", light: "#ECFEFF", border: "#A5F3FC", chip: "#CFFAFE" },
  trade: { label: "交易域", header: "#C2410C", light: "#FFF7ED", border: "#FED7AA", chip: "#FFEDD5" },
  ops: { label: "运营域", header: "#15803D", light: "#F0FDF4", border: "#BBF7D0", chip: "#DCFCE7" },
  admin: { label: "管理 / 审计", header: "#BE185D", light: "#FDF2F8", border: "#FBCFE8", chip: "#FCE7F3" },
};

// 表定义：字段为 [字段名, 徽章[]]；仅列关键字段（完整字段见 DATA_MODEL.md）
const TABLES = {
  // 商品扩展
  ips: { y: 122, domain: "catalog", cn: "作品", fields: [["id", ["PK"]], ["name", ["UK"]], ["sort_order", []]] },
  characters: { y: 231, domain: "catalog", cn: "角色", fields: [["id", ["PK"]], ["ip_id", ["FK"]], ["name", []], ["is_active", []]] },
  categories: { y: 357, domain: "catalog", cn: "分类", fields: [["id", ["PK"]], ["name", ["UK"]], ["sort_order", []], ["is_active", []]] },
  product_tags: { y: 483, domain: "catalog", cn: "商品-标签", fields: [["product_id", ["PK", "FK"]], ["tag_id", ["PK", "FK"]]] },
  tags: { y: 575, domain: "catalog", cn: "标签", fields: [["id", ["PK"]], ["name", ["UK"]]] },
  product_images: { y: 667, domain: "catalog", cn: "商品图集", fields: [["id", ["PK"]], ["product_id", ["FK"]], ["url", []], ["sort_order", []]] },
  product_specs: { y: 793, domain: "catalog", cn: "规格维度", fields: [["id", ["PK"]], ["product_id", ["FK"]], ["name", []], ["values", []]] },
  // 商品核心
  products: {
    y: 122, domain: "catalog", cn: "商品主表",
    fields: [
      ["id", ["PK"]], ["category_id", ["FK"]], ["ip_id", ["FK"]], ["character_id", ["FK"]],
      ["title", []], ["sale_mode", []], ["status", []], ["price_min", []], ["sales_count", []],
    ],
  },
  skus: {
    y: 349, domain: "catalog", cn: "SKU",
    fields: [
      ["id", ["PK"]], ["product_id", ["FK"]], ["specs_text", []], ["price", []],
      ["stock", []], ["unlimited_stock", []], ["is_active", []],
    ],
  },
  // 交易域
  cart_items: { y: 122, domain: "trade", cn: "购物车项", fields: [["id", ["PK"]], ["user_id", ["FK"]], ["sku_id", ["FK"]], ["quantity", []], ["selected", []]] },
  orders: {
    y: 265, domain: "trade", cn: "订单主表",
    fields: [
      ["id", ["PK"]], ["order_no", ["UK"]], ["user_id", ["FK"]], ["status", []],
      ["payable_amount", []], ["refund_status", []], ["expire_at", []], ["client_token", []],
    ],
  },
  order_items: {
    y: 459, domain: "trade", cn: "订单明细",
    fields: [
      ["id", ["PK"]], ["order_id", ["FK"]], ["product_id", ["FK"]], ["sku_id", ["FK"]],
      ["unit_price", []], ["quantity", []], ["subtotal", []],
    ],
  },
  payments: { y: 636, domain: "trade", cn: "支付单", fields: [["id", ["PK"]], ["order_id", ["FK"]], ["user_id", ["FK"]], ["payment_no", ["UK"]], ["amount", []], ["status", []]] },
  inventory_logs: {
    y: 796, domain: "trade", cn: "库存流水",
    fields: [
      ["id", ["PK"]], ["sku_id", ["FK"]], ["product_id", ["FK"]], ["order_id", ["FK"]],
      ["operator_admin_id", ["FK"]], ["type", []], ["delta", []], ["stock_after", []],
    ],
  },
  // 账户域
  addresses: { y: 122, domain: "account", cn: "收货地址", fields: [["id", ["PK"]], ["user_id", ["FK"]], ["receiver_name", []], ["phone", []], ["is_default", []]] },
  users: { y: 275, domain: "account", cn: "买家", fields: [["id", ["PK"]], ["email", ["UK"]], ["nickname", []], ["status", []], ["token_version", []]] },
  product_favorites: { y: 428, domain: "account", cn: "商品收藏", fields: [["user_id", ["PK", "FK"]], ["product_id", ["PK", "FK"]], ["created_at", []]] },
  // 运营 / 管理
  admin_users: { y: 122, domain: "admin", cn: "管理员", fields: [["id", ["PK"]], ["username", ["UK"]], ["role", []], ["status", []], ["token_version", []]] },
  admin_audit_logs: { y: 265, domain: "admin", cn: "审计日志", fields: [["id", ["PK"]], ["admin_id", ["FK"]], ["action", []], ["target_type", []], ["target_id", []]] },
  site_settings: { y: 408, domain: "ops", cn: "站点配置", fields: [["key", ["PK"]], ["value", []], ["updated_by", ["FK"]]] },
  banners: { y: 517, domain: "ops", cn: "首页轮播", fields: [["id", ["PK"]], ["title", []], ["sort_order", []], ["is_active", []]] },
  announcements: { y: 643, domain: "ops", cn: "公告", fields: [["id", ["PK"]], ["title", []], ["is_active", []], ["published_at", []]] },
};

const LANES = [
  { x: 30, w: 280, title: "商品扩展（元数据 / 图集）", count: 7, domain: "catalog" },
  { x: 350, w: 280, title: "商品核心", count: 2, domain: "catalog" },
  { x: 700, w: 310, title: "交易域", count: 5, domain: "trade" },
  { x: 1050, w: 280, title: "账户域", count: 3, domain: "account" },
  { x: 1370, w: 280, title: "运营 / 管理", count: 5, domain: "ops" },
];

const TABLE_W = 280;
const BADGE_W = { PK: 18, FK: 18, UK: 18 };

function tableHeight(tb) {
  return 30 + tb.fields.length * 17 + 8;
}

function renderTable(name, tb) {
  const lane = LANES.find((l) => l.title && tb.x === undefined) ? null : null;
  return "";
}

function buildER() {
  const W = 1700, H = 1140;
  const laneX = [30, 350, 700, 1050, 1370];
  const laneW = [280, 280, 310, 280, 280];
  const tX = (name) => {
    if (["ips", "characters", "categories", "product_tags", "tags", "product_images", "product_specs"].includes(name)) return 30;
    if (["products", "skus"].includes(name)) return 350;
    if (["cart_items", "orders", "order_items", "payments", "inventory_logs"].includes(name)) return 700;
    if (["addresses", "users", "product_favorites"].includes(name)) return 1050;
    return 1370;
  };

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto">
      <path d="M1 2 L8 5 L1 8" fill="none" stroke="#64748B" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    </marker>
  </defs>
  <rect width="${W}" height="${H}" fill="#FAFAFD"/>
  <rect x="0" y="0" width="${W}" height="6" fill="#0E7490"/>`;

  // 标题
  s += `
  <text x="30" y="44" font-size="25" font-weight="700" fill="#1D1B2E">数据库 E-R 图（全库 22 张表）</text>
  <text x="30" y="66" font-size="12" fill="#6B7280">SQLite（默认）/ PostgreSQL 16 · SQLAlchemy 2.x · 金额为整数分、时间为 UTC · 仅展示关键字段与主外键关系（完整字段见 DATA_MODEL.md）</text>
  <rect x="${W - 30 - 178}" y="28" width="178" height="30" rx="15" fill="#ECFEFF" stroke="#A5F3FC"/>
  <text x="${W - 30 - 89}" y="47" text-anchor="middle" font-size="11.5" font-weight="600" fill="#155E75">22 表 · 5 域 · 26 外键</text>`;

  // 列头
  LANES.forEach((ln, i) => {
    const d = DOMAIN[ln.domain];
    const isOps = i === 4;
    s += `<rect x="${ln.x}" y="86" width="${ln.w}" height="24" rx="7" fill="${isOps ? "#F0FDF4" : d.light}" stroke="${isOps ? "#BBF7D0" : d.border}"/>
    <text x="${ln.x + 11}" y="102" font-size="11.5" font-weight="700" fill="${isOps ? "#15803D" : d.header}">${esc(ln.title)}</text>
    <text x="${ln.x + ln.w - 10}" y="102" text-anchor="end" font-size="10.5" fill="#64748B">${ln.count} 表</text>`;
  });

  // 表卡片
  Object.entries(TABLES).forEach(([name, tb]) => {
    const x = tX(name), y = tb.y, w = TABLE_W, d = DOMAIN[tb.domain], h = tableHeight(tb);
    s += `<g>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${d.light}" stroke="${d.border}" stroke-width="1.2"/>
      <path d="M${x + 10} ${y} H${x + w - 10} Q${x + w} ${y} ${x + w} ${y + 10} V${y + 30} H${x} V${y + 10} Q${x} ${y} ${x + 10} ${y} Z" fill="${d.header}"/>
      <text x="${x + 12}" y="${y + 20}" font-size="13" font-weight="700" fill="#FFFFFF" font-family="${MONO}">${esc(name)}</text>
      <text x="${x + w - 11}" y="${y + 20}" text-anchor="end" font-size="10.5" fill="#FFFFFF" fill-opacity="0.9">${esc(tb.cn)}</text>`;
    tb.fields.forEach(([field, badges], i) => {
      const by = y + 30 + i * 17;
      const baseY = by + 12.5;
      let bx = x + 10;
      badges.forEach((b) => {
        const bw = BADGE_W[b] || 18;
        const colors = {
          PK: ["#FDE68A", "#92400E"],
          FK: ["#BFDBFE", "#1D4ED8"],
          UK: ["#DDD6FE", "#5B21B6"],
        }[b] || ["#E2E8F0", "#334155"];
        s += `<rect x="${bx}" y="${baseY - 10}" width="${bw}" height="12" rx="3" fill="${colors[0]}"/>
        <text x="${bx + bw / 2}" y="${baseY - 1.5}" text-anchor="middle" font-size="7.5" font-weight="700" fill="${colors[1]}" font-family="${MONO}">${b}</text>`;
        bx += bw + 3;
      });
      const fw = badges.length ? "600" : "400";
      s += `<text x="${bx + 1}" y="${baseY}" font-size="11.5" font-weight="${fw}" fill="${badges.length ? "#1F2937" : "#475569"}" font-family="${MONO}">${esc(field)}</text>`;
    });
    s += `</g>`;
  });

  // ---------------- 关系连线（1:N 外键，起端竖线 = 1，末端三叉 = N） ----------------
  const rel = (pts, opt = {}) => {
    // 简化折角路径
    const p = pts.map(([x, y]) => [x, y]);
    const n = p.length;
    const end = p[n - 1], prev = p[n - 2];
    const dx = end[0] - prev[0], dy = end[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const px = -uy, py = ux;
    // 主线终点缩到三叉顶点（距框 10px）
    const endMain = [end[0] - ux * 10, end[1] - uy * 10];
    let dPath = `M${p[0][0]} ${p[0][1]}`;
    for (let i = 1; i < n - 1; i++) dPath += ` L${p[i][0]} ${p[i][1]}`;
    dPath += ` L${endMain[0]} ${endMain[1]}`;
    // 起点 1 端短竖线（垂直于第一段）
    const [sx, sy] = p[0], [s1x, s1y] = p[1];
    const sdx = s1x - sx, sdy = s1y - sy, sl = Math.hypot(sdx, sdy) || 1;
    const sux = sdx / sl, suy = sdy / sl, spx = -suy, spy = sux;
    const tickC = [sx + sux * 7, sy + suy * 7];
    const t1 = [tickC[0] + spx * 5, tickC[1] + spy * 5];
    const t2 = [tickC[0] - spx * 5, tickC[1] - spy * 5];
    // 末端三叉
    const toes = [
      end,
      [end[0] + px * 5, end[1] + py * 5],
      [end[0] - px * 5, end[1] - py * 5],
    ];
    let out = `<g><path d="${dPath}" fill="none" stroke="#94A3B8" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round"/>
      <line x1="${t1[0]}" y1="${t1[1]}" x2="${t2[0]}" y2="${t2[1]}" stroke="#94A3B8" stroke-width="1.35" stroke-linecap="round"/>`;
    toes.forEach(([tx, ty]) => {
      out += `<line x1="${endMain[0]}" y1="${endMain[1]}" x2="${tx}" y2="${ty}" stroke="#94A3B8" stroke-width="1.35" stroke-linecap="round"/>`;
    });
    out += `</g>`;
    return out;
  };

  // 坐标引用辅助（各表矩形范围）
  const R = {};
  Object.entries(TABLES).forEach(([name, tb]) => {
    R[name] = { x: tX(name), y: tb.y, w: TABLE_W, h: tableHeight(tb) };
  });
  const cx = (n) => R[n].x + R[n].w / 2;
  const cy = (n) => R[n].y + R[n].h / 2;
  const top = (n) => R[n].y;
  const bottom = (n) => R[n].y + R[n].h;
  const left = (n) => R[n].x;
  const right = (n) => R[n].x + R[n].w;

  const lines = [];
  // L1 内部与 L1→L2
  lines.push(rel([[cx("ips"), bottom("ips")], [cx("characters"), top("characters")]]));
  lines.push(rel([[cx("tags"), top("tags")], [cx("product_tags"), bottom("product_tags")]]));
  lines.push(rel([[right("characters"), 280], [left("products"), 280]]));
  lines.push(rel([[right("ips"), 166], [332, 166], [332, 148], [left("products"), 148]]));
  lines.push(rel([[right("categories"), 410], [332, 410], [332, 292], [left("products"), 292]]));
  lines.push(rel([[right("product_tags"), 519], [320, 519], [320, 304], [left("products"), 304]]));
  lines.push(rel([[right("product_images"), 720], [338, 720], [338, 330], [390, 330], [390, bottom("products")]]));
  lines.push(rel([[right("product_specs"), 846], [346, 846], [346, 340], [415, 340], [415, bottom("products")]]));
  // L2 内部
  lines.push(rel([[cx("products"), bottom("products")], [cx("skus"), top("skus")]]));
  // L2→L3
  lines.push(rel([[right("products"), 260], [655, 260], [655, 490], [left("order_items"), 490]]));
  lines.push(rel([[right("products"), 295], [668, 295], [668, 840], [left("inventory_logs"), 840]]));
  lines.push(rel([[right("skus"), 380], [682, 380], [682, 180], [left("cart_items"), 180]]));
  lines.push(rel([[right("skus"), 430], [692, 430], [692, 540], [left("order_items"), 540]]));
  lines.push(rel([[right("skus"), 470], [697, 470], [697, 900], [left("inventory_logs"), 900]]));
  // L3 内部
  lines.push(rel([[cx("orders"), bottom("orders")], [cx("order_items"), top("order_items")]]));
  lines.push(rel([[right("orders"), 390], [1020, 390], [1020, 680], [right("payments"), 680]]));
  lines.push(rel([[right("orders"), 415], [1028, 415], [1028, 850], [right("inventory_logs"), 850]]));
  // L3↔L4
  lines.push(rel([[left("users"), 330], [right("orders"), 330]]));
  lines.push(rel([[left("users"), 295], [1038, 295], [1038, 175], [right("cart_items"), 175]]));
  lines.push(rel([[left("users"), 360], [1046, 360], [1046, 745], [right("payments"), 745]]));
  // L4 内部
  lines.push(rel([[cx("users"), top("users")], [cx("addresses"), bottom("addresses")]]));
  lines.push(rel([[cx("users"), bottom("users")], [cx("product_favorites"), top("product_favorites")]]));
  // products → product_favorites 顶部走廊
  lines.push(rel([[right("products"), 155], [642, 155], [642, 78], [1362, 78], [1362, 472], [right("product_favorites"), 472]]));
  // L5 内部
  lines.push(rel([[cx("admin_users"), bottom("admin_users")], [cx("admin_audit_logs"), top("admin_audit_logs")]]));
  lines.push(rel([[right("admin_users"), 180], [1668, 180], [1668, 450], [right("site_settings"), 450]]));
  // admin_users → inventory_logs（底部走廊）
  lines.push(rel([[left("admin_users"), 165], [1352, 165], [1352, 1008], [850, 1008], [850, bottom("inventory_logs")]]));

  s += `\n  <g id="relations">${lines.join("")}\n  </g>`;

  // 关系标注（少量长线）
  s += `
  <rect x="1000" y="65" width="118" height="18" rx="4" fill="#FAFAFD" fill-opacity="0.96"/>
  <text x="1006" y="78" font-size="10.5" fill="#64748B">products → product_favorites</text>
  <rect x="1090" y="998" width="84" height="18" rx="4" fill="#FAFAFD" fill-opacity="0.96"/>
  <text x="1096" y="1011" font-size="10.5" fill="#64748B">admin_users 操作人</text>`;

  // 图例
  const ly = 1068;
  s += `
  <rect x="30" y="${ly}" width="${W - 60}" height="40" rx="10" fill="#FFFFFF" stroke="#E2E8F0"/>
  <text x="48" y="${ly + 25}" font-size="11.5" font-weight="700" fill="#334155">图例</text>
  <line x1="96" y1="${ly + 21}" x2="148" y2="${ly + 21}" stroke="#94A3B8" stroke-width="1.35"/>
  <line x1="103" y1="${ly + 16}" x2="103" y2="${ly + 26}" stroke="#94A3B8" stroke-width="1.35"/>
  <line x1="138" y1="${ly + 21}" x2="148" y2="${ly + 16}" stroke="#94A3B8" stroke-width="1.35"/>
  <line x1="138" y1="${ly + 21}" x2="148" y2="${ly + 26}" stroke="#94A3B8" stroke-width="1.35"/>
  <text x="156" y="${ly + 25}" font-size="11" fill="#475569">1（起端竖线）→ N（末端三叉）外键关系</text>
  <rect x="400" y="${ly + 13}" width="11" height="11" rx="2.5" fill="#FDE68A"/><text x="416" y="${ly + 23}" font-size="10.5" fill="#475569">PK 主键</text>
  <rect x="475" y="${ly + 13}" width="11" height="11" rx="2.5" fill="#BFDBFE"/><text x="491" y="${ly + 23}" font-size="10.5" fill="#475569">FK 外键</text>
  <rect x="550" y="${ly + 13}" width="11" height="11" rx="2.5" fill="#DDD6FE"/><text x="566" y="${ly + 23}" font-size="10.5" fill="#475569">UK 唯一</text>
  <text x="630" y="${ly + 25}" font-size="10.5" fill="#64748B">色块：</text>`;
  const chips = [
    ["account", "账户域"],
    ["catalog", "商品域"],
    ["trade", "交易域"],
    ["ops", "运营域"],
    ["admin", "管理/审计"],
  ];
  let cxp = 676;
  chips.forEach(([k, label]) => {
    const d = DOMAIN[k];
    s += `<rect x="${cxp}" y="${ly + 13}" width="12" height="12" rx="3" fill="${d.chip}" stroke="${d.border}"/>
    <text x="${cxp + 17}" y="${ly + 24}" font-size="10.5" fill="#475569">${label}</text>`;
    cxp += 78;
  });
  s += `
  <text x="${W - 48}" y="${ly + 25}" text-anchor="end" font-size="10.5" fill="#94A3B8">ips / characters / tags 为扩展保留（前台 v2 不展示）· 22 表 = 21 业务表 + product_tags 关联表</text>`;
  s += `<text x="30" y="${H - 8}" font-size="10" fill="#94A3B8">来源：backend/app/models/*.py（SQLAlchemy 2.x）· docs/DATA_MODEL.md v2.0 · 仅示意关键字段，类型与约束见 §1.7 与 DATA_MODEL.md</text>`;
  s += `</svg>`;
  return s;
}

/* ==========================================================================
 * 输出
 * ========================================================================== */
const files = {
  "storefront-architecture.svg": buildStorefront(),
  "admin-architecture.svg": buildAdmin(),
  "database-er.svg": buildER(),
};
for (const [name, content] of Object.entries(files)) {
  fs.writeFileSync(path.join(OUT, name), content, "utf8");
  console.log("written", name, content.length, "chars");
}

/* ==========================================================================
 * 4. 核心交易域 E-R 图（9 表，放大版）
 * ========================================================================== */
function buildCoreER() {
  const W = 1340, H = 880;
  const ER_COLORS = {
    account: { header: "#6D28D9", light: "#F5F3FF", border: "#C4B5FD" },
    catalog: { header: "#0E7490", light: "#ECFEFF", border: "#A5F3FC" },
    trade: { header: "#C2410C", light: "#FFF7ED", border: "#FED7AA" },
  };
  const boxes = {
    users: { x: 50, y: 120, w: 250, cn: "买家", domain: "account", fields: [["id", ["PK"]], ["email", ["UK"]], ["nickname", []], ["status", []]] },
    cart_items: { x: 370, y: 120, w: 250, cn: "购物车项", domain: "trade", fields: [["id", ["PK"]], ["user_id", ["FK"]], ["sku_id", ["FK"]], ["quantity", []], ["selected", []]] },
    orders: { x: 370, y: 310, w: 250, cn: "订单主表", domain: "trade", fields: [["id", ["PK"]], ["order_no", ["UK"]], ["user_id", ["FK"]], ["status", []], ["payable_amount", []], ["refund_status", []], ["expire_at", []]] },
    payments: { x: 370, y: 530, w: 250, cn: "支付单", domain: "trade", fields: [["id", ["PK"]], ["order_id", ["FK"]], ["user_id", ["FK"]], ["payment_no", ["UK"]], ["amount", []], ["status", []]] },
    order_items: { x: 700, y: 310, w: 260, cn: "订单明细", domain: "trade", fields: [["id", ["PK"]], ["order_id", ["FK"]], ["product_id", ["FK"]], ["sku_id", ["FK"]], ["unit_price", []], ["quantity", []], ["subtotal", []]] },
    inventory_logs: { x: 700, y: 530, w: 260, cn: "库存流水", domain: "trade", fields: [["id", ["PK"]], ["sku_id", ["FK"]], ["product_id", ["FK"]], ["order_id", ["FK"]], ["type", []], ["delta", []], ["stock_after", []]] },
    categories: { x: 1030, y: 120, w: 250, cn: "分类", domain: "catalog", fields: [["id", ["PK"]], ["name", ["UK"]], ["sort_order", []]] },
    products: { x: 1030, y: 240, w: 250, cn: "商品主表", domain: "catalog", fields: [["id", ["PK"]], ["category_id", ["FK"]], ["title", []], ["sale_mode", []], ["status", []], ["price_min", []], ["sales_count", []]] },
    skus: { x: 1030, y: 440, w: 250, cn: "SKU", domain: "catalog", fields: [["id", ["PK"]], ["product_id", ["FK"]], ["specs_text", []], ["price", []], ["stock", []], ["unlimited_stock", []]] },
  };
  const hOf = (b) => 30 + b.fields.length * 17 + 8;

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="#FAFAFD"/>
  <rect x="0" y="0" width="${W}" height="6" fill="#0E7490"/>
  <text x="40" y="44" font-size="24" font-weight="700" fill="#1D1B2E">核心交易域 E-R 图（放大版 · 9 表）</text>
  <text x="40" y="66" font-size="12" fill="#6B7280">买家 → 购物车 / 订单 → 明细 / 支付 / 库存流水 → 商品 / SKU · 主要展示主外键与交易链路；完整 22 表见全库 E-R 图</text>
  <rect x="${W - 40 - 196}" y="28" width="196" height="30" rx="15" fill="#FFF7ED" stroke="#FED7AA"/>
  <text x="${W - 40 - 98}" y="47" text-anchor="middle" font-size="11.5" font-weight="600" fill="#C2410C">核心交易 · 放大视图</text>`;

  // 列标题
  const captions = [
    [50, "买家 / 购物车", "#6D28D9"],
    [370, "订单 / 支付", "#C2410C"],
    [700, "明细 / 库存流水", "#C2410C"],
    [1030, "商品 / SKU", "#0E7490"],
  ];
  captions.forEach(([x, label, color]) => {
    s += `<circle cx="${x + 5}" cy="96" r="4" fill="${color}"/>
    <text x="${x + 15}" y="100" font-size="12" font-weight="700" fill="${color}">${label}</text>`;
  });

  // 卡片
  Object.entries(boxes).forEach(([name, b]) => {
    const c = ER_COLORS[b.domain], h = hOf(b);
    b.h = h;
    s += `<g>
      <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${h}" rx="10" fill="${c.light}" stroke="${c.border}" stroke-width="1.3"/>
      <path d="M${b.x + 10} ${b.y} H${b.x + b.w - 10} Q${b.x + b.w} ${b.y} ${b.x + b.w} ${b.y + 10} V${b.y + 30} H${b.x} V${b.y + 10} Q${b.x} ${b.y} ${b.x + 10} ${b.y} Z" fill="${c.header}"/>
      <text x="${b.x + 12}" y="${b.y + 20}" font-size="13.5" font-weight="700" fill="#FFFFFF" font-family="${MONO}">${esc(name)}</text>
      <text x="${b.x + b.w - 11}" y="${b.y + 20}" text-anchor="end" font-size="10.5" fill="#FFFFFF" fill-opacity="0.9">${esc(b.cn)}</text>`;
    b.fields.forEach(([field, badges], i) => {
      const baseY = b.y + 30 + i * 17 + 12.5;
      let bx = b.x + 10;
      badges.forEach((bd) => {
        const bw = 18;
        const [bg, fg] = { PK: ["#FDE68A", "#92400E"], FK: ["#BFDBFE", "#1D4ED8"], UK: ["#DDD6FE", "#5B21B6"] }[bd];
        s += `<rect x="${bx}" y="${baseY - 10}" width="${bw}" height="12" rx="3" fill="${bg}"/>
        <text x="${bx + 9}" y="${baseY - 1.5}" text-anchor="middle" font-size="7.5" font-weight="700" fill="${fg}" font-family="${MONO}">${bd}</text>`;
        bx += bw + 3;
      });
      s += `<text x="${bx + 1}" y="${baseY}" font-size="12" font-weight="${badges.length ? 600 : 400}" fill="${badges.length ? "#1F2937" : "#475569"}" font-family="${MONO}">${esc(field)}</text>`;
    });
    s += `</g>`;
  });

  // 连线
  const rel = (pts) => {
    const p = pts;
    const end = p[p.length - 1], prev = p[p.length - 2];
    const dx = end[0] - prev[0], dy = end[1] - prev[1], len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, px = -uy, py = ux;
    const endMain = [end[0] - ux * 10, end[1] - uy * 10];
    let d = `M${p[0][0]} ${p[0][1]}`;
    for (let i = 1; i < p.length - 1; i++) d += ` L${p[i][0]} ${p[i][1]}`;
    d += ` L${endMain[0]} ${endMain[1]}`;
    const [sx, sy] = p[0], [s1x, s1y] = p[1];
    const sdx = s1x - sx, sdy = s1y - sy, sl = Math.hypot(sdx, sdy) || 1;
    const sux = sdx / sl, suy = sdy / sl, spx = -suy, spy = sux;
    const tickC = [sx + sux * 7, sy + suy * 7];
    let out = `<g><path d="${d}" fill="none" stroke="#8A99AD" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>
      <line x1="${tickC[0] + spx * 5}" y1="${tickC[1] + spy * 5}" x2="${tickC[0] - spx * 5}" y2="${tickC[1] - spy * 5}" stroke="#8A99AD" stroke-width="1.5" stroke-linecap="round"/>`;
    [[end[0], end[1]], [end[0] + px * 5, end[1] + py * 5], [end[0] - px * 5, end[1] - py * 5]].forEach(([tx, ty]) => {
      out += `<line x1="${endMain[0]}" y1="${endMain[1]}" x2="${tx}" y2="${ty}" stroke="#8A99AD" stroke-width="1.5" stroke-linecap="round"/>`;
    });
    return out + `</g>`;
  };

  const L = [];
  // 买家 → 购物车 / 订单 / 支付
  L.push(rel([[300, 160], [370, 160]]));
  L.push(rel([[300, 195], [340, 195], [340, 350], [370, 350]]));
  L.push(rel([[300, 210], [322, 210], [322, 590], [370, 590]]));
  // 购物车 ← SKU（自右向左）
  L.push(rel([[1030, 490], [1008, 490], [1008, 180], [620, 180]]));
  // 订单 → 明细 / 支付 / 库存流水
  L.push(rel([[620, 350], [700, 350]]));
  L.push(rel([[495, 467], [495, 530]]));
  L.push(rel([[560, 467], [560, 505], [790, 505], [790, 530]]));
  // 商品 → 分类 / SKU / 明细 / 库存
  L.push(rel([[1155, 209], [1155, 240]]));
  L.push(rel([[1155, 397], [1155, 440]]));
  L.push(rel([[1030, 340], [960, 340]]));
  L.push(rel([[1030, 385], [972, 385], [972, 500], [840, 500], [840, 530]]));
  L.push(rel([[1030, 470], [995, 470], [995, 420], [960, 420]]));
  L.push(rel([[1030, 570], [960, 570]]));
  // SKU → 库存流水（下方独立一条线）
  // （上面 570 即 skus→inventory_logs；订单行已有 3 条）
  s += `\n  <g>${L.join("")}\n  </g>`;

  // 图例
  const ly = 760;
  s += `
  <rect x="40" y="${ly}" width="${W - 80}" height="42" rx="10" fill="#FFFFFF" stroke="#E2E8F0"/>
  <text x="58" y="${ly + 26}" font-size="11.5" font-weight="700" fill="#334155">图例</text>
  <line x1="106" y1="${ly + 22}" x2="158" y2="${ly + 22}" stroke="#8A99AD" stroke-width="1.5"/>
  <line x1="113" y1="${ly + 17}" x2="113" y2="${ly + 27}" stroke="#8A99AD" stroke-width="1.5"/>
  <line x1="148" y1="${ly + 22}" x2="158" y2="${ly + 17}" stroke="#8A99AD" stroke-width="1.5"/>
  <line x1="148" y1="${ly + 22}" x2="158" y2="${ly + 27}" stroke="#8A99AD" stroke-width="1.5"/>
  <text x="166" y="${ly + 26}" font-size="11" fill="#475569">1（起端竖线）→ N（末端三叉）外键关系</text>
  <rect x="430" y="${ly + 15}" width="12" height="12" rx="3" fill="#FDE68A"/><text x="448" y="${ly + 25}" font-size="10.5" fill="#475569">PK 主键</text>
  <rect x="512" y="${ly + 15}" width="12" height="12" rx="3" fill="#BFDBFE"/><text x="530" y="${ly + 25}" font-size="10.5" fill="#475569">FK 外键</text>
  <rect x="594" y="${ly + 15}" width="12" height="12" rx="3" fill="#DDD6FE"/><text x="612" y="${ly + 25}" font-size="10.5" fill="#475569">UK 唯一</text>
  <circle cx="700" cy="${ly + 21}" r="4" fill="#6D28D9"/><text x="710" y="${ly + 25}" font-size="10.5" fill="#475569">账户</text>
  <circle cx="756" cy="${ly + 21}" r="4" fill="#0E7490"/><text x="766" y="${ly + 25}" font-size="10.5" fill="#475569">商品</text>
  <circle cx="812" cy="${ly + 21}" r="4" fill="#C2410C"/><text x="822" y="${ly + 25}" font-size="10.5" fill="#475569">交易</text>
  <text x="${W - 58}" y="${ly + 26}" text-anchor="end" font-size="10.5" fill="#94A3B8">省略：地址 / 收藏 / 图集 / 规格 / 管理员 / 轮播 / 公告 / 配置等 13 张表（见全库图）</text>
  <text x="40" y="${H - 8}" font-size="10" fill="#94A3B8">来源：backend/app/models/{user,catalog,trade}.py · 字段口径：金额为整数分、时间存 UTC · 关联删除行为见 DATA_MODEL.md</text>
  </svg>`;
  return s;
}

fs.writeFileSync(path.join(OUT, "database-er-core.svg"), buildCoreER(), "utf8");
console.log("written database-er-core.svg");


/* ==========================================================================
 * 5. 数据库设计文档 E-R 图（v3.0 · 17 表全库 + 核心交易域 9 表）
 *    对应 docs/动漫周边商城数据库设计文档.md §1.4
 * ========================================================================== */

const ER_DOM = {
  account: { label: "账户域", header: "#6D28D9", light: "#F5F3FF", border: "#C4B5FD" },
  trade: { label: "交易域", header: "#C2410C", light: "#FFF7ED", border: "#FED7AA" },
  catalog: { label: "商品域", header: "#0E7490", light: "#ECFEFF", border: "#A5F3FC" },
  content: { label: "内容运营", header: "#15803D", light: "#F0FDF4", border: "#BBF7D0" },
  system: { label: "配置审计", header: "#BE185D", light: "#FDF2F8", border: "#FBCFE8" },
};

function erTableSvg(t) {
  const c = ER_DOM[t.domain];
  const h = 30 + t.fields.length * 17 + 8;
  let s = `<g>
    <rect x="${t.x}" y="${t.y}" width="${t.w}" height="${h}" rx="10" fill="${c.light}" stroke="${c.border}" stroke-width="1.3"/>
    <path d="M${t.x + 10} ${t.y} H${t.x + t.w - 10} Q${t.x + t.w} ${t.y} ${t.x + t.w} ${t.y + 10} V${t.y + 30} H${t.x} V${t.y + 10} Q${t.x} ${t.y} ${t.x + 10} ${t.y} Z" fill="${c.header}"/>
    <text x="${t.x + 12}" y="${t.y + 20}" font-size="13" font-weight="700" fill="#FFFFFF" font-family="${MONO}">${esc(t.name)}</text>
    <text x="${t.x + t.w - 11}" y="${t.y + 20}" text-anchor="end" font-size="10.5" fill="#FFFFFF" fill-opacity="0.92">${esc(t.cn)}</text>`;
  t.fields.forEach(([field, badges], i) => {
    const cy = t.y + 30 + i * 17 + 12.5;
    let bx = t.x + 10;
    badges.forEach((b) => {
      const colors = {
        PK: ["#FDE68A", "#92400E"],
        FK: ["#BFDBFE", "#1D4ED8"],
        UK: ["#DDD6FE", "#5B21B6"],
      }[b];
      s += `<rect x="${bx}" y="${cy - 10}" width="18" height="12" rx="3" fill="${colors[0]}"/>
        <text x="${bx + 9}" y="${cy - 1.5}" text-anchor="middle" font-size="7.5" font-weight="700" fill="${colors[1]}" font-family="${MONO}">${b}</text>`;
      bx += 21;
    });
    s += `<text x="${bx + 1}" y="${cy}" font-size="11.5" font-weight="${badges.length ? 600 : 400}" fill="${badges.length ? "#1F2937" : "#475569"}" font-family="${MONO}">${esc(field)}</text>`;
  });
  return s + `</g>`;
}

function erRelSvg(pts) {
  const p = pts;
  const end = p[p.length - 1], prev = p[p.length - 2];
  const dx = end[0] - prev[0], dy = end[1] - prev[1], len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len, px = -uy, py = ux;
  const endMain = [end[0] - ux * 10, end[1] - uy * 10];
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) d += ` L${p[i][0]} ${p[i][1]}`;
  d += ` L${endMain[0]} ${endMain[1]}`;
  const [sx, sy] = p[0], [s1x, s1y] = p[1];
  const sdx = s1x - sx, sdy = s1y - sy, sl = Math.hypot(sdx, sdy) || 1;
  const sux = sdx / sl, suy = sdy / sl, spx = -suy, spy = sux;
  const tc = [sx + sux * 7, sy + suy * 7];
  let out = `<g><path d="${d}" fill="none" stroke="#8A99AD" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>
    <line x1="${tc[0] + spx * 5}" y1="${tc[1] + spy * 5}" x2="${tc[0] - spx * 5}" y2="${tc[1] - spy * 5}" stroke="#8A99AD" stroke-width="1.5" stroke-linecap="round"/>`;
  [[end[0], end[1]], [end[0] + px * 5, end[1] + py * 5], [end[0] - px * 5, end[1] - py * 5]].forEach(([tx, ty]) => {
    out += `<line x1="${endMain[0]}" y1="${endMain[1]}" x2="${tx}" y2="${ty}" stroke="#8A99AD" stroke-width="1.5" stroke-linecap="round"/>`;
  });
  return out + `</g>`;
}

function erLegendSvg(W, y, note) {
  return `
  <rect x="30" y="${y}" width="${W - 60}" height="40" rx="10" fill="#FFFFFF" stroke="#E2E8F0"/>
  <text x="46" y="${y + 25}" font-size="11.5" font-weight="700" fill="#334155">图例</text>
  <line x1="90" y1="${y + 21}" x2="146" y2="${y + 21}" stroke="#8A99AD" stroke-width="1.5"/>
  <line x1="98" y1="${y + 16}" x2="98" y2="${y + 26}" stroke="#8A99AD" stroke-width="1.5"/>
  <line x1="136" y1="${y + 21}" x2="146" y2="${y + 16}" stroke="#8A99AD" stroke-width="1.5"/>
  <line x1="136" y1="${y + 21}" x2="146" y2="${y + 26}" stroke="#8A99AD" stroke-width="1.5"/>
  <text x="154" y="${y + 25}" font-size="11" fill="#475569">1（起端竖线）→ N（末端三叉）外键关系</text>
  <rect x="398" y="${y + 14}" width="12" height="12" rx="3" fill="#FDE68A"/><text x="416" y="${y + 24}" font-size="10.5" fill="#475569">PK 主键</text>
  <rect x="478" y="${y + 14}" width="12" height="12" rx="3" fill="#BFDBFE"/><text x="496" y="${y + 24}" font-size="10.5" fill="#475569">FK 外键</text>
  <rect x="558" y="${y + 14}" width="12" height="12" rx="3" fill="#DDD6FE"/><text x="576" y="${y + 24}" font-size="10.5" fill="#475569">UK 唯一</text>
  <circle cx="664" cy="${y + 20}" r="4" fill="#6D28D9"/><text x="674" y="${y + 24}" font-size="10.5" fill="#475569">账户</text>
  <circle cx="720" cy="${y + 20}" r="4" fill="#C2410C"/><text x="730" y="${y + 24}" font-size="10.5" fill="#475569">交易</text>
  <circle cx="776" cy="${y + 20}" r="4" fill="#0E7490"/><text x="786" y="${y + 24}" font-size="10.5" fill="#475569">商品</text>
  <circle cx="832" cy="${y + 20}" r="4" fill="#15803D"/><text x="842" y="${y + 24}" font-size="10.5" fill="#475569">内容</text>
  <circle cx="888" cy="${y + 20}" r="4" fill="#BE185D"/><text x="898" y="${y + 24}" font-size="10.5" fill="#475569">配置 / 审计</text>
  <text x="${W - 46}" y="${y + 24}" text-anchor="end" font-size="10.5" fill="#94A3B8">${esc(note)}</text>`;
}

/* ---- 5.1 全库 17 表 E-R 图 ---- */
function buildFullDbER() {
  const W = 1720, H = 1236;
  const lanes = [
    { x: 30, w: 280, title: "① 账户域", domain: "account", count: "3 表" },
    { x: 370, w: 310, title: "② 交易域", domain: "trade", count: "5 表" },
    { x: 740, w: 290, title: "③ 商品域", domain: "catalog", count: "5 表" },
    { x: 1090, w: 250, title: "④ 内容运营", domain: "content", count: "2 表" },
    { x: 1400, w: 280, title: "⑤ 配置 / 审计", domain: "system", count: "2 表" },
  ];
  const tables = [
    { name: "users", cn: "账号（买家 / 管理员）", domain: "account", x: 30, y: 126, w: 280, fields: [
      ["id", ["PK"]], ["role", []], ["email", ["UK"]], ["username", ["UK"]], ["nickname", []], ["status", []], ["token_version", []]] },
    { name: "addresses", cn: "收货地址", domain: "account", x: 30, y: 303, w: 280, fields: [
      ["id", ["PK"]], ["user_id", ["FK"]], ["receiver_name", []], ["phone", []], ["is_default", []], ["postal_code", []]] },
    { name: "favorites", cn: "收藏", domain: "account", x: 30, y: 463, w: 280, fields: [
      ["user_id", ["PK", "FK"]], ["product_id", ["PK", "FK"]], ["created_at", []]] },
    { name: "cart_items", cn: "购物车项", domain: "trade", x: 370, y: 126, w: 310, fields: [
      ["id", ["PK"]], ["user_id", ["FK"]], ["sku_id", ["FK"]], ["quantity", []], ["selected", []]] },
    { name: "orders", cn: "订单主表", domain: "trade", x: 370, y: 269, w: 310, fields: [
      ["id", ["PK"]], ["order_no", ["UK"]], ["user_id", ["FK"]], ["status", []], ["goods_amount", []], ["shipping_fee", []],
      ["payable_amount", []], ["paid_amount", []], ["refund_status", []], ["client_token", []], ["expire_at", []], ["paid_at", []], ["cancelled_by", []]] },
    { name: "order_items", cn: "订单明细（快照）", domain: "trade", x: 370, y: 548, w: 310, fields: [
      ["id", ["PK"]], ["order_id", ["FK"]], ["product_id", ["FK"]], ["sku_id", ["FK"]], ["title", []], ["specs_text", []],
      ["unit_price", []], ["quantity", []], ["subtotal", []], ["stock_deducted", []], ["restocked", []]] },
    { name: "payments", cn: "支付单", domain: "trade", x: 370, y: 793, w: 310, fields: [
      ["id", ["PK"]], ["payment_no", ["UK"]], ["order_id", ["FK"]], ["user_id", ["FK"]], ["amount", []], ["status", []], ["paid_at", []]] },
    { name: "inventory_logs", cn: "库存流水", domain: "trade", x: 370, y: 970, w: 310, fields: [
      ["id", ["PK"]], ["sku_id", ["FK"]], ["product_id", ["FK"]], ["order_id", ["FK"]], ["operator_id", ["FK"]], ["type", []], ["delta", []], ["stock_after", []]] },
    { name: "product_images", cn: "商品图集", domain: "catalog", x: 740, y: 126, w: 290, fields: [
      ["id", ["PK"]], ["product_id", ["FK"]], ["url", []], ["sort_order", []]] },
    { name: "product_specs", cn: "规格维度", domain: "catalog", x: 740, y: 252, w: 290, fields: [
      ["id", ["PK"]], ["product_id", ["FK"]], ["name", []], ["values_json", []]] },
    { name: "product_skus", cn: "SKU", domain: "catalog", x: 740, y: 378, w: 290, fields: [
      ["id", ["PK"]], ["product_id", ["FK"]], ["specs_text", []], ["price", []], ["original_price", []], ["stock", []], ["unlimited_stock", []], ["is_active", []]] },
    { name: "products", cn: "商品 SPU", domain: "catalog", x: 740, y: 572, w: 290, fields: [
      ["id", ["PK"]], ["category_id", ["FK"]], ["title", []], ["circle_name", []], ["sale_mode", []], ["status", []], ["price_min", []],
      ["price_max", []], ["stock_total", []], ["has_unlimited_stock", []], ["sales_count", []], ["published_at", []]] },
    { name: "categories", cn: "分类（两级）", domain: "catalog", x: 740, y: 834, w: 290, fields: [
      ["id", ["PK"]], ["parent_id", ["FK"]], ["name", []], ["level", []], ["sort_order", []]] },
    { name: "banners", cn: "首页轮播", domain: "content", x: 1090, y: 126, w: 250, fields: [
      ["id", ["PK"]], ["title", []], ["eyebrow", []], ["theme", []], ["link_type", []], ["link_url", []], ["is_active", []]] },
    { name: "announcements", cn: "商城公告", domain: "content", x: 1090, y: 303, w: 250, fields: [
      ["id", ["PK"]], ["title", []], ["is_pinned", []], ["is_active", []], ["published_at", []]] },
    { name: "site_settings", cn: "站点设置", domain: "system", x: 1400, y: 126, w: 280, fields: [
      ["key", ["PK"]], ["value_json", []], ["updated_by", ["FK"]], ["updated_at", []]] },
    { name: "admin_audit_logs", cn: "后台操作日志", domain: "system", x: 1400, y: 252, w: 280, fields: [
      ["id", ["PK"]], ["admin_id", ["FK"]], ["admin_username", []], ["action", []], ["target_type", []], ["target_id", []], ["created_at", []]] },
  ];
  const relations = [
    [[90, 283], [90, 303]],                                                  // users → addresses
    [[30, 200], [18, 200], [18, 500], [30, 500]],                            // users → favorites
    [[310, 170], [370, 170]],                                                // users → cart_items
    [[310, 230], [336, 230], [336, 310], [370, 310]],                        // users → orders
    [[310, 250], [348, 250], [348, 840], [370, 840]],                        // users → payments
    [[310, 270], [360, 270], [360, 1090], [370, 1090]],                      // users → inventory_logs（操作人）
    [[450, 528], [450, 548]],                                                // orders → order_items
    [[680, 500], [688, 500], [688, 840], [680, 840]],                        // orders → payments
    [[680, 512], [700, 512], [700, 1060], [680, 1060]],                      // orders → inventory_logs
    [[740, 700], [680, 700]],                                                // products → order_items
    [[740, 470], [712, 470], [712, 620], [680, 620]],                        // product_skus → order_items
    [[740, 430], [724, 430], [724, 215], [680, 215]],                        // product_skus → cart_items
    [[760, 814], [760, 824], [734, 824], [734, 1152], [60, 1152], [60, 552]], // products → favorites
    [[1030, 590], [1048, 590], [1048, 180], [1030, 180]],                    // products → product_images
    [[1030, 620], [1064, 620], [1064, 300], [1030, 300]],                    // products → product_specs
    [[880, 572], [880, 552]],                                                // products → product_skus
    [[880, 834], [880, 814]],                                                // categories → products
  ];

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="#FAFAFD"/>
  <rect x="0" y="0" width="${W}" height="6" fill="#0E7490"/>
  <text x="40" y="46" font-size="25" font-weight="700" fill="#1D1B2E">数据库 E-R 图（全库 17 张表）</text>
  <text x="40" y="69" font-size="12.5" fill="#6B7280">次元小铺数据库 v3.0 · SQLite（默认）/ PostgreSQL 16 · 22 条外键 · 仅列关键字段，完整字段见设计文档 §3–§5 数据字典</text>
  <rect x="${W - 40 - 214}" y="28" width="214" height="30" rx="15" fill="#ECFEFF" stroke="#A5F3FC"/>
  <text x="${W - 40 - 107}" y="47" text-anchor="middle" font-size="11.5" font-weight="600" fill="#155E75">17 表 · 5 域 · 22 外键</text>`;

  lanes.forEach((ln) => {
    const d = ER_DOM[ln.domain];
    s += `<rect x="${ln.x - 10}" y="82" width="${ln.w + 20}" height="1072" rx="14" fill="#FFFFFF" fill-opacity="0.72" stroke="#EEECF7"/>`;
    s += `<circle cx="${ln.x + 4}" cy="100" r="4" fill="${d.header}"/>
    <text x="${ln.x + 14}" y="104" font-size="12" font-weight="700" fill="${d.header}">${esc(ln.title)}</text>
    <text x="${ln.x + ln.w - 2}" y="104" text-anchor="end" font-size="10.5" fill="#64748B">${ln.count}</text>`;
  });

  s += `<g>${relations.map(erRelSvg).join("")}</g>`;
  tables.forEach((t) => { s += erTableSvg(t); });
  s += erLegendSvg(W, 1172, "配置/审计表的 updated_by、admin_id 指向 users（省略长线）");
  s += `<text x="40" y="${H - 8}" font-size="10" fill="#94A3B8">来源：docs/sql/schema_sqlite.sql（v3.0）· 金额为整数分、时间为 UTC 文本 · 删除行为（CASCADE / RESTRICT / SET NULL）见设计文档 §1.5</text>
  </svg>`;
  return s;
}

/* ---- 5.2 核心交易域 E-R 图（9 表放大） ---- */
function buildCoreDbER() {
  const W = 1220, H = 850;
  const lanes = [
    { x: 30, w: 260, title: "① 买家 / 购物车", domain: "account" },
    { x: 330, w: 260, title: "② 订单 / 支付 / 库存", domain: "trade" },
    { x: 630, w: 260, title: "③ 订单明细", domain: "trade" },
    { x: 930, w: 260, title: "④ 商品 / 类目 / SKU", domain: "catalog" },
  ];
  const tables = [
    { name: "users", cn: "账号（买家）", domain: "account", x: 40, y: 110, w: 240, fields: [
      ["id", ["PK"]], ["role", []], ["email", ["UK"]], ["nickname", []], ["status", []]] },
    { name: "cart_items", cn: "购物车项", domain: "account", x: 40, y: 270, w: 240, fields: [
      ["id", ["PK"]], ["user_id", ["FK"]], ["sku_id", ["FK"]], ["quantity", []], ["selected", []]] },
    { name: "orders", cn: "订单主表", domain: "trade", x: 340, y: 110, w: 240, fields: [
      ["id", ["PK"]], ["order_no", ["UK"]], ["user_id", ["FK"]], ["status", []], ["payable_amount", []], ["refund_status", []], ["expire_at", []]] },
    { name: "payments", cn: "支付单", domain: "trade", x: 340, y: 320, w: 240, fields: [
      ["id", ["PK"]], ["payment_no", ["UK"]], ["order_id", ["FK"]], ["user_id", ["FK"]], ["amount", []], ["status", []], ["paid_at", []]] },
    { name: "inventory_logs", cn: "库存流水", domain: "trade", x: 340, y: 530, w: 240, fields: [
      ["id", ["PK"]], ["sku_id", ["FK"]], ["product_id", ["FK"]], ["order_id", ["FK"]], ["operator_id", ["FK"]], ["type", []], ["delta", []], ["stock_after", []]] },
    { name: "order_items", cn: "订单明细（快照）", domain: "trade", x: 640, y: 110, w: 240, fields: [
      ["id", ["PK"]], ["order_id", ["FK"]], ["product_id", ["FK"]], ["sku_id", ["FK"]], ["title", []], ["specs_text", []], ["unit_price", []], ["quantity", []], ["subtotal", []]] },
    { name: "categories", cn: "分类（两级）", domain: "catalog", x: 940, y: 110, w: 240, fields: [
      ["id", ["PK"]], ["parent_id", ["FK"]], ["name", []], ["level", []], ["sort_order", []]] },
    { name: "products", cn: "商品 SPU", domain: "catalog", x: 940, y: 253, w: 240, fields: [
      ["id", ["PK"]], ["category_id", ["FK"]], ["title", []], ["sale_mode", []], ["status", []], ["price_min", []], ["price_max", []], ["stock_total", []]] },
    { name: "product_skus", cn: "SKU", domain: "catalog", x: 940, y: 450, w: 240, fields: [
      ["id", ["PK"]], ["product_id", ["FK"]], ["specs_text", []], ["price", []], ["original_price", []], ["stock", []], ["unlimited_stock", []], ["is_active", []]] },
  ];
  const relations = [
    [[140, 233], [140, 270]],                                  // users → cart_items
    [[280, 160], [340, 160]],                                  // users → orders
    [[280, 200], [310, 200], [310, 400], [340, 400]],          // users → payments
    [[280, 225], [325, 225], [325, 600], [340, 600]],          // users → inventory_logs（操作人）
    [[580, 180], [640, 180]],                                  // orders → order_items
    [[430, 267], [430, 320]],                                  // orders → payments
    [[580, 250], [610, 250], [610, 560], [580, 560]],          // orders → inventory_logs
    [[1000, 624], [1000, 728], [140, 728], [140, 393]],        // product_skus → cart_items
    [[940, 520], [905, 520], [905, 280], [880, 280]],          // product_skus → order_items
    [[980, 624], [980, 670], [580, 670]],                      // product_skus → inventory_logs
    [[940, 270], [880, 270]],                                  // products → order_items
    [[1060, 427], [1060, 450]],                                // products → product_skus
    [[1060, 233], [1060, 253]],                                // categories → products
  ];

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">
  <rect width="${W}" height="${H}" fill="#FAFAFD"/>
  <rect x="0" y="0" width="${W}" height="6" fill="#C2410C"/>
  <text x="40" y="44" font-size="23" font-weight="700" fill="#1D1B2E">核心交易域 E-R 图（放大版 · 9 表）</text>
  <text x="40" y="66" font-size="12" fill="#6B7280">买家 → 购物车 / 订单 → 明细 / 支付 / 库存流水 → 商品 / SKU；外键端点：起端竖线 = 1，末端三叉 = N</text>
  <rect x="${W - 40 - 196}" y="28" width="196" height="30" rx="15" fill="#FFF7ED" stroke="#FED7AA"/>
  <text x="${W - 40 - 98}" y="47" text-anchor="middle" font-size="11.5" font-weight="600" fill="#C2410C">核心交易 · 放大视图</text>`;

  lanes.forEach((ln) => {
    const d = ER_DOM[ln.domain];
    s += `<rect x="${ln.x - 10}" y="82" width="${ln.w + 20}" height="652" rx="14" fill="#FFFFFF" fill-opacity="0.72" stroke="#EEECF7"/>`;
    s += `<circle cx="${ln.x + 4}" cy="100" r="4" fill="${d.header}"/>
    <text x="${ln.x + 14}" y="104" font-size="12" font-weight="700" fill="${d.header}">${esc(ln.title)}</text>`;
  });
  s += `<g>${relations.map(erRelSvg).join("")}</g>`;
  tables.forEach((t) => { s += erTableSvg(t); });
  s += erLegendSvg(W, 748, "完整 17 表与地址 / 收藏 / 轮播见全库图");
  s += `<text x="40" y="${H - 10}" font-size="10" fill="#94A3B8">来源：docs/sql/schema_sqlite.sql（v3.0）· 订单 6 个主状态 + 4 个退款子状态，字段联动约束见设计文档 §2.4</text>
  </svg>`;
  return s;
}

fs.writeFileSync(path.join(OUT, "db-er-full.svg"), buildFullDbER(), "utf8");
fs.writeFileSync(path.join(OUT, "db-er-core.svg"), buildCoreDbER(), "utf8");
console.log("written db-er-full.svg / db-er-core.svg");
