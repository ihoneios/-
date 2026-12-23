import { useEffect, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Package, RefreshCw, Truck } from "lucide-react";
import { ApiError } from "@/api/http";
import { orderApi } from "@/api/orders";
import { CopyButton, EmptyState, ErrorBlock, ImageWithFallback, PriceText, Skeleton } from "@/components/ui";
import { OrderStatusBadge, ProductTypeTag, RefundStatusBadge, SaleModeBadge } from "@/components/storefront/Badges";
import { OrderActionButtons } from "@/components/storefront/OrderActionButtons";
import { formatMonth } from "@/components/storefront/format";
import { useCountdown } from "@/hooks/useCountdown";
import { formatDateTime, formatCountdown } from "@/lib/time";
import { formatYuan } from "@/lib/money";
import { REFUND_STATUS_LABEL } from "@/lib/constants";
import type { OrderDetail } from "@/types";

const PAY_METHOD_LABEL: Record<string, string> = {
  mock: "模拟支付（演示环境）",
  wechat: "微信支付",
  alipay: "支付宝",
};

function addressLine(r: OrderDetail["receiver"]): string {
  return `${r.province}${r.city}${r.district} ${r.detail}`;
}

export function OrderDetailPage() {
  const { orderNo = "" } = useParams<{ orderNo: string }>();
  const queryClient = useQueryClient();
  const { data: order, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["order", orderNo],
    queryFn: () => orderApi.get(orderNo),
    enabled: !!orderNo,
    retry: false,
    staleTime: 0,
  });

  const remaining = useCountdown(
    order && order.status === "pending_payment" ? order.expire_at : null,
    order?.server_time,
  );
  const expiredHandled = useRef(false);
  useEffect(() => {
    if (!order) return;
    if (order.status === "pending_payment" && remaining <= 0 && !expiredHandled.current) {
      expiredHandled.current = true;
      void refetch();
    }
  }, [order, remaining, refetch]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-3 px-4 py-5 sm:px-6">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }
  if (isError || !order) {
    const e = error instanceof ApiError ? error : null;
    if (e?.status === 404) {
      return (
        <EmptyState
          title="订单不存在"
          description="找不到该订单，或该订单不属于当前账号"
          action={
            <div className="flex gap-2">
              <Link to="/orders" className="btn-primary">
                我的订单
              </Link>
              <Link to="/products" className="btn-outline">
                去逛逛
              </Link>
            </div>
          }
        />
      );
    }
    return <ErrorBlock message="订单加载失败" onRetry={() => void refetch()} />;
  }

  const onUpdated = (updated?: OrderDetail) => {
    if (updated) queryClient.setQueryData(["order", orderNo], updated);
    void queryClient.invalidateQueries({ queryKey: ["orders"] });
    void queryClient.invalidateQueries({ queryKey: ["order", orderNo] });
  };

  const presaleDates = order.items
    .filter((i) => i.sale_mode === "presale" && i.estimated_ship_at)
    .map((i) => i.estimated_ship_at as string);
  const earliestShip = presaleDates.length > 0 ? presaleDates.sort()[0] : null;

  const statusTitle = (() => {
    switch (order.status) {
      case "pending_payment":
        return remaining > 0 ? "等待支付" : "订单已超时";
      case "paid":
        return order.refund?.status === "requested" ? "退款审核中" : "等待商家发货";
      case "shipped":
        return "商家已发货";
      case "completed":
        return "订单已完成";
      case "cancelled":
        return "订单已取消";
      case "refunded":
        return "订单已退款";
    }
  })();

  const statusDesc = (() => {
    switch (order.status) {
      case "pending_payment":
        return remaining > 0 ? (
          <>
            请在 <span className="font-mono font-semibold text-warning">{formatCountdown(remaining)}</span>{" "}
            内完成支付，超时订单将自动关闭
          </>
        ) : (
          "订单已超过支付时限，可能已被自动关闭，请刷新查看最新状态"
        );
      case "paid":
        if (order.refund && order.refund.status === "requested") {
          return "退款申请已提交，等待商家审核";
        }
        if (order.refund && order.refund.status === "rejected") {
          return `退款申请被拒绝${order.refund.reject_reason ? `：${order.refund.reject_reason}` : ""}，可重新申请或等待发货`;
        }
        return earliestShip
          ? `商家正在备货，预售商品预计 ${earliestShip}（${formatMonth(earliestShip)}）发货`
          : "商家正在备货，将尽快为你安排发货";
      case "shipped":
        return order.tracking?.shipped_at
          ? `已于 ${formatDateTime(order.tracking.shipped_at)} 发货，请注意查收`
          : "商品已发出，请注意查收";
      case "completed":
        return order.completed_at ? `已于 ${formatDateTime(order.completed_at)} 完成，感谢你的购买` : "感谢你的购买";
      case "cancelled":
        return `${order.cancelled_at ? `${formatDateTime(order.cancelled_at)} ` : ""}${order.cancel_reason || "订单已取消"}`;
      case "refunded":
        return order.refund?.refunded_at
          ? `退款已于 ${formatDateTime(order.refund.refunded_at)} 完成，退款金额 ${formatYuan(order.refund.amount)}`
          : "订单已退款，款项将原路退回";
    }
  })();

  return (
    <div className="mx-auto max-w-4xl px-4 pb-36 pt-4 sm:px-6 sm:py-6 md:pb-8">
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-xl font-bold">订单详情</h1>
        <Link to="/orders" className="text-sm text-ink-muted hover:text-brand">
          我的订单
        </Link>
      </div>

      {/* 状态头部 */}
      <section className="card mb-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-bold">{statusTitle}</span>
              <OrderStatusBadge status={order.status} />
              {order.refund && <RefundStatusBadge status={order.refund.status} />}
            </div>
            <div className="mt-1.5 text-sm leading-6 text-ink-muted">{statusDesc}</div>
            {order.status === "pending_payment" && remaining <= 0 && (
              <button
                type="button"
                className="btn-outline mt-3 min-h-[36px] px-4 text-xs"
                onClick={() => {
                  expiredHandled.current = false;
                  void refetch();
                }}
                disabled={isFetching}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                刷新状态
              </button>
            )}
          </div>
          <div className="hidden md:block">
            <OrderActionButtons
              orderNo={order.order_no}
              actions={order.allowed_actions}
              onUpdated={onUpdated}
            />
          </div>
        </div>
      </section>

      {/* 收货信息 */}
      <section className="card mb-3 p-4">
        <h2 className="mb-2 text-sm font-semibold">收货信息</h2>
        <div className="text-sm leading-6">
          <span className="font-medium">{order.receiver.name}</span>
          <span className="ml-2 text-ink-muted">{order.receiver.phone}</span>
          <div className="text-ink-muted">{addressLine(order.receiver)}</div>
        </div>
      </section>

      {/* 商品清单 */}
      <section className="card mb-3 p-4">
        <h2 className="mb-3 text-sm font-semibold">商品清单</h2>
        <div className="space-y-3">
          {order.items.map((item, idx) => (
            <div key={`${item.sku_id}-${idx}`} className="flex gap-3">
              <Link
                to={`/products/${item.product_id}`}
                className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-brand-soft"
              >
                <ImageWithFallback src={item.image_url} alt={item.title} className="h-full w-full" />
              </Link>
              <div className="min-w-0 flex-1">
                <Link to={`/products/${item.product_id}`} className="line-clamp-2 text-sm font-medium leading-5 hover:text-brand">
                  {item.title}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                  <span className="rounded bg-page px-1.5 py-0.5">{item.specs_text || "默认规格"}</span>
                  <ProductTypeTag type={item.product_type} className="px-1.5 py-0 text-[11px]" />
                  <SaleModeBadge mode={item.sale_mode} className="px-1.5 py-0 text-[11px]" />
                </div>
                {item.sale_mode === "presale" && item.estimated_ship_at && (
                  <div className="mt-1 text-xs text-accent">
                    预计 {item.estimated_ship_at}（{formatMonth(item.estimated_ship_at)}）发货
                  </div>
                )}
                <div className="mt-1 flex items-center justify-between text-sm">
                  <span className="text-ink-muted">
                    {formatYuan(item.unit_price)} × {item.quantity}
                  </span>
                  <span className="font-semibold">{formatYuan(item.subtotal)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 金额明细 */}
      <section className="card mb-3 p-4">
        <h2 className="mb-3 text-sm font-semibold">金额明细</h2>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-ink-muted">商品小计</span>
            <span>{formatYuan(order.goods_amount)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-muted">运费</span>
            <span className={clsx(order.shipping_fee === 0 && "text-success")}>
              {order.shipping_fee === 0 ? "已免运费" : formatYuan(order.shipping_fee)}
            </span>
          </div>
          <div className="flex items-baseline justify-between border-t border-line pt-2">
            <span className="font-medium">应付金额</span>
            <PriceText value={order.payable_amount} />
          </div>
          {order.paid_amount > 0 && (
            <div className="flex items-baseline justify-between">
              <span className="text-ink-muted">实付金额</span>
              <PriceText value={order.paid_amount} size="lg" />
            </div>
          )}
          {order.refund && order.refund.status === "completed" && (
            <div className="flex justify-between text-rose-700">
              <span>退款金额</span>
              <span className="font-semibold">{formatYuan(order.refund.amount)}</span>
            </div>
          )}
        </div>
      </section>

      {/* 物流信息 */}
      {order.tracking && (order.status === "shipped" || order.status === "completed") && (
        <section className="card mb-3 p-4">
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
            <Truck className="h-4 w-4 text-brand" />
            物流信息
          </h2>
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-ink-muted">快递公司</span>
              <span>{order.tracking.company || "-"}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink-muted">运单号</span>
              <span className="flex items-center gap-2">
                <span className="break-all">{order.tracking.tracking_no || "-"}</span>
                {order.tracking.tracking_no && <CopyButton text={order.tracking.tracking_no} />}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-ink-muted">发货时间</span>
              <span>{formatDateTime(order.tracking.shipped_at || order.shipped_at)}</span>
            </div>
          </div>
        </section>
      )}

      {/* 退款信息 */}
      {order.refund && order.refund.status !== "none" && (
        <section className="card mb-3 p-4">
          <h2 className="mb-3 text-sm font-semibold">退款信息</h2>
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-ink-muted">退款状态</span>
              <span>{REFUND_STATUS_LABEL[order.refund.status] || order.refund.status}</span>
            </div>
            {order.refund.reason && (
              <div className="flex justify-between gap-3">
                <span className="shrink-0 text-ink-muted">申请原因</span>
                <span className="text-right">{order.refund.reason}</span>
              </div>
            )}
            {order.refund.reject_reason && (
              <div className="flex justify-between gap-3 text-danger">
                <span className="shrink-0">拒绝原因</span>
                <span className="text-right">{order.refund.reject_reason}</span>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <span className="text-ink-muted">申请时间</span>
              <span>{formatDateTime(order.refund.requested_at)}</span>
            </div>
            {order.refund.reviewed_at && (
              <div className="flex justify-between gap-3">
                <span className="text-ink-muted">审核时间</span>
                <span>{formatDateTime(order.refund.reviewed_at)}</span>
              </div>
            )}
            {order.refund.status === "completed" && (
              <>
                <div className="flex justify-between gap-3">
                  <span className="text-ink-muted">退回金额</span>
                  <span className="font-semibold text-rose-700">{formatYuan(order.refund.amount)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-ink-muted">退款完成时间</span>
                  <span>{formatDateTime(order.refund.refunded_at)}</span>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* 订单信息 */}
      <section className="card p-4">
        <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
          <Package className="h-4 w-4 text-brand" />
          订单信息
        </h2>
        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between gap-3">
            <span className="shrink-0 text-ink-muted">订单号</span>
            <span className="flex items-center gap-2">
              <span className="break-all">{order.order_no}</span>
              <CopyButton text={order.order_no} />
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="shrink-0 text-ink-muted">下单时间</span>
            <span>{formatDateTime(order.created_at)}</span>
          </div>
          {order.paid_at && (
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-ink-muted">支付时间</span>
              <span>{formatDateTime(order.paid_at)}</span>
            </div>
          )}
          {(order.payment?.method || order.payment_method) && (
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-ink-muted">支付方式</span>
              <span>{PAY_METHOD_LABEL[order.payment?.method || order.payment_method || ""] || order.payment?.method || order.payment_method}</span>
            </div>
          )}
          {order.payment?.transaction_id && (
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-ink-muted">交易号</span>
              <span className="break-all text-right">{order.payment.transaction_id}</span>
            </div>
          )}
          {order.buyer_note && (
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-ink-muted">买家备注</span>
              <span className="whitespace-pre-line text-right">{order.buyer_note}</span>
            </div>
          )}
        </div>
      </section>

      {/* 移动端吸底操作栏 */}
      {order.allowed_actions.length > 0 && (
        <div className="safe-bottom fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] z-20 border-t border-line bg-white/95 px-4 py-2.5 backdrop-blur md:hidden">
          <OrderActionButtons
            orderNo={order.order_no}
            actions={order.allowed_actions}
            onUpdated={onUpdated}
            className="justify-end"
          />
        </div>
      )}
    </div>
  );
}
