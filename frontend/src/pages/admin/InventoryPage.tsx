import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  Input,
  Select,
  Table,
  Tag,
  type TableProps,
} from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { adminOrderApi } from "@/api/adminOrders";
import { adminMsg } from "@/app/admin";
import { AdminPageHead, emptyText, errorText } from "@/components/admin/AdminShared";
import { INVENTORY_TYPE_LABEL } from "@/lib/constants";
import { formatDateTime, localDateEndIso, localDateStartIso } from "@/lib/time";
import type { InventoryLogItem, InventoryLogType } from "@/types";

const PAGE_SIZE = 15;

const TYPE_COLOR: Record<InventoryLogType, string> = {
  order_deduct: "blue",
  order_release: "default",
  refund_restock: "orange",
  admin_adjust: "gold",
};

interface Filters {
  skuId: string;
  productId: string;
  orderNo: string;
  type: string;
  dateFrom: string;
  dateTo: string;
}

const EMPTY: Filters = {
  skuId: "",
  productId: "",
  orderNo: "",
  type: "",
  dateFrom: "",
  dateTo: "",
};

export function InventoryPage() {
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);

  const skuNum = Number(applied.skuId);
  const productNum = Number(applied.productId);

  const logsQuery = useQuery({
    queryKey: ["admin", "inventory-logs", applied, page],
    queryFn: () =>
      adminOrderApi.inventoryLogs({
        sku_id: Number.isInteger(skuNum) && skuNum > 0 ? skuNum : undefined,
        product_id: Number.isInteger(productNum) && productNum > 0 ? productNum : undefined,
        order_no: applied.orderNo.trim() || undefined,
        type: (applied.type || undefined) as InventoryLogType | undefined,
        date_from: localDateStartIso(applied.dateFrom) ?? undefined,
        date_to: localDateEndIso(applied.dateTo) ?? undefined,
        page,
        page_size: PAGE_SIZE,
      }),
  });
  const data = logsQuery.data;

  const submit = () => {
    if (draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo) {
      adminMsg.error("开始日期不能晚于结束日期");
      return;
    }
    setApplied({ ...draft });
    setPage(1);
  };

  const reset = () => {
    setDraft(EMPTY);
    setApplied(EMPTY);
    setPage(1);
  };

  const hasFilter = Object.values(applied).some((v) => v.trim() !== "");
  const set = (key: keyof Filters, value: string) =>
    setDraft((f) => ({ ...f, [key]: value }));

  const columns: TableProps<InventoryLogItem>["columns"] = [
    {
      title: "时间",
      dataIndex: "created_at",
      width: 150,
      render: (v: string) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "商品 / SKU",
      key: "sku",
      render: (_: unknown, log) => (
        <div style={{ minWidth: 180, maxWidth: 300 }}>
          <div className="adm-cell-title">{log.sku.product.title}</div>
          <div className="adm-cell-sub">
            {log.sku.specs_text || "默认规格"} · SKU #{log.sku.id}
          </div>
        </div>
      ),
    },
    {
      title: "类型",
      dataIndex: "type",
      width: 104,
      render: (v: InventoryLogType) => (
        <Tag color={TYPE_COLOR[v] ?? "default"}>{INVENTORY_TYPE_LABEL[v] ?? v}</Tag>
      ),
    },
    {
      title: "变动量",
      dataIndex: "delta",
      width: 88,
      render: (v: number) => (
        <span
          className="adm-mono"
          style={{
            fontWeight: 600,
            color: v > 0 ? "#389e0d" : v < 0 ? "#cf1322" : "rgba(0,0,0,.45)",
          }}
        >
          {v > 0 ? `+${v}` : v}
        </span>
      ),
    },
    {
      title: "变动后库存",
      dataIndex: "stock_after",
      width: 104,
      render: (v: number) => <span className="adm-mono">{v}</span>,
    },
    {
      title: "关联订单",
      dataIndex: "order_no",
      width: 170,
      render: (v: string | null) =>
        v ? (
          <Link
            to={`/admin/orders/${encodeURIComponent(v)}`}
            className="adm-mono"
            style={{ color: "#1677ff", fontSize: 12.5 }}
          >
            {v}
          </Link>
        ) : (
          <span style={{ color: "rgba(0,0,0,.45)" }}>—</span>
        ),
    },
    {
      title: "操作人",
      key: "operator",
      width: 108,
      render: (_: unknown, log) =>
        log.operator ? (
          <span>{log.operator.username || `#${log.operator.id}`}</span>
        ) : (
          <span style={{ color: "rgba(0,0,0,.45)" }}>系统</span>
        ),
    },
    {
      title: "备注",
      dataIndex: "note",
      render: (v: string | null) => (
        <span
          style={{ fontSize: 12.5, color: "rgba(0,0,0,.65)", overflowWrap: "anywhere" }}
        >
          {v || "—"}
        </span>
      ),
    },
  ];

  return (
    <div>
      <AdminPageHead
        title="库存流水"
        sub="记录下单占库、关闭回补、退款回补与后台调整；可按 SKU / 商品 / 订单 / 类型 / 时间追溯"
      />

      <Card className="adm-card" styles={{ body: { padding: 16 } }}>
        <div className="adm-toolbar" style={{ marginBottom: 14 }}>
          <div className="adm-field" style={{ width: 110 }}>
            <label>SKU ID</label>
            <Input
              inputMode="numeric"
              placeholder="如 12"
              value={draft.skuId}
              onChange={(e) => set("skuId", e.target.value.replace(/\D/g, ""))}
            />
          </div>
          <div className="adm-field" style={{ width: 110 }}>
            <label>商品 ID</label>
            <Input
              inputMode="numeric"
              placeholder="如 3"
              value={draft.productId}
              onChange={(e) => set("productId", e.target.value.replace(/\D/g, ""))}
            />
          </div>
          <div className="adm-field" style={{ width: 140 }}>
            <label>类型</label>
            <Select
              style={{ width: "100%" }}
              value={draft.type}
              onChange={(v) => set("type", v)}
              options={[
                { value: "", label: "全部类型" },
                ...(Object.keys(INVENTORY_TYPE_LABEL) as InventoryLogType[]).map((t) => ({
                  value: t,
                  label: INVENTORY_TYPE_LABEL[t],
                })),
              ]}
            />
          </div>
          <div className="adm-field" style={{ width: 190 }}>
            <label>订单号</label>
            <Input
              maxLength={32}
              placeholder="如 AC202612230001"
              value={draft.orderNo}
              onChange={(e) => set("orderNo", e.target.value)}
              onPressEnter={submit}
            />
          </div>
          <div className="adm-field" style={{ width: 150 }}>
            <label>开始日期</label>
            <Input
              type="date"
              value={draft.dateFrom}
              onChange={(e) => set("dateFrom", e.target.value)}
            />
          </div>
          <div className="adm-field" style={{ width: 150 }}>
            <label>结束日期</label>
            <Input
              type="date"
              value={draft.dateTo}
              onChange={(e) => set("dateTo", e.target.value)}
            />
          </div>
          <Button type="primary" icon={<SearchOutlined />} onClick={submit}>
            查询
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={reset}
            disabled={!hasFilter && !Object.values(draft).some((v) => v.trim() !== "")}
          >
            重置
          </Button>
        </div>

        {logsQuery.isError ? (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            message="库存流水加载失败"
            description={errorText(logsQuery.error, "请稍后重试")}
            action={
              <Button size="small" onClick={() => void logsQuery.refetch()}>
                重试
              </Button>
            }
          />
        ) : null}

        <Table<InventoryLogItem>
          rowKey="id"
          size="middle"
          loading={logsQuery.isLoading || logsQuery.isFetching}
          columns={columns}
          dataSource={data?.items ?? []}
          scroll={{ x: 1010 }}
          locale={{
            emptyText: emptyText(
              hasFilter ? "没有符合条件的库存流水" : "暂无库存流水",
              hasFilter ? "试试调整筛选条件或重置后再试" : undefined,
            ),
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: data?.total ?? 0,
            showSizeChanger: false,
            showTotal: (t) => `共 ${t} 条流水`,
            onChange: setPage,
          }}
        />
      </Card>
    </div>
  );
}
