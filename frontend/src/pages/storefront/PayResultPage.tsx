import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { ApiError } from "@/api/http";
import { orderApi } from "@/api/orders";
import { EmptyState, ErrorBlock, PriceText, Skeleton, Spinner } from "@/components/ui";
import { formatDateTime } from "@/lib/time";
import { formatYuan } from "@/lib/money";

const METHOD_LABEL: Record<string, string> = {
  mock: "模拟支付（演示环境）",
  wechat: "微信支付",
  alipay: "支付宝",
};

export function PayResultPage() {
  const { orderNo = "" } = useParams<{ orderNo: string }>();
  const [exhausted, setExhausted] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const { data: order, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["order", orderNo],
    queryFn: () => orderApi.get(orderNo),
    enabled: !!orderNo,
    retry: false,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data || data.status !== "pending_payment") return false;
      // 初次加载算 1 次，再轮询 5 次后停止
      return query.state.dataUpdateCount >= 6 ? false : 2000;
    },
    refetchIntervalInBackground: false,
  });

  // 待支付时展示「确认中」，最多轮询 5 次（约 10 秒）后提示未收到支付结果
  useEffect(() => {
    if (order?.status !== "pending_payment") {
      setExhausted(false);
      return;
    }
    setExhausted(false);
    const timer = window.setTimeout(() => setExhausted(true), 10_500);
    return () => window.clearTimeout(timer);
  }, [order?.status, orderNo, refreshNonce]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }
  if (isError || !order) {
    const e = error instanceof ApiError ? error : null;
    if (e?.status === 404) {
      return (
        <EmptyState
          title="订单不存在"
          description="找不到该订单，可能订单号有误"
          action={
            <Link to="/orders" className="btn-primary">
              我的订单
            </Link>
          }
        />
      );
    }
    return <ErrorBlock message="订单加载失败，请稍后重试" onRetry={() => void refetch()} />;
  }

  const successStatuses = ["paid", "shipped", "completed"];
  const closedStatuses = ["cancelled", "refunded"];

  if (successStatuses.includes(order.status)) {
    const title = order.status === "paid" ? "支付成功" : "已支付";
    const paidTime = order.paid_at || order.payment?.paid_at || null;
    const method = order.payment?.method || order.payment_method || "mock";
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <div className="card flex flex-col items-center px-6 py-8 text-center">
          <CheckCircle2 className="h-16 w-16 text-success" />
          <h1 className="mt-3 text-xl font-bold">{title}</h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            {order.status === "paid" ? "商家将尽快为你备货发货" : "订单已支付，感谢你的购买"}
          </p>
          <div className="mt-4 flex flex-col items-center">
            <span className="text-xs text-ink-muted">实付金额</span>
            <PriceText value={order.paid_amount || order.payable_amount} size="xl" className="mt-1" />
          </div>
          <div className="mt-5 w-full space-y-2 rounded-xl bg-page px-4 py-3 text-left text-sm">
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-ink-muted">订单号</span>
              <span className="break-all text-right">{order.order_no}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-ink-muted">支付方式</span>
              <span>{METHOD_LABEL[method] || method}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-ink-muted">支付时间</span>
              <span>{formatDateTime(paidTime)}</span>
            </div>
          </div>
          <div className="mt-5 flex w-full gap-2">
            <Link to={`/orders/${order.order_no}`} className="btn-primary flex-1">
              查看订单详情
            </Link>
            <Link to="/products" className="btn-outline flex-1">
              继续逛逛
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (closedStatuses.includes(order.status)) {
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <div className="card flex flex-col items-center px-6 py-8 text-center">
          <XCircle className="h-16 w-16 text-ink-muted" />
          <h1 className="mt-3 text-xl font-bold">订单已关闭</h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            {order.status === "refunded" ? "订单已退款" : order.cancel_reason || "订单已取消"}
          </p>
          <div className="mt-5 w-full space-y-2 rounded-xl bg-page px-4 py-3 text-left text-sm">
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-ink-muted">订单号</span>
              <span className="break-all text-right">{order.order_no}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="shrink-0 text-ink-muted">订单金额</span>
              <span>{formatYuan(order.payable_amount)}</span>
            </div>
          </div>
          <div className="mt-5 flex w-full gap-2">
            <Link to={`/orders/${order.order_no}`} className="btn-outline flex-1">
              查看订单详情
            </Link>
            <Link to="/products" className="btn-primary flex-1">
              继续逛逛
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // pending_payment：确认中，最多轮询 5 次
  const stillConfirming = !exhausted || isFetching;
  return (
    <div className="mx-auto max-w-md px-4 py-8">
      <div className="card flex flex-col items-center px-6 py-8 text-center">
        {stillConfirming ? (
          <Spinner className="h-14 w-14 text-brand" />
        ) : (
          <Clock className="h-16 w-16 text-warning" />
        )}
        <h1 className="mt-3 text-xl font-bold">{stillConfirming ? "正在确认支付结果" : "暂未收到支付结果"}</h1>
        <p className="mt-1.5 text-sm leading-6 text-ink-muted">
          {stillConfirming
            ? "正在确认支付结果，请稍候…"
            : "未收到支付结果，可能支付尚未完成。可以前往收银台查看订单状态。"}
        </p>
        <div className="mt-5 w-full space-y-2 rounded-xl bg-page px-4 py-3 text-left text-sm">
          <div className="flex justify-between gap-3">
            <span className="shrink-0 text-ink-muted">订单号</span>
            <span className="break-all text-right">{order.order_no}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="shrink-0 text-ink-muted">应付金额</span>
            <span>{formatYuan(order.payable_amount)}</span>
          </div>
        </div>
        <div className="mt-5 flex w-full gap-2">
          {stillConfirming ? (
            <button type="button" className="btn-outline flex-1" disabled>
              <Spinner className="h-4 w-4" />
              确认中…
            </button>
          ) : (
            <Link to={`/pay/${order.order_no}`} className="btn-primary flex-1">
              去收银台看看
            </Link>
          )}
          <Link to={`/orders/${order.order_no}`} className="btn-outline flex-1">
            查看订单详情
          </Link>
        </div>
        {!stillConfirming && (
          <button
            type="button"
            className="mt-3 text-xs text-accent hover:underline"
            onClick={() => {
              setExhausted(false);
              setRefreshNonce((n) => n + 1);
              void refetch();
            }}
          >
            刷新支付结果
          </button>
        )}
      </div>
    </div>
  );
}
