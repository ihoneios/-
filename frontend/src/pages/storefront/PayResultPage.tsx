import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, Check, Clock } from "lucide-react";
import { ApiError } from "@/api/http";
import { orderApi } from "@/api/orders";
import { ErrorBlock, Skeleton } from "@/components/ui";
import { formatYuanNumber } from "@/lib/money";
import { countdownText } from "@/lib/time";
import { useNow } from "@/hooks/useNow";

/** 支付结果页：展示订单当前支付结果（成功 / 待支付 / 已关闭） */
export function PayResultPage() {
  const { orderNo = "" } = useParams();
  const navigate = useNavigate();
  const now = useNow(1000);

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

  if (isLoading) {
    return (
      <div className="container">
        <div className="pay-wrap">
          <Skeleton className="h-[380px] w-full rounded-[22px]" />
        </div>
      </div>
    );
  }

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
        <ErrorBlock message={err?.message || "支付结果加载失败，请稍后重试"} onRetry={() => void refetch()} />
      </div>
    );
  }

  if (!order) return null;

  const paid = !!order.paid_at || ["paid", "shipped", "completed", "refunded"].includes(order.status);
  const isRefunded = order.status === "refunded";
  const amount = paid ? order.paid_amount || order.payable_amount : order.payable_amount;
  const countdown = countdownText(order.expire_at, now);

  return (
    <div className="container">
      <div className="pay-wrap">
        {paid ? (
          <div className="pay-card pay-success">
            <div className="ok-ico">
              <Check size={36} />
            </div>
            <h2>{isRefunded ? "订单已退款" : "支付成功"}</h2>
            <div className="pay-no">订单号 {order.order_no}</div>
            <div className="pay-amount">
              <small>¥</small>
              {formatYuanNumber(amount)}
            </div>
            <p style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.7 }}>
              {isRefunded ? "该订单退款已完成。" : "本次为模拟支付，未产生真实资金流转。"}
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
        ) : order.status === "pending_payment" ? (
          <div className="pay-card">
            <div className="pay-ico">
              <Clock size={30} />
            </div>
            <h2>支付结果确认中</h2>
            <div className="pay-no">订单号 {order.order_no}</div>
            <div className="pay-amount">
              <small>¥</small>
              {formatYuanNumber(order.payable_amount)}
            </div>
            <p style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.7, margin: "14px 0 6px" }}>
              订单尚未支付，请在剩余时间 <b>{countdown}</b> 内完成模拟支付，超时订单将自动关闭。
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 14, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => navigate(`/pay/${order.order_no}`)}
              >
                去支付
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => navigate(`/orders/${order.order_no}`)}
              >
                查看订单详情
              </button>
            </div>
          </div>
        ) : (
          <div className="pay-card">
            <div className="pay-ico">
              <AlertCircle size={30} />
            </div>
            <h2>订单已关闭</h2>
            <div className="pay-no">订单号 {order.order_no}</div>
            <p style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.7, margin: "14px 0 18px" }}>
              该订单已取消，占用库存已回补，如需购买请重新下单。
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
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
          </div>
        )}
      </div>
    </div>
  );
}
