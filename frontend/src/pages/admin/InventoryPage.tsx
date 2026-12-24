import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { adminOrderApi } from "@/api/adminOrders";
import { ErrorBlock, Pagination, Skeleton } from "@/components/ui";
import { PageHeader, TableEmpty, TableWrap, Td, Th } from "@/components/admin/AdminUI";
import { ADMIN_PAGE_SIZE, INVENTORY_TYPE_LABEL, INVENTORY_TYPE_STYLE } from "@/lib/constants";
import { formatDateTime, localDateEndIso, localDateStartIso } from "@/lib/time";
import type { InventoryLogType } from "@/types/admin";

interface Filters {
  skuId: string;
  productId: string;
  orderNo: string;
  type: string;
  dateFrom: string;
  dateTo: string;
}

const EMPTY_FILTERS: Filters = { skuId: "", productId: "", orderNo: "", type: "", dateFrom: "", dateTo: "" };

export function InventoryPage() {
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);

  const skuId = Number(applied.skuId);
  const productId = Number(applied.productId);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["inventory-logs", applied, page],
    queryFn: () =>
      adminOrderApi.inventoryLogs({
        sku_id: Number.isInteger(skuId) && skuId > 0 ? skuId : undefined,
        product_id: Number.isInteger(productId) && productId > 0 ? productId : undefined,
        order_no: applied.orderNo.trim() || undefined,
        type: applied.type || undefined,
        date_from: localDateStartIso(applied.dateFrom) ?? undefined,
        date_to: localDateEndIso(applied.dateTo) ?? undefined,
        page,
        page_size: ADMIN_PAGE_SIZE,
      }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setApplied({ ...draft });
    setPage(1);
  };

  const reset = () => {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setPage(1);
  };

  const hasFilter = Object.values(applied).some((v) => v.trim() !== "");
  const set = (key: keyof Filters, value: string) => setDraft((f) => ({ ...f, [key]: value }));

  return (
    <div>
      <PageHeader title="库存流水" subtitle="记录下单占库、关闭回补、退款回补与后台调整；可按 SKU / 商品 / 订单 / 类型 / 时间追溯" />

      <form onSubmit={submit} className="mb-4 flex flex-wrap items-end gap-3 rounded-card bg-white p-4 shadow-soft">
        <div>
          <label className="label mb-1 text-xs">SKU ID</label>
          <input
            className="input h-10 w-28"
            inputMode="numeric"
            placeholder="如 12"
            value={draft.skuId}
            onChange={(e) => set("skuId", e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <div>
          <label className="label mb-1 text-xs">商品 ID</label>
          <input
            className="input h-10 w-28"
            inputMode="numeric"
            placeholder="如 3"
            value={draft.productId}
            onChange={(e) => set("productId", e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <div>
          <label className="label mb-1 text-xs">类型</label>
          <select className="input h-10 w-36" value={draft.type} onChange={(e) => set("type", e.target.value)}>
            <option value="">全部类型</option>
            {(Object.keys(INVENTORY_TYPE_LABEL) as InventoryLogType[]).map((t) => (
              <option key={t} value={t}>
                {INVENTORY_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label mb-1 text-xs">订单号</label>
          <input
            className="input h-10 w-52"
            placeholder="AC..."
            maxLength={32}
            value={draft.orderNo}
            onChange={(e) => set("orderNo", e.target.value)}
          />
        </div>
        <div>
          <label className="label mb-1 text-xs">开始日期</label>
          <input className="input h-10 w-40" type="date" value={draft.dateFrom} onChange={(e) => set("dateFrom", e.target.value)} />
        </div>
        <div>
          <label className="label mb-1 text-xs">结束日期</label>
          <input className="input h-10 w-40" type="date" value={draft.dateTo} onChange={(e) => set("dateTo", e.target.value)} />
        </div>
        <button type="submit" className="btn-primary min-h-[40px]">
          查询
        </button>
        {(hasFilter || Object.values(draft).some((v) => v.trim() !== "")) && (
          <button type="button" className="btn-ghost min-h-[40px] px-3 text-xs text-ink-muted" onClick={reset}>
            重置
          </button>
        )}
      </form>

      {isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : isError ? (
        <ErrorBlock message="库存流水加载失败" onRetry={() => void refetch()} />
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th className="w-40">时间</Th>
                <Th>商品</Th>
                <Th className="w-28">类型</Th>
                <Th className="w-24">变动量</Th>
                <Th className="w-28">变动后库存</Th>
                <Th className="w-44">关联订单</Th>
                <Th className="w-28">操作人</Th>
                <Th>备注</Th>
              </tr>
            </thead>
            <tbody>
              {!data || data.items.length === 0 ? (
                <TableEmpty colSpan={8}>{hasFilter ? "没有符合条件的库存流水" : "暂无库存流水"}</TableEmpty>
              ) : (
                data.items.map((log) => (
                  <tr key={log.id} className="hover:bg-page/60">
                    <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(log.created_at)}</Td>
                    <Td>
                      <div className="max-w-[240px] truncate font-medium">{log.sku.product.title}</div>
                      <div className="mt-0.5 text-xs text-ink-muted">
                        {log.sku.specs_text || "默认规格"} · SKU #{log.sku.id}
                      </div>
                    </Td>
                    <Td>
                      <span className={clsx("chip", INVENTORY_TYPE_STYLE[log.type] ?? "bg-gray-100 text-gray-600")}>
                        {INVENTORY_TYPE_LABEL[log.type] ?? log.type}
                      </span>
                    </Td>
                    <Td className={clsx("font-semibold tabular-nums", log.delta > 0 ? "text-success" : log.delta < 0 ? "text-danger" : "text-ink-muted")}>
                      {log.delta > 0 ? `+${log.delta}` : log.delta}
                    </Td>
                    <Td className="tabular-nums text-ink-muted">{log.stock_after}</Td>
                    <Td>
                      {log.order_no ? (
                        <Link to={`/admin/orders/${log.order_no}`} className="text-xs text-accent hover:underline">
                          {log.order_no}
                        </Link>
                      ) : (
                        <span className="text-xs text-ink-muted">-</span>
                      )}
                    </Td>
                    <Td className="text-xs">{log.operator ? log.operator.username : <span className="text-ink-muted">系统</span>}</Td>
                    <Td className="max-w-[220px] truncate text-xs text-ink-muted" >
                      {log.note || "-"}
                    </Td>
                  </tr>
                ))
              )}
            </tbody>
          </TableWrap>
          {data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={data.total} onChange={setPage} />}
        </>
      )}
    </div>
  );
}
