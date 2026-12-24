import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { AlertCircle, Check, Copy, Package, RotateCcw, Truck, Wallet, X } from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { orderApi } from "@/api/orders";
import { ConfirmDialog, ErrorBlock, ImageWithFallback, Modal, Skeleton, Spinner } from "@/components/ui";
import { copyText } from "@/lib/clipboard";
import { ORDER_STATUS_LABEL } from "@/lib/constants";
import { formatYuan } from "@/lib/money";
import { countdownText, formatDate, formatDateTime } from "@/lib/time";
import { useNow } from "@/hooks/useNow";
import { toast } from "@/stores/toast";
import type { OrderStatus, UserOrderAction } from "@/types";

const HERO_BG: Record<OrderStatus, string> = {
  pending_payment: "bg-pending",
  paid: "bg-paid",
  shipped: "bg-shipped",
  completed: "bg-completed",
  cancelled: "bg-cancelled",
  refunded: "bg-refunded",
};

const STATUS_ICON: Record<OrderStatus, typeof Wallet> = {
  pending_payment: Wallet,
  paid: Package,
  shipped: Truck,
  completed: Check,
  cancelled: X,
  refunded: RotateCcw,
};

const REFUND_STATUS_TEXT: Record<string, string> = {
  requested: "退款申请中",
  rejected: "已拒绝",
  completed: "已退款",
};

function TimelineRow({ time, label, desc, latest }: { time: string; label: string; desc?: string; latest?: boolean }) {
  return (
    <div className={clsx("tl-item", latest && "done")}>
      <div className="tl-dot" />
      <div className="tl-main">
        <b>{label}</b>
        <span>
          {formatDateTime(time)}
          {desc ? ` · ${desc}` : ""}
        </span>
      </div>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="container" style={{ paddingTop: 18 }}>
      <Skeleton className="mb-4 h-4 w-48" />
      <Skeleton className="mb-4 h-[120px] w-full rounded-[18px]" />
      <Skeleton className="mb-4 h-[86px] w-full rounded-[16px]" />
      <div className="detail-two">
        <Skeleton className="h-[420px] w-full rounded-[18px]" />
        <Skeleton className="h-[360px] w-full rounded-[18px]" />
      </div>
    </div>
  );
}

export function OrderDetailPage() {
  const { orderNo = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const now = useNow(1000);
  const expiredRef = useRef(false);

  const [confirmKind, setConfirmKind] = useState<"cancel" | "confirm_receipt" | null>(null);
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [refundError, setRefundError] = useState<string | null>(null);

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
    expiredRef.current = false;
    setConfirmKind(null);
    setRefundOpen(false);
    setRefundReason("");
    setRefundError(null);
  }, [orderNo]);

  // 待付款订单倒计时归零时刷新一次，让状态与服务端同步
  useEffect(() => {
    if (!order || order.status !== "pending_payment") return;
    if (expiredRef.current) return;
    if (new Date(order.expire_at).getTime() <= now) {
      expiredRef.current = true;
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
    }
  }, [now, order, refetch, queryClient]);

  const mutation = useMutation({
    mutationFn: async (vars: { kind: "cancel" | "confirm_receipt" | "refund"; reason?: string }) => {
      if (vars.kind === "cancel") return orderApi.cancel(orderNo);
      if (vars.kind === "confirm_receipt") return orderApi.confirmReceipt(orderNo);
      return orderApi.refund(orderNo, vars.reason || "");
    },
    onSuccess: (updated, vars) => {
      queryClient.setQueryData(["order", orderNo], updated);
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      if (vars.kind === "cancel") {
        toast.success("订单已取消，库存已回补");
        setConfirmKind(null);
      } else if (vars.kind === "confirm_receipt") {
        toast.success("已确认收货，感谢支持");
        setConfirmKind(null);
      } else {
        toast.success("退款申请已提交，等待运营审核");
        setRefundOpen(false);
        setRefundReason("");
        setRefundError(null);
      }
    },
    onError: (e, vars) => {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === "ORDER_EXPIRED") {
        toast.error("订单已超时关闭");
        setConfirmKind(null);
      } else if (err?.code === "ORDER_ALREADY_PAID") {
        toast.info("订单已支付");
        setConfirmKind(null);
      } else {
        toast.error(err?.message || "操作失败，请稍后重试");
        if (err?.code === "VALIDATION_ERROR" && vars.kind === "refund") {
          const details = Array.isArray(err.details) ? (err.details as { field?: string; msg?: string }[]) : [];
          const hit = details.find((d) => d.field === "reason");
          if (hit?.msg) setRefundError(hit.msg);
        }
      }
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
  });

  if (isLoading) return <DetailSkeleton />;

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
        <ErrorBlock message={err?.message || "订单详情加载失败，请稍后重试"} onRetry={() => void refetch()} />
      </div>
    );
  }

  if (!order) return null;

  const status = order.status;
  const Icon = STATUS_ICON[status];
  const hasPresale = order.items.some((it) => it.sale_mode === "presale");
  const countdown = countdownText(order.expire_at, now);

  let desc: React.ReactNode = "";
  if (status === "pending_payment") {
    desc = (
      <>
        请在 <span style={{ fontWeight: 600 }}>{countdown}</span> 内完成模拟支付，超时订单将自动关闭并回补库存。
      </>
    );
  } else if (status === "paid") {
    desc = hasPresale
      ? "已支付，包含预售商品，将按商品预计发货时间安排发货。"
      : "已支付，商家正在备货，发货后会在这里展示物流信息。";
  } else if (status === "shipped") {
    desc = "商家已发货，请留意物流信息，收到商品后请确认收货。";
  } else if (status === "completed") {
    desc = "订单已完成，感谢你的支持。";
  } else if (status === "cancelled") {
    const reasonText =
      order.cancel_reason === "超时未支付"
        ? "支付超时自动关闭"
        : order.cancel_reason === "买家取消"
          ? "买家主动取消"
          : order.cancel_reason || "";
    desc = `订单已取消${reasonText ? `（${reasonText}）` : ""}，占用库存已回补。`;
  } else if (status === "refunded") {
    desc = "退款已完成，款项将按原支付方式退回（演示环境为模拟）。";
  }

  const flowSteps = [
    { label: "提交订单", done: true },
    { label: "模拟支付", done: !!order.paid_at },
    { label: "商家发货", done: !!(order.tracking?.shipped_at || order.shipped_at) },
    { label: "确认收货", done: status === "completed" },
  ];

  const actions: UserOrderAction[] = order.allowed_actions ?? [];
  const refund = order.refund;

  const finalLabel =
    status === "cancelled" ? "订单金额" : status === "refunded" ? "已退款金额" : status === "pending_payment" ? "应付金额" : "实付金额";
  const finalAmount =
    status === "pending_payment" || status === "cancelled"
      ? order.payable_amount
      : order.paid_amount || order.payable_amount;

  const copy = async (text: string, okMsg: string) => {
    const ok = await copyText(text);
    if (ok) toast.success(okMsg);
    else toast.error("复制失败，请手动选择复制");
  };

  const timelineEvents: { t: string; label: string; desc?: string }[] = [];
  timelineEvents.push({ t: order.created_at, label: "提交订单", desc: "订单创建成功，占用库存" });
  if (order.paid_at) timelineEvents.push({ t: order.paid_at, label: "模拟支付成功", desc: "支付方式：模拟支付" });
  if (order.shipped_at) {
    const trackDesc = order.tracking
      ? [order.tracking.company, order.tracking.tracking_no].filter(Boolean).join(" ")
      : "";
    timelineEvents.push({ t: order.shipped_at, label: "商家已发货", desc: trackDesc || undefined });
  }
  if (status === "completed" && order.completed_at) {
    timelineEvents.push({ t: order.completed_at, label: "订单已完成", desc: "买家确认收货" });
  }
  if (order.cancelled_at) {
    timelineEvents.push({ t: order.cancelled_at, label: "订单已取消", desc: order.cancel_reason || undefined });
  }
  if (refund?.requested_at) {
    timelineEvents.push({ t: refund.requested_at, label: "申请退款", desc: "等待运营审核" });
  }
  if (refund?.status === "rejected" && refund.reviewed_at) {
    timelineEvents.push({
      t: refund.reviewed_at,
      label: "退款被拒绝",
      desc: refund.reject_reason || undefined,
    });
  }
  if (refund?.status === "completed") {
    timelineEvents.push({
      t: refund.refunded_at || refund.reviewed_at || refund.requested_at || order.created_at,
      label: "退款完成",
      desc: "订单已退款，库存按规则回补",
    });
  }
  timelineEvents.sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime());

  const submitRefund = () => {
    const reason = refundReason.trim();
    if (!reason) {
      setRefundError("请填写退款原因");
      return;
    }
    if (reason.length > 200) {
      setRefundError("退款原因最多 200 字");
      return;
    }
    if (mutation.isPending) return;
    mutation.mutate({ kind: "refund", reason });
  };

  return (
    <div className="container">
      <div className="crumb">
        <a href="/orders">我的订单</a>
        <span aria-hidden="true">/</span>
        <span>订单详情</span>
      </div>

      <div className={clsx("status-hero", HERO_BG[status])}>
        <div className="sh-ico">
          <Icon size={26} />
        </div>
        <div className="sh-main">
          <h2>{ORDER_STATUS_LABEL[status]}</h2>
          <p>{desc}</p>
        </div>
        <div className="sh-actions">
          {actions.includes("pay") && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(`/pay/${order.order_no}`)}>
              去支付
            </button>
          )}
          {actions.includes("cancel") && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirmKind("cancel")}>
              取消订单
            </button>
          )}
          {actions.includes("confirm_receipt") && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirmKind("confirm_receipt")}>
              确认收货
            </button>
          )}
          {refund?.status === "requested" ? (
            <span className="tag tag-danger" style={{ alignSelf: "center" }}>
              退款审核中
            </span>
          ) : (
            actions.includes("apply_refund") && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setRefundReason("");
                  setRefundError(null);
                  setRefundOpen(true);
                }}
              >
                {refund?.status === "rejected" ? "再次申请退款" : "申请退款"}
              </button>
            )
          )}
        </div>
      </div>

      <div className="flow-steps">
        {flowSteps.map((s, i) => (
          <div className={clsx("fs", s.done && "done")} key={s.label}>
            <div className="dot">{s.done ? <Check size={14} /> : i + 1}</div>
            <div>{s.label}</div>
          </div>
        ))}
      </div>

      <div className="detail-two">
        <div>
          <div className="panel">
            <h3>收货信息</h3>
            <div className="kv-row">
              <span>收货人</span>
              <b>
                {order.receiver.name} · {order.receiver.phone}
              </b>
            </div>
            <div className="kv-row">
              <span>收货地址</span>
              <b>
                {order.receiver.province} {order.receiver.city} {order.receiver.district} {order.receiver.detail}
              </b>
            </div>
            {order.tracking?.tracking_no && (
              <div className="logistics-card">
                <Truck size={18} />
                <div className="lg-main">
                  <b>
                    {order.tracking.company || "模拟快递"} · {order.tracking.tracking_no}
                  </b>
                  <p>
                    发货时间：{formatDateTime(order.tracking.shipped_at || order.shipped_at)} · 物流信息为演示数据
                  </p>
                </div>
                <button
                  type="button"
                  className="copy-btn"
                  onClick={() => void copy(order.tracking?.tracking_no || "", "运单号已复制")}
                >
                  <Copy size={12} /> 复制单号
                </button>
              </div>
            )}
          </div>

          <div className="panel" style={{ marginTop: 14 }}>
            <h3>商品清单</h3>
            {order.items.map((it, idx) => (
              <div className="ck-item" key={`${it.sku_id}-${idx}`}>
                <ImageWithFallback
                  src={it.image_url}
                  alt={`${it.title} 占位图`}
                  className="h-full w-full"
                />
                <div className="ci-main">
                  <div
                    className="ci-title"
                    style={{ cursor: "pointer" }}
                    onClick={() => navigate(`/products/${it.product_id}`)}
                  >
                    {it.title}
                  </div>
                  <div className="ci-spec">
                    {it.specs_text}
                    {it.sale_mode === "presale" && it.estimated_ship_at
                      ? ` · 预计 ${formatDate(it.estimated_ship_at)} 发货`
                      : ""}
                  </div>
                </div>
                <div className="ci-right">
                  {formatYuan(it.unit_price)} × {it.quantity}
                  <b>{formatYuan(it.subtotal)}</b>
                </div>
              </div>
            ))}
          </div>

          <div className="panel" style={{ marginTop: 14 }}>
            <h3>金额明细</h3>
            <div className="sum-row">
              <span>商品小计</span>
              <b>{formatYuan(order.goods_amount)}</b>
            </div>
            <div className="sum-row">
              <span>运费{order.shipping_fee === 0 && order.goods_amount > 0 ? "（已免）" : ""}</span>
              <b>{formatYuan(order.shipping_fee)}</b>
            </div>
            <div className="sum-row total">
              <span>{finalLabel}</span>
              <b>{formatYuan(finalAmount)}</b>
            </div>
          </div>
        </div>

        <div>
          <div className="panel" style={{ marginBottom: 14 }}>
            <h3>订单信息</h3>
            <div className="kv-row">
              <span>订单号</span>
              <b>
                {order.order_no}
                <button
                  type="button"
                  className="copy-inline"
                  onClick={() => void copy(order.order_no, "订单号已复制")}
                >
                  <Copy size={12} /> 复制
                </button>
              </b>
            </div>
            <div className="kv-row">
              <span>下单时间</span>
              <b>{formatDateTime(order.created_at)}</b>
            </div>
            <div className="kv-row">
              <span>支付时间</span>
              <b>{order.paid_at ? formatDateTime(order.paid_at) : "—"}</b>
            </div>
            <div className="kv-row">
              <span>支付方式</span>
              <b>
                {(() => {
                  if (!order.paid_at && !order.payment && !order.payment_method) return "—";
                  const rawMethod = order.payment?.method || order.payment_method || "mock";
                  const lower = rawMethod.toLowerCase();
                  if (lower === "mock" || lower === "mock_pay" || lower === "模拟支付") return "模拟支付（Mock）";
                  return rawMethod;
                })()}
              </b>
            </div>
            <div className="kv-row">
              <span>买家备注</span>
              <b>{order.buyer_note || "无"}</b>
            </div>
            {order.cancelled_at && (
              <>
                <div className="kv-row">
                  <span>取消时间</span>
                  <b>{formatDateTime(order.cancelled_at)}</b>
                </div>
                <div className="kv-row">
                  <span>取消原因</span>
                  <b>{order.cancel_reason || "—"}</b>
                </div>
              </>
            )}
          </div>

          {refund && refund.status !== "none" && (
            <div className="panel" style={{ marginBottom: 14 }}>
              <h3>退款信息</h3>
              <div className="kv-row">
                <span>退款状态</span>
                <b>{REFUND_STATUS_TEXT[refund.status] || refund.status}</b>
              </div>
              <div className="kv-row">
                <span>退款金额</span>
                <b style={{ color: "#E02D5B" }}>{formatYuan(refund.amount || finalAmount)}</b>
              </div>
              {refund.requested_at && (
                <div className="kv-row">
                  <span>申请时间</span>
                  <b>{formatDateTime(refund.requested_at)}</b>
                </div>
              )}
              {refund.reason && (
                <div className="kv-row">
                  <span>退款原因</span>
                  <b>{refund.reason}</b>
                </div>
              )}
              {refund.reject_reason && (
                <div className="kv-row">
                  <span>拒绝原因</span>
                  <b>{refund.reject_reason}</b>
                </div>
              )}
              {refund.reviewed_at && (
                <div className="kv-row">
                  <span>审核时间</span>
                  <b>{formatDateTime(refund.reviewed_at)}</b>
                </div>
              )}
              {refund.refunded_at && (
                <div className="kv-row">
                  <span>退款完成时间</span>
                  <b>{formatDateTime(refund.refunded_at)}</b>
                </div>
              )}
              {refund.status === "requested" && (
                <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>
                  退款申请审核中，期间商家不会发货；审核通过后订单将变为「已退款」。
                </p>
              )}
            </div>
          )}

          <div className="panel">
            <h3>订单动态</h3>
            <div className="timeline">
              {timelineEvents.map((ev, idx) => (
                <TimelineRow
                  key={`${ev.t}-${ev.label}-${idx}`}
                  time={ev.t}
                  label={ev.label}
                  desc={ev.desc}
                  latest={idx === 0}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmKind === "cancel"}
        title="取消订单"
        description="取消后订单将关闭并回补占用库存，确定取消该订单吗？"
        confirmText="取消订单"
        danger
        loading={mutation.isPending}
        onConfirm={() => mutation.mutate({ kind: "cancel" })}
        onCancel={() => {
          if (!mutation.isPending) setConfirmKind(null);
        }}
      />

      <ConfirmDialog
        open={confirmKind === "confirm_receipt"}
        title="确认收货"
        description="确认已经收到商品并检查无误吗？确认后订单将变为「已完成」。"
        confirmText="确认收货"
        loading={mutation.isPending}
        onConfirm={() => mutation.mutate({ kind: "confirm_receipt" })}
        onCancel={() => {
          if (!mutation.isPending) setConfirmKind(null);
        }}
      />

      <Modal
        open={refundOpen}
        onClose={() => {
          if (!mutation.isPending) setRefundOpen(false);
        }}
        title="申请退款"
        footer={
          <>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={mutation.isPending}
              onClick={() => setRefundOpen(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={mutation.isPending}
              onClick={submitRefund}
            >
              {mutation.isPending ? <Spinner className="h-4 w-4" /> : "提交申请"}
            </button>
          </>
        }
      >
        <p style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.7, marginBottom: 12 }}>
          订单 {order.order_no}，退款金额 <b style={{ color: "#E02D5B" }}>{formatYuan(finalAmount)}</b>
          。仅未发货订单可申请在线退款，提交后由运营审核。
        </p>
        <label
          htmlFor="detailRefundReason"
          style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: "var(--ink2)", marginBottom: 5 }}
        >
          退款原因（必填，最多 200 字）
        </label>
        <textarea
          id="detailRefundReason"
          className={`ipt${refundError ? " err" : ""}`}
          maxLength={200}
          style={{
            width: "100%",
            height: 86,
            borderRadius: 10,
            padding: "9px 12px",
            resize: "vertical",
            outline: "none",
            background: "#FBFAFF",
          }}
          placeholder="请说明退款原因，便于运营审核"
          value={refundReason}
          onChange={(e) => {
            setRefundReason(e.target.value);
            if (refundError) setRefundError(null);
          }}
        />
        {refundError ? (
          <div style={{ color: "var(--danger)", fontSize: 12, marginTop: 6 }}>
            <AlertCircle size={12} style={{ display: "inline", verticalAlign: -2 }} /> {refundError}
          </div>
        ) : (
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>{refundReason.trim().length}/200</div>
        )}
      </Modal>
    </div>
  );
}
