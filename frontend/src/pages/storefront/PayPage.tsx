import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { ApiError } from "@/api/http";
import { orderApi } from "@/api/orders";
import { ConfirmDialog, EmptyState, ErrorBlock, PriceText, Skeleton, Spinner } from "@/components/ui";
import { useCountdown } from "@/hooks/useCountdown";
import { toast } from "@/stores/toast";
import { formatCountdown } from "@/lib/time";
import { formatYuan } from "@/lib/money";

export function PayPage() {
  const { orderNo = "" } = useParams<{ orderNo: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const expiredHandled = useRef(false);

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

  useEffect(() => {
    if (!order) return;
    if (order.status !== "pending_payment") {
      expiredHandled.current = false;
      return;
    }
    if (remaining <= 0 && !expiredHandled.current) {
      expiredHandled.current = true;
      void refetch();
    }
  }, [order, remaining, refetch]);

  useEffect(() => {
    expiredHandled.current = false;
  }, [orderNo]);

  const payMutation = useMutation({
    mutationFn: () => orderApi.pay(orderNo),
    onSuccess: (updated) => {
      queryClient.setQueryData(["order", orderNo], updated);
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast.success("支付成功");
      navigate(`/pay-result/${orderNo}`, { replace: true });
    },
    onError: (err) => {
      const e = err instanceof ApiError ? err : null;
      if (e?.code === "ORDER_ALREADY_PAID") {
        toast.info("订单已支付，请勿重复支付");
        void refetch().then(() => navigate(`/pay-result/${orderNo}`, { replace: true }));
      } else if (e?.code === "ORDER_EXPIRED") {
        toast.error("订单已超时关闭");
        expiredHandled.current = false;
        void refetch();
      } else if (e?.code === "ORDER_STATUS_NOT_ALLOWED") {
        toast.error(e.message || "当前订单状态不可支付");
        void refetch();
      } else {
        toast.error(e?.message || "支付失败，请稍后重试");
      }
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => orderApi.cancel(orderNo),
    onSuccess: (updated) => {
      queryClient.setQueryData(["order", orderNo], updated);
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      setConfirmCancel(false);
      toast.success("订单已取消");
    },
    onError: (err) => {
      const e = err instanceof ApiError ? err : null;
      toast.error(e?.message || "取消订单失败");
      setConfirmCancel(false);
      void refetch();
    },
  });

  const totalSeconds = useMemo(() => {
    if (!order) return 1;
    const exp = new Date(order.expire_at).getTime();
    const created = new Date(order.created_at).getTime();
    return Math.max(1, Math.round((exp - created) / 1000));
  }, [order]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <Skeleton className="h-80 w-full" />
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

  if (order.status === "paid" || order.status === "shipped" || order.status === "completed") {
    return <Navigate to={`/pay-result/${orderNo}`} replace />;
  }

  if (order.status === "cancelled" || order.status === "refunded") {
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <div className="card flex flex-col items-center px-6 py-8 text-center">
          <XCircle className="h-14 w-14 text-ink-muted" />
          <h1 className="mt-3 text-xl font-bold">订单已关闭</h1>
          <p className="mt-1.5 text-sm text-ink-muted">
            {order.status === "cancelled"
              ? order.cancel_reason || "订单已取消"
              : "订单已退款，款项将原路退回"}
          </p>
          <div className="mt-4 w-full rounded-xl bg-page px-4 py-3 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-muted">订单号</span>
              <span>{order.order_no}</span>
            </div>
            <div className="mt-1.5 flex justify-between">
              <span className="text-ink-muted">订单金额</span>
              <span>{formatYuan(order.payable_amount)}</span>
            </div>
          </div>
          <div className="mt-5 flex w-full gap-2">
            <Link to={`/orders/${order.order_no}`} className="btn-outline flex-1">
              订单详情
            </Link>
            <Link to="/products" className="btn-primary flex-1">
              去逛逛
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // pending_payment
  const expired = remaining <= 0;
  const progress = expired ? 0 : Math.min(100, Math.max(0, (remaining / totalSeconds) * 100));
  const urgent = remaining <= 60;

  return (
    <div className="mx-auto max-w-md px-4 py-6 sm:py-10">
      <div className="card overflow-hidden">
        <div className="bg-gradient-to-br from-brand to-[#f48fb1] px-5 py-4 text-white">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <Clock className="h-4 w-4" />
              {expired ? "订单已超时" : "请在倒计时内完成支付"}
            </span>
            <span className="rounded-full bg-white/20 px-2.5 py-1 text-xs">模拟支付</span>
          </div>
          {expired ? (
            <div className="mt-3 text-2xl font-bold">支付已超时</div>
          ) : (
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-4xl font-bold tabular-nums">{formatCountdown(remaining)}</span>
              <span className="text-xs text-white/80">剩余支付时间</span>
            </div>
          )}
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/25">
            <div
              className="h-full rounded-full bg-white transition-[width] duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        <div className="px-5 py-5">
          <div className="flex items-center justify-between text-sm">
            <span className="text-ink-muted">订单号</span>
            <span className="font-medium">{order.order_no}</span>
          </div>
          <div className="mt-4 flex flex-col items-center rounded-2xl bg-page px-4 py-4">
            <span className="text-xs text-ink-muted">应付金额</span>
            <PriceText value={order.payable_amount} size="xl" className="mt-1" />
            <span className="mt-1 text-xs text-ink-muted">
              {order.items.reduce((s, i) => s + i.quantity, 0)} 件商品 · 含运费 {formatYuan(order.shipping_fee)}
            </span>
          </div>

          <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-line px-3.5 py-3">
            <ShieldCheck className="h-5 w-5 text-success" />
            <div className="flex-1">
              <div className="text-sm font-medium">模拟支付（演示环境）</div>
              <div className="text-xs text-ink-muted">点击确认即视为支付成功，不会产生真实扣款</div>
            </div>
            <CheckCircle2 className="h-5 w-5 text-brand" />
          </div>

          {expired ? (
            <>
              <div className="mt-4 rounded-xl bg-amber-50 px-3.5 py-3 text-sm leading-6 text-amber-800">
                订单已超过支付时限，可能已被自动关闭。请刷新状态查看最新结果；若仍显示待支付，请稍后再试。
              </div>
              <button
                type="button"
                className="btn-primary mt-4 w-full"
                onClick={() => {
                  expiredHandled.current = false;
                  void refetch();
                }}
                disabled={isFetching}
              >
                {isFetching ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
                刷新状态
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn-primary mt-4 min-h-[48px] w-full text-base"
                onClick={() => payMutation.mutate()}
                disabled={payMutation.isPending || isFetching}
              >
                {payMutation.isPending && <Spinner className="h-4 w-4" />}
                确认支付 {formatYuan(order.payable_amount)}
              </button>
              <button
                type="button"
                className="btn-ghost mt-2 w-full border border-line"
                onClick={() => setConfirmCancel(true)}
                disabled={payMutation.isPending || cancelMutation.isPending}
              >
                取消订单
              </button>
            </>
          )}

          <div className="mt-4 text-center">
            <Link to={`/orders/${order.order_no}`} className="text-sm text-accent hover:underline">
              查看订单详情
            </Link>
          </div>
          {urgent && !expired && (
            <p className="mt-3 text-center text-xs text-warning">支付时间不足 1 分钟，请尽快完成支付</p>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        title="取消订单"
        description="取消后订单将关闭，占用的库存会立即释放。确定取消吗？"
        confirmText="确认取消"
        danger
        loading={cancelMutation.isPending}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => cancelMutation.mutate()}
      />
    </div>
  );
}
