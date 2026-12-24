import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Alert, Button, Card, Segmented, Skeleton, Table, Tag, type TableProps } from "antd";
import {
  AppstoreOutlined,
  BellOutlined,
  FileTextOutlined,
  ReloadOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { adminOpsApi } from "@/api/adminOps";
import { adminOrderApi } from "@/api/adminOrders";
import { adminProductApi } from "@/api/adminProducts";
import { AdminPageHead, ORDER_STATUS_HEX, OrderStatusTag } from "@/components/admin/AdminShared";
import { formatShortDateTime } from "@/lib/time";
import { formatYuan as money } from "@/lib/money";
import { ORDER_STATUS_LABEL } from "@/lib/constants";
import { assetUrl } from "@/lib/asset";
import type { AdminOrderListItem, OrderStatus } from "@/types";

type RangeKey = "today" | "7d" | "30d";

const RANGE_OPTIONS: { label: string; value: RangeKey }[] = [
  { label: "今日", value: "today" },
  { label: "近 7 天", value: "7d" },
  { label: "近 30 天", value: "30d" },
];

const RANGE_LABEL: Record<RangeKey, string> = {
  today: "今日",
  "7d": "近 7 天",
  "30d": "近 30 天",
};

const STATUS_ORDER: OrderStatus[] = [
  "pending_payment",
  "paid",
  "shipped",
  "completed",
  "cancelled",
  "refunded",
];

export function DashboardPage() {
  const navigate = useNavigate();
  const [range, setRange] = useState<RangeKey>("7d");
  const rangeLabel = RANGE_LABEL[range];

  const overviewQuery = useQuery({
    queryKey: ["admin", "dashboard", range],
    queryFn: () => adminOpsApi.dashboard(range),
  });
  const recentQuery = useQuery({
    queryKey: ["admin", "orders", "recent"],
    queryFn: () => adminOrderApi.list({ page: 1, page_size: 5 }),
  });
  const lowStockQuery = useQuery({
    queryKey: ["admin", "products", "low-stock"],
    queryFn: () => adminProductApi.list({ stock_warning: true, page: 1, page_size: 6 }),
  });

  const data = overviewQuery.data;
  const trend = (data?.sales_trend ?? []).map((p) => ({
    label: range === "today" ? "今日" : p.date.slice(5),
    sales: p.gmv / 100,
    orders: p.order_count,
  }));
  const dist = STATUS_ORDER.map((status) => {
    const found = data?.status_distribution.find((x) => x.status === status);
    return {
      status,
      label: ORDER_STATUS_LABEL[status],
      color: ORDER_STATUS_HEX[status],
      count: found?.count ?? 0,
    };
  });
  const distTotal = dist.reduce((s, x) => s + x.count, 0);
  const pieData = dist.filter((x) => x.count > 0);

  const recentColumns: TableProps<AdminOrderListItem>["columns"] = [
    {
      title: "订单号",
      dataIndex: "order_no",
      render: (v: string) => (
        <span className="adm-mono" style={{ fontSize: 12.5 }}>
          {v}
        </span>
      ),
    },
    { title: "买家", key: "buyer", width: 72, render: (_, r) => r.user.nickname },
    {
      title: "实付",
      key: "paid",
      width: 82,
      render: (_, r) => (
        <span className="adm-mono">
          {money(r.status === "pending_payment" ? r.payable_amount : r.paid_amount || r.payable_amount)}
        </span>
      ),
    },
    {
      title: "状态",
      key: "status",
      width: 96,
      render: (_, r) => <OrderStatusTag status={r.status} refundStatus={r.refund_status} />,
    },
    {
      title: "下单时间",
      dataIndex: "created_at",
      width: 94,
      render: (v: string) => (
        <span className="adm-mono" style={{ fontSize: 12, color: "rgba(0,0,0,.65)" }}>
          {formatShortDateTime(v)}
        </span>
      ),
    },
  ];

  const lowItems = lowStockQuery.data?.items ?? [];

  return (
    <>
      <AdminPageHead
        title="数据看板"
        sub={`${rangeLabel}经营概览 · 自然日统计（Asia/Shanghai）· 数据为虚构示例`}
        extra={
          <Segmented<RangeKey> options={RANGE_OPTIONS} value={range} onChange={(v) => setRange(v)} />
        }
      />

      {overviewQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="看板数据加载失败"
          description="请检查后端服务是否可用后重试。"
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={() => void overviewQuery.refetch()}>
              重试
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      ) : null}

      {overviewQuery.isLoading || !data ? (
        <Card className="adm-card">
          <Skeleton active paragraph={{ rows: 6 }} />
        </Card>
      ) : (
        <>
          <div className="adm-stat-grid">
            <div className="adm-stat-card">
              <div className="adm-stat-top">
                <span className="adm-stat-ico">
                  <AppstoreOutlined />
                </span>
                <span className="adm-stat-title">商品数</span>
              </div>
              <div className="adm-stat-value">{data.product_count}</div>
              <div className="adm-stat-foot">
                在售 {data.on_sale_product_count} 件 · 低库存 SKU {data.low_stock_sku_count} 个
              </div>
            </div>
            <div className="adm-stat-card">
              <div className="adm-stat-top">
                <span className="adm-stat-ico purple">
                  <FileTextOutlined />
                </span>
                <span className="adm-stat-title">
                  订单数<small>· {rangeLabel}</small>
                </span>
              </div>
              <div className="adm-stat-value">{data.order_count}</div>
              <div className="adm-stat-foot">支付成功且当前非退款/取消的订单</div>
            </div>
            <div className="adm-stat-card">
              <div className="adm-stat-top">
                <span className="adm-stat-ico green">
                  <WalletOutlined />
                </span>
                <span className="adm-stat-title">
                  销售额<small>· {rangeLabel}</small>
                </span>
              </div>
              <div className="adm-stat-value">{money(data.gmv)}</div>
              <div className="adm-stat-foot">
                支付成功订单实付合计 · 不含已退款 · 客单价 {money(data.avg_order_value)}
              </div>
            </div>
            <div className="adm-stat-card">
              <div className="adm-stat-top">
                <span className="adm-stat-ico orange">
                  <BellOutlined />
                </span>
                <span className="adm-stat-title">待处理</span>
              </div>
              <div className="adm-stat-value">{data.pending_ship_count}</div>
              <div className="adm-stat-foot">
                待发货订单（含退款申请中）· 其中退款待审核{" "}
                <button
                  type="button"
                  className="adm-link"
                  style={{ border: "none", background: "none", padding: 0, font: "inherit", cursor: "pointer" }}
                  onClick={() => navigate("/admin/orders?tab=refund")}
                >
                  {data.refund_requested_count}
                </button>
              </div>
            </div>
          </div>

          <div className="adm-dash-row">
            <Card
              className="adm-card"
              title="销售趋势"
              extra={
                <span className="adm-legend-inline">
                  <span>
                    <i className="line" style={{ background: "#1677ff" }} />
                    销售额（元）
                  </span>
                  <span>
                    <i style={{ background: "rgba(22,119,255,.28)" }} />
                    支付订单数（单）
                  </span>
                </span>
              }
            >
              <div className="adm-chart-box">
                {trend.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={trend} margin={{ top: 8, right: 6, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke="#f0f0f0" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: "rgba(0,0,0,.45)" }}
                        tickLine={false}
                        axisLine={{ stroke: "#f0f0f0" }}
                        interval="preserveStartEnd"
                        minTickGap={18}
                      />
                      <YAxis
                        yAxisId="sales"
                        tick={{ fontSize: 11, fill: "rgba(0,0,0,.45)" }}
                        tickLine={false}
                        axisLine={false}
                        width={58}
                        tickFormatter={(v: number) => `¥${Math.round(v).toLocaleString("zh-CN")}`}
                      />
                      <YAxis
                        yAxisId="orders"
                        orientation="right"
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: "rgba(0,0,0,.45)" }}
                        tickLine={false}
                        axisLine={false}
                        width={44}
                        tickFormatter={(v: number) => `${v} 单`}
                      />
                      <Tooltip
                        formatter={(value, name) => {
                          if (name === "sales") return [`¥${Number(value).toLocaleString("zh-CN")}`, "销售额"];
                          return [`${value} 单`, "支付订单数"];
                        }}
                        contentStyle={{ fontSize: 12, borderRadius: 6 }}
                      />
                      <Bar
                        yAxisId="orders"
                        dataKey="orders"
                        fill="rgba(22,119,255,.22)"
                        radius={[3, 3, 0, 0]}
                        maxBarSize={26}
                        name="orders"
                      />
                      <Line
                        yAxisId="sales"
                        type="monotone"
                        dataKey="sales"
                        stroke="#1677ff"
                        strokeWidth={2.5}
                        dot={{ r: trend.length === 1 ? 5 : 3.5, fill: "#fff", stroke: "#1677ff", strokeWidth: 2 }}
                        activeDot={{ r: 5 }}
                        name="sales"
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="adm-bp-empty">暂无数据</div>
                )}
              </div>
            </Card>

            <Card
              className="adm-card"
              title="订单状态分布"
              extra={<span className="adm-card-extra-muted">当前全部订单</span>}
            >
              <div className="adm-donut-wrap">
                <div className="adm-donut-chart">
                  {distTotal > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={pieData}
                          dataKey="count"
                          nameKey="label"
                          innerRadius={62}
                          outerRadius={82}
                          startAngle={90}
                          endAngle={-270}
                          stroke="none"
                        >
                          {pieData.map((entry) => (
                            <Cell key={entry.status} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value, name) => [`${value} 单`, String(name)]} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <svg width="176" height="176" viewBox="0 0 176 176" role="img" aria-label="订单状态分布环形图（暂无订单）">
                      <circle cx="88" cy="88" r="72" fill="none" stroke="#f0f0f0" strokeWidth="20" />
                    </svg>
                  )}
                  <div className="adm-donut-center">
                    <span>{distTotal > 0 ? "全部订单" : "暂无订单"}</span>
                    {distTotal > 0 ? <b>{distTotal}</b> : null}
                  </div>
                </div>
                <div className="adm-donut-legend">
                  {dist.map((x) => (
                    <div className="dl" key={x.status}>
                      <span className="nm">
                        <i style={{ background: x.color }} />
                        {x.label}
                        <b>{x.count}</b>
                      </span>
                      <span className="pct">
                        {distTotal > 0 ? Math.round((x.count / distTotal) * 100) : 0}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          </div>

          <div className="adm-dash-row equal">
            <Card
              className="adm-card"
              title="最近订单"
              extra={
                <button
                  type="button"
                  className="adm-link"
                  style={{ border: "none", background: "none", padding: 0, font: "inherit", fontSize: 13, cursor: "pointer" }}
                  onClick={() => navigate("/admin/orders")}
                >
                  查看全部
                </button>
              }
            >
              <div className="adm-mini-table">
                <Table<AdminOrderListItem>
                  rowKey="order_no"
                  size="small"
                  columns={recentColumns}
                  dataSource={recentQuery.data?.items ?? []}
                  loading={recentQuery.isLoading}
                  pagination={false}
                  locale={{
                    emptyText: (
                      <div style={{ padding: "18px 0", color: "rgba(0,0,0,.45)" }}>暂无订单</div>
                    ),
                  }}
                  onRow={(r) => ({
                    onClick: () => navigate(`/admin/orders/${encodeURIComponent(r.order_no)}`),
                    style: { cursor: "pointer" },
                  })}
                />
              </div>
            </Card>

            <Card
              className="adm-card"
              title={
                <span>
                  库存提醒{" "}
                  <span style={{ fontSize: 12, color: "rgba(0,0,0,.45)", fontWeight: 400 }}>
                    阈值 ≤ 5 件
                  </span>
                </span>
              }
              extra={
                <button
                  type="button"
                  className="adm-link"
                  style={{ border: "none", background: "none", padding: 0, font: "inherit", fontSize: 13, cursor: "pointer" }}
                  onClick={() => navigate("/admin/products")}
                >
                  商品管理
                </button>
              }
            >
              {lowStockQuery.isLoading ? (
                <Skeleton active paragraph={{ rows: 4 }} />
              ) : lowItems.length === 0 ? (
                <div className="adm-bp-empty" style={{ height: 160 }}>
                  暂无低库存或售罄商品
                </div>
              ) : (
                <div className="adm-low-list">
                  {lowItems.map((p) => (
                    <div className="adm-low-item" key={p.id}>
                      <img className="img" src={assetUrl(p.cover_url)} alt={`${p.title} 占位图`} />
                      <div className="main">
                        <b>{p.title}</b>
                        <span>
                          {p.category.name} · {p.sale_mode === "presale" ? "预售" : "现货"} · 库存 {p.total_stock}
                        </span>
                      </div>
                      {p.sold_out ? (
                        <Tag color="red" style={{ marginInlineEnd: 0 }}>
                          已售罄
                        </Tag>
                      ) : (
                        <Tag color="orange" style={{ marginInlineEnd: 0 }}>
                          低库存
                        </Tag>
                      )}
                      <button
                        type="button"
                        className="adm-link"
                        style={{ border: "none", background: "none", padding: 0, font: "inherit", fontSize: 13, cursor: "pointer" }}
                        onClick={() => navigate(`/admin/products/${p.id}/edit`)}
                      >
                        去调整
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
