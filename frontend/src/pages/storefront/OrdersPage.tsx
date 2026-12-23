import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { orderApi } from "@/api/orders";
import { EmptyState, ErrorBlock, ImageWithFallback, Pagination, Skeleton } from "@/components/ui";
import { OrderStatusBadge, RefundStatusBadge } from "@/components/storefront/Badges";
import { OrderActionButtons } from "@/components/storefront/OrderActionButtons";
import { formatDateTime } from "@/lib/time";
import { formatYuan } from "@/lib/money";
import type { OrderListItem, OrderStatus } from "@/types";

const TABS: { value: string; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "pending_payment", label: "待支付" },
  { value: "paid", label: "待发货" },
  { value: "shipped", label: "已发货" },
  { value: "completed", label: "已完成" },
  { value: "closed", label: "已关闭" },
];

const EMPTY_TEXT: Record<string, { title: string; desc: string }> = {
  all: { title: "还没有订单", desc: "去挑几件喜欢的周边吧" },
  pending_payment: { title: "还没有待支付的订单", desc: "下单后请在有效期内完成支付" },
  paid: { title: "没有待发货的订单", desc: "已支付的订单会在这里等待商家发货" },
  shipped: { title: "没有已发货的订单", desc: "商家发货后可以在这里查看物流并确认收货" },
  completed: { title: "还没有已完成的订单", desc: "确认收货后的订单会出现在这里" },
  closed: { title: "没有已关闭的订单", desc: "已取消或已退款的订单会归到这里" },
};

const PAGE_SIZE = 10;

export function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const rawStatus = searchParams.get("status") || "all";
  const status = TABS.some((t) => t.value === rawStatus) ? rawStatus : "all";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);

  const [mobileItems, setMobileItems] = useState<OrderListItem[]>([]);
  const lastStatus = useRef(status);

  useEffect(() => {
    if (lastStatus.current !== status) {
      lastStatus.current = status;
      setMobileItems([]);
    }
  }, [status]);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["orders", status, page],
    queryFn: () => orderApi.list({ status, page, page_size: PAGE_SIZE }),
  });

  useEffect(() => {
    if (!data) return;
    setMobileItems((prev) => {
      if (page === 1) return data.items;
      const seen = new Set(prev.map((o) => o.order_no));
      return [...prev, ...data.items.filter((o) => !seen.has(o.order_no))];
    });
  }, [data, page]);

  const setTab = (value: string) => {
    const next = new URLSearchParams();
    if (value !== "all") next.set("status", value);
    setSearchParams(next);
    window.scrollTo({ top: 0 });
  };

  const setPage = (p: number) => {
    const next = new URLSearchParams(searchParams);
    if (p <= 1) next.delete("page");
    else next.set("page", String(p));
    setSearchParams(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const onOrderUpdated = () => {
    void queryClient.invalidateQueries({ queryKey: ["orders"] });
  };

  const renderCard = (order: OrderListItem) => (
    <div key={order.order_no} className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs text-ink-muted">订单号</span>
          <span className="truncate text-sm font-medium">{order.order_no}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {order.refund_status === "requested" && order.status === "paid" && (
            <span className="chip bg-amber-50 text-amber-700">退款审核中</span>
          )}
          {order.refund_status === "rejected" && order.status === "paid" && (
            <span className="chip bg-red-50 text-red-600">退款被拒</span>
          )}
          {order.refund_status === "completed" && order.status === "refunded" && (
            <RefundStatusBadge status={order.refund_status} />
          )}
          <OrderStatusBadge status={order.status as OrderStatus} refundStatus={order.refund_status} />
        </div>
      </div>

      <Link to={`/orders/${order.order_no}`} className="block px-4 py-3">
        <div className="space-y-2.5">
          {order.items_preview.map((it, idx) => (
            <div key={idx} className="flex items-center gap-3">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-brand-soft">
                <ImageWithFallback src={it.image_url} alt={it.title} className="h-full w-full" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="line-clamp-1 text-sm font-medium">{it.title}</div>
                <div className="mt-0.5 text-xs text-ink-muted">{it.specs_text || "默认规格"}</div>
              </div>
              <div className="shrink-0 text-right text-xs text-ink-muted">× {it.quantity}</div>
            </div>
          ))}
          {order.item_count > order.items_preview.length && (
            <div className="text-xs text-ink-muted">共 {order.item_count} 件商品，点击查看全部</div>
          )}
        </div>
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5">
        <div className="text-xs text-ink-muted">
          下单于 {formatDateTime(order.created_at)}
          <div className="mt-0.5 text-sm text-ink">
            {order.paid_amount > 0 ? "实付 " : "应付 "}
            <span className="font-bold text-brand">{formatYuan(order.paid_amount > 0 ? order.paid_amount : order.payable_amount)}</span>
            <span className="ml-1 text-xs text-ink-muted">共 {order.item_count} 件</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <OrderActionButtons
            orderNo={order.order_no}
            actions={order.allowed_actions}
            onUpdated={onOrderUpdated}
            size="sm"
          />
          <Link
            to={`/orders/${order.order_no}`}
            className="btn min-h-[34px] border border-line bg-white px-4 text-xs text-ink hover:bg-page"
          >
            查看详情
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 sm:py-6">
      <h1 className="mb-3 text-xl font-bold">我的订单</h1>
      <div className="scrollbar-hide -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => setTab(t.value)}
            className={clsx(
              "shrink-0 rounded-full px-4 py-2 text-sm font-medium transition",
              status === t.value ? "bg-brand text-white" : "bg-white text-ink shadow-soft hover:text-brand",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      ) : isError ? (
        <ErrorBlock message="订单加载失败" onRetry={() => void refetch()} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title={EMPTY_TEXT[status]?.title ?? "还没有订单"}
          description={EMPTY_TEXT[status]?.desc}
          action={
            <Link to="/products" className="btn-primary">
              去逛逛
            </Link>
          }
        />
      ) : (
        <>
          {/* 桌面端：按当前页渲染 */}
          <div className="hidden space-y-3 md:block">{data.items.map(renderCard)}</div>
          {/* 移动端：累积加载 */}
          <div className="space-y-3 md:hidden">{mobileItems.map(renderCard)}</div>

          <div className="hidden md:block">
            <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />
          </div>
          <div className="mt-4 flex flex-col items-center gap-2 md:hidden">
            {mobileItems.length < data.total ? (
              <button
                type="button"
                className="btn-outline w-40"
                disabled={isFetching}
                onClick={() => setPage(page + 1)}
              >
                {isFetching ? "加载中…" : "加载更多"}
              </button>
            ) : (
              <span className="text-xs text-ink-muted">已经到底啦</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
