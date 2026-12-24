import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, Check, Clock, Info, Wallet } from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { orderApi } from "@/api/orders";
import { ConfirmDialog, ErrorBlock, Skeleton, Spinner } from "@/components/ui";
import { ORDER_STATUS_LABEL } from "@/lib/constants";
import { formatYuan, formatYuanNumber } from "@/lib/money";
import { countdownText } from "@/lib/time";
import { useNow } from "@/hooks/useNow";
import { toast } from "@/stores/toast";

function PaySkeleton() {
  return (
    <div className="container">
      <div className="pay-wrap">
        <Skeleton className="mb-4 h-[46px] w-full rounded-full" />
        <Skeleton className="h-[420px] w-full rounded-[22px]" />
      </div>
    </div>
  );
}

export function PayPage() {
  const { orderNo = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const now = useNow(1000);
  const skewRef = useRef(0);
  const expiredRef = useRef(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const {
    data: order,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["order", orderNo],
    queryFn: () => orderApi.get(orderNo),
    enabled: !!orderNo,
    retry: false,
  });

  useEffect(() => {
    if (order?.server_time) {
      skewRef.current = new Date(order.server_time).getTime() - Date.now();
    }
  }, [order?.server_time]);

  useEffect(() => {
    expiredRef.current = false;
    setCancelOpen(false);
  }, [orderNo]);

  const payMutation = useMutation({
    mutationFn: () => orderApi.pay(orderNo),
    onSuccess: (updated) => {
      queryClient.setQueryData(["order", orderNo], updated);
      toast.success("模拟支付成功");
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
    onError: (e) => {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === "ORDER_EXPIRED") {
        toast.error("订单已超时关闭，库存已释放");
      } else if (err?.code === "ORDER_ALREADY_PAID") {
        toast.info("订单已支付，请勿重复支付");
      } else {
        toast.error(err?.message || "支付失败，请稍后重试");
      }
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => orderApi.cancel(orderNo),
    onSuccess: (updated) => {
      queryClient.setQueryData(["order", orderNo], updated);
      setCancelOpen(false);
      toast.success("订单已取消，库存已回补");
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
    onError: (e) => {
      const err = e instanceof ApiError ? e : null;
      setCancelOpen(false);
      if (err?.code === "ORDER_ALREADY_PAID") {
        toast.info("订单已支付，无法取消");
      } else {
        toast.error(err?.message || "取消订单失败，请稍后重试");
      }
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
  });

  const serverNow = now + skewRef.current;
  const expireMs = order ? new Date(order.expire_at).getTime() : 0;
  const remainingSec = order ? Math.max(0, Math.ceil((expireMs - serverNow) / 1000)) : 0;
  const expired = !!order && remainingSec <= 0;

  // 倒计时归零后刷新一次订单状态（后端可能已自动关单）
  useEffect(() => {
    if (!order || order.status !== "pending_payment") return;
    if (expiredRef.current) return;
    if (remainingSec <= 0) {
      expiredRef.current = true;
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
    }
  }, [remainingSec, order, refetch, queryClient]);

  if (isLoading) return <PaySkeleton />;

  if (isError) {
    const err = error instanceof ApiError ? error : null;
    if (err?.status === 404 || err?.code === "ORDER_NOT_FOUND") {
      return (
        <div className="container">
          <div className="empty" style={{ marginTop: 40 }}>
            <div className="e-ico">
              <AlertCircle size={34} />
            </div>
            <b>订单不存在</b>
            <p>可能是订单号有误，或该订单不属于当前账号</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/orders")}>
                返回我的订单
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/")}>
                回首页
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="container" style={{ padding: "28px 0" }}>
        <ErrorBlock message={err?.message || "订单加载失败，请稍后重试"} onRetry={() => void refetch()} />
      </div>
    );
  }

  if (!order) return null;

  const paid = !!order.paid_at || ["paid", "shipped", "completed", "refunded"].includes(order.status);
  const displayAmount = paid ? order.paid_amount || order.payable_amount : order.payable_amount;
  const countdown = countdownText(order.expire_at, serverNow);

  // 已支付 / 已退款：成功态
  if (paid) {
    const isRefunded = order.status === "refunded";
    const hasPresale = order.items.some((it) => it.sale_mode === "presale");
    return (
      <div className="container">
        <div className="pay-wrap">
          <div className="pay-card pay-success">
            <div className="ok-ico">
              <Check size={36} />
            </div>
            <h2>{isRefunded ? "订单已退款" : "支付成功"}</h2>
            <div className="pay-no">订单号 {order.order_no}</div>
            <div className="pay-amount">
              <small>¥</small>
              {formatYuanNumber(displayAmount)}
            </div>
            <p style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.7 }}>
              {isRefunded ? "该订单退款已完成。" : "本次为模拟支付，未产生真实资金流转。"}
              <br />
              {order.status === "paid"
                ? `商家将尽快为你备货${hasPresale ? "（预售商品按预计发货时间发货）" : ""}`
                : ""}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 20, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(`/orders/${order.order_no}`)}
              >
                查看订单详情
              </button>
              <button type="button" className="btn btn-outline" onClick={() => navigate("/products")}>
                继续逛逛
              </button>
            </div>
            <div className="pay-steps">
              <span>下单成功</span>
              <span>→</span>
              <span>模拟支付完成</span>
              <span>→</span>
              <span>{isRefunded ? "已退款" : "等待发货"}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 已取消 / 其他非待支付状态
  if (order.status !== "pending_payment") {
    const label = ORDER_STATUS_LABEL[order.status] || order.status;
    return (
      <div className="container">
        <div className="pay-wrap">
          <div className="pay-card">
            <div className="pay-ico">
              <Info size={30} />
            </div>
            <h2>{label}</h2>
            <div className="pay-no">订单号 {order.order_no}</div>
            <p style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.7, margin: "14px 0 18px" }}>
              当前订单状态为「{label}」，无需重复支付。
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(`/orders/${order.order_no}`)}
              >
                查看订单详情
              </button>
              <button type="button" className="btn btn-outline" onClick={() => navigate("/orders")}>
                返回我的订单
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="pay-wrap">
        <div className="steps" aria-label="下单步骤">
          <span className="step">
            <i>1</i>购物车
          </span>
          <span className="sep" />
          <span className="step">
            <i>2</i>确认订单
          </span>
          <span className="sep" />
          <span className="step active">
            <i>3</i>模拟支付
          </span>
        </div>
        <div className="pay-card">
          <div className="pay-ico">
            <Wallet size={30} />
          </div>
          <h2>模拟收银台</h2>
          <div className="pay-no">
            订单号 {order.order_no} · {expired ? "订单已超时" : "请在倒计时内完成支付"}
          </div>
          <div className="pay-amount">
            <small>¥</small>
            {formatYuanNumber(order.payable_amount)}
          </div>
          <div className={clsx("pay-cd")}>
            <Clock size={14} /> 剩余支付时间 <span>{countdown}</span>
          </div>
          <div className="pay-method">
            <div className="pm-ico">
              <Wallet size={18} />
            </div>
            <div style={{ flex: 1 }}>
              <b>模拟支付（Mock Pay）</b>
              <span>演示环境不接入真实支付渠道，点击支付即视为支付成功</span>
            </div>
            <span className="tag tag-purple">已选择</span>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            disabled={expired || payMutation.isPending}
            onClick={() => payMutation.mutate()}
          >
            {payMutation.isPending ? <Spinner className="h-5 w-5" /> : null}
            {expired
              ? "订单已超时"
              : payMutation.isPending
                ? "支付处理中…"
                : `确认支付 ${formatYuan(order.payable_amount)}`}
          </button>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-block"
              onClick={() => navigate(`/orders/${order.order_no}`)}
            >
              查看订单
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-block"
              disabled={cancelMutation.isPending}
              onClick={() => setCancelOpen(true)}
            >
              取消订单
            </button>
          </div>
          <p style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.7, marginTop: 12 }}>
            超过 15 分钟未支付订单将自动关闭，占用库存随即回补。截单前已下单的预售订单不受截单影响。
          </p>
        </div>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title="取消订单"
        description="取消后订单将关闭并回补占用库存，确定取消该订单吗？"
        confirmText="取消订单"
        danger
        loading={cancelMutation.isPending}
        onConfirm={() => cancelMutation.mutate()}
        onCancel={() => {
          if (!cancelMutation.isPending) setCancelOpen(false);
        }}
      />
    </div>
  );
}
