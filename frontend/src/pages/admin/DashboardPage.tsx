import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import {
  ArrowRight,
  Boxes,
  PackageCheck,
  RotateCcw,
  ShoppingBag,
  Tag,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { adminOpsApi } from "@/api/adminOps";
import { AdminCard, PageHeader } from "@/components/admin/AdminUI";
import { ErrorBlock, Skeleton } from "@/components/ui";
import { ORDER_STATUS_LABEL, ORDER_STATUS_STYLE } from "@/lib/constants";
import { formatYuan } from "@/lib/money";
import type { DashboardOverview, OrderStatus } from "@/types/admin";

type RangeKey = "today" | "7d" | "30d";
const RANGES: { key: RangeKey; label: string }[] = [
  { key: "today", label: "今日" },
  { key: "7d", label: "近 7 天" },
  { key: "30d", label: "近 30 天" },
];

const STATUS_COLOR: Record<OrderStatus, string> = {
  pending_payment: "#F59E0B",
  paid: "#3B82F6",
  shipped: "#6366F1",
  completed: "#10B981",
  cancelled: "#9CA3AF",
  refunded: "#F43F5E",
};

function readRange(raw: string | null): RangeKey {
  return raw === "today" || raw === "7d" || raw === "30d" ? raw : "7d";
}

interface TooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
}

function TrendTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string | number;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-medium text-ink">{label}</div>
      {payload.map((item, idx) => (
        <div key={idx} className="flex items-center gap-1.5 text-ink-muted">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: item.color }} />
          <span>{item.name}：</span>
          <span className="font-medium text-ink">
            {item.name === "GMV（元）" ? `¥${Number(item.value ?? 0).toFixed(2)}` : Number(item.value ?? 0)}
          </span>
        </div>
      ))}
    </div>
  );
}

export function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const range = readRange(searchParams.get("range"));

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-dashboard", range],
    queryFn: () => adminOpsApi.dashboard(range),
  });

  const setRange = (next: RangeKey) => {
    setSearchParams({ range: next });
  };

  const trendData = useMemo(
    () =>
      (data?.sales_trend ?? []).map((p) => ({
        date: p.date,
        gmvYuan: Number((p.gmv / 100).toFixed(2)),
        order_count: p.order_count,
      })),
    [data],
  );

  const statusData = useMemo(
    () => (data?.status_distribution ?? []).filter((s) => s.count > 0),
    [data],
  );
  const statusTotal = useMemo(() => statusData.reduce((acc, s) => acc + s.count, 0), [statusData]);

  const hasTrendData = trendData.some((p) => p.gmvYuan > 0 || p.order_count > 0);

  return (
    <div>
      <PageHeader
        title="仪表盘"
        subtitle="经营数据概览（GMV 与支付订单按支付时间统计，不含已取消 / 待支付订单）"
        actions={
          <div className="inline-flex rounded-full border border-line bg-white p-1 shadow-soft">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRange(r.key)}
                className={clsx(
                  "rounded-full px-3.5 py-1.5 text-xs font-medium transition",
                  range === r.key ? "bg-brand text-white" : "text-ink-muted hover:text-ink",
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        }
      />

      {isLoading ? (
        <DashboardSkeleton />
      ) : isError ? (
        <ErrorBlock
          message={error instanceof Error ? error.message : "仪表盘数据加载失败"}
          onRetry={() => void refetch()}
        />
      ) : data ? (
        <DashboardContent data={data} trendData={trendData} statusData={statusData} statusTotal={statusTotal} hasTrendData={hasTrendData} />
      ) : null}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-4">
        {Array.from({ length: 7 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Skeleton className="col-span-2 h-80 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
      <Skeleton className="h-60 w-full" />
    </div>
  );
}

function MetricCard({
  label,
  value,
  icon,
  hint,
  to,
  tone = "brand",
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  hint?: string;
  to?: string;
  tone?: "brand" | "blue" | "amber" | "rose" | "emerald" | "violet" | "slate";
}) {
  const toneCls: Record<string, string> = {
    brand: "bg-brand-soft text-brand",
    blue: "bg-blue-50 text-blue-600",
    amber: "bg-amber-50 text-amber-600",
    rose: "bg-rose-50 text-rose-600",
    emerald: "bg-emerald-50 text-emerald-600",
    violet: "bg-violet-50 text-violet-600",
    slate: "bg-slate-100 text-slate-600",
  };
  const inner = (
    <div className="flex h-full flex-col justify-between gap-3 rounded-card bg-white p-4 shadow-soft transition hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-ink-muted">{label}</span>
        <span className={clsx("flex h-8 w-8 items-center justify-center rounded-xl", toneCls[tone])}>{icon}</span>
      </div>
      <div>
        <div className="text-2xl font-bold tabular-nums text-ink">{value}</div>
        {hint && <div className="mt-0.5 text-xs text-ink-muted">{hint}</div>}
      </div>
      {to && (
        <div className="flex items-center gap-1 text-xs text-ink-muted">
          查看明细
          <ArrowRight className="h-3 w-3" />
        </div>
      )}
    </div>
  );
  if (to) {
    return (
      <Link to={to} className="block h-full rounded-card focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
        {inner}
      </Link>
    );
  }
  return inner;
}

function DashboardContent({
  data,
  trendData,
  statusData,
  statusTotal,
  hasTrendData,
}: {
  data: DashboardOverview;
  trendData: { date: string; gmvYuan: number; order_count: number }[];
  statusData: { status: OrderStatus; count: number }[];
  statusTotal: number;
  hasTrendData: boolean;
}) {
  return (
    <div className="space-y-4">
      {/* 指标卡 */}
      <div className="grid grid-cols-4 gap-4">
        <MetricCard label="GMV（已支付）" value={formatYuan(data.gmv)} icon={<Wallet className="h-4 w-4" />} tone="brand" />
        <MetricCard label="支付订单数" value={String(data.paid_order_count)} icon={<ShoppingBag className="h-4 w-4" />} tone="blue" />
        <MetricCard label="客单价" value={formatYuan(data.avg_order_value)} icon={<TrendingUp className="h-4 w-4" />} tone="violet" />
        <MetricCard
          label="待发货订单"
          value={String(data.pending_ship_count)}
          icon={<PackageCheck className="h-4 w-4" />}
          tone="amber"
          to="/admin/orders?status=paid"
        />
        <MetricCard
          label="待处理退款"
          value={String(data.refund_requested_count)}
          icon={<RotateCcw className="h-4 w-4" />}
          tone="rose"
          to="/admin/orders?refund_status=requested"
        />
        <MetricCard
          label="低库存 SKU"
          value={String(data.low_stock_sku_count)}
          icon={<Boxes className="h-4 w-4" />}
          tone="amber"
          to="/admin/products?stock_warning=true"
        />
        <MetricCard
          label="在售商品"
          value={String(data.on_sale_product_count)}
          icon={<Tag className="h-4 w-4" />}
          tone="emerald"
          to="/admin/products?status=on_sale"
        />
        <div className="flex flex-col justify-center gap-1 rounded-card border border-dashed border-line bg-white/60 p-4 text-xs leading-5 text-ink-muted">
          <div className="font-semibold text-ink">口径说明</div>
          <div>
            {data.range === "today"
              ? "今日 00:00 至当前。"
              : data.range === "7d"
                ? "近 7 天（含今日）。"
                : "近 30 天（含今日）。"}
          </div>
          <div>GMV = 范围内已支付订单实付金额之和（扣除已退款）。</div>
        </div>
      </div>

      {/* 图表区 */}
      <div className="grid grid-cols-3 gap-4">
        <AdminCard title="销售趋势（按日）" className="col-span-2">
          {!hasTrendData ? (
            <div className="flex h-[280px] items-center justify-center text-sm text-ink-muted">所选时间范围内暂无支付订单</div>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart data={trendData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F0E4EA" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d: string) => (typeof d === "string" ? d.slice(5) : d)}
                  tick={{ fontSize: 11, fill: "#6B6775" }}
                  tickLine={false}
                  axisLine={{ stroke: "#F0E4EA" }}
                  minTickGap={12}
                />
                <YAxis
                  yAxisId="gmv"
                  tick={{ fontSize: 11, fill: "#6B6775" }}
                  tickLine={false}
                  axisLine={false}
                  width={64}
                  tickFormatter={(v: number) => `¥${v}`}
                />
                <YAxis
                  yAxisId="orders"
                  orientation="right"
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "#6B6775" }}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                />
                <Tooltip content={<TrendTooltip />} cursor={{ fill: "#FFF0F5" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="gmv" dataKey="gmvYuan" name="GMV（元）" fill="#E85D8A" radius={[6, 6, 0, 0]} maxBarSize={28} />
                <Line
                  yAxisId="orders"
                  type="monotone"
                  dataKey="order_count"
                  name="订单数"
                  stroke="#6C5CE7"
                  strokeWidth={2}
                  dot={{ r: 3, fill: "#6C5CE7" }}
                  activeDot={{ r: 5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </AdminCard>

        <AdminCard title="订单状态分布">
          {statusTotal === 0 ? (
            <div className="flex h-[280px] items-center justify-center text-sm text-ink-muted">暂无订单数据</div>
          ) : (
            <div>
              <div className="relative">
                <ResponsiveContainer width="100%" height={180}>
                  <PieChart>
                    <Pie
                      data={statusData}
                      dataKey="count"
                      nameKey="status"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={2}
                      stroke="#fff"
                    >
                      {statusData.map((s) => (
                        <Cell key={s.status} fill={STATUS_COLOR[s.status]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: number | string, name: string) => [
                        `${Number(value)} 单`,
                        ORDER_STATUS_LABEL[name as OrderStatus] ?? String(name),
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-bold tabular-nums text-ink">{statusTotal}</span>
                  <span className="text-[11px] text-ink-muted">全部订单</span>
                </div>
              </div>
              <div className="mt-2 space-y-2">
                {statusData.map((s) => {
                  const pct = statusTotal > 0 ? Math.round((s.count / statusTotal) * 100) : 0;
                  return (
                    <div key={s.status} className="flex items-center gap-2 text-xs">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLOR[s.status] }} />
                      <span className="w-16 shrink-0 text-ink">{ORDER_STATUS_LABEL[s.status]}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-page">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: STATUS_COLOR[s.status] }} />
                      </div>
                      <span className="w-14 shrink-0 text-right tabular-nums text-ink-muted">
                        {s.count} 单 · {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </AdminCard>
      </div>

      {/* Top 5 */}
      <AdminCard title="商品销量 Top 5（按已支付订单统计）">
        {data.top_products.length === 0 ? (
          <div className="py-10 text-center text-sm text-ink-muted">所选时间范围内暂无商品销售数据</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="w-16 pb-2 text-xs font-semibold text-ink-muted">排名</th>
                <th className="pb-2 text-xs font-semibold text-ink-muted">商品</th>
                <th className="w-28 pb-2 text-right text-xs font-semibold text-ink-muted">销量（件）</th>
                <th className="w-36 pb-2 text-right text-xs font-semibold text-ink-muted">GMV</th>
                <th className="w-24 pb-2 text-right text-xs font-semibold text-ink-muted">操作</th>
              </tr>
            </thead>
            <tbody>
              {data.top_products.map((p, idx) => (
                <tr key={p.product_id} className="border-t border-line/70">
                  <td className="py-3">
                    <span
                      className={clsx(
                        "inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold",
                        idx === 0
                          ? "bg-amber-100 text-amber-700"
                          : idx === 1
                            ? "bg-slate-200 text-slate-700"
                            : idx === 2
                              ? "bg-orange-100 text-orange-700"
                              : "bg-page text-ink-muted",
                      )}
                    >
                      {idx + 1}
                    </span>
                  </td>
                  <td className="py-3 pr-3 font-medium text-ink">{p.title}</td>
                  <td className="py-3 text-right tabular-nums">{p.sold_quantity}</td>
                  <td className="py-3 text-right font-semibold tabular-nums text-brand">{formatYuan(p.gmv)}</td>
                  <td className="py-3 text-right">
                    <Link
                      to={`/admin/products/${p.product_id}/edit`}
                      className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    >
                      查看商品
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </AdminCard>

      <div className="flex flex-wrap gap-2 text-xs text-ink-muted">
        {(["pending_payment", "paid", "shipped", "completed", "cancelled", "refunded"] as OrderStatus[]).map((s) => (
          <span key={s} className={clsx("chip", ORDER_STATUS_STYLE[s])}>
            {ORDER_STATUS_LABEL[s]}
          </span>
        ))}
      </div>
    </div>
  );
}
