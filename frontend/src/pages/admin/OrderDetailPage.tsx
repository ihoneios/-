import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import clsx from "clsx";
import { AlertTriangle, ArrowLeft, Check, Package, RotateCcw, Truck, User, X } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminOrderApi } from "@/api/adminOrders";
import {
  ConfirmDialog,
  CopyButton,
  ErrorBlock,
  Field,
  ImageWithFallback,
  Modal,
  Skeleton,
  Spinner,
  Switch,
} from "@/components/ui";
import { AdminCard } from "@/components/admin/AdminUI";
import {
  ORDER_STATUS_LABEL,
  ORDER_STATUS_STYLE,
  PRODUCT_TYPE_LABEL,
  REFUND_STATUS_LABEL,
  REFUND_STATUS_STYLE,
} from "@/lib/constants";
import { formatYuan } from "@/lib/money";
import { formatDate, formatDateTime, formatDateTimeSec } from "@/lib/time";
import { TRACKING_NO_RE } from "@/lib/validation";
import { toast } from "@/stores/toast";
import type { AdminOrderDetail, OrderStatus } from "@/types/admin";

const PAYMENT_METHOD_LABEL: Record<string, string> = {
  mock: "模拟支付",
  wechat: "微信支付",
  wechat_pay: "微信支付",
  alipay: "支付宝",
  balance: "余额支付",
};

function methodLabel(method: string | null | undefined): string {
  if (!method) return "—";
  return PAYMENT_METHOD_LABEL[method] ?? method;
}

const PAYMENT_STATUS_LABEL: Record<string, string> = {
  pending: "待支付",
  paid: "已支付",
  success: "支付成功",
  closed: "已关闭",
  failed: "支付失败",
  refunded: "已退款",
};

const REFUND_STATUS_ORDER: OrderStatus[] = [
  "pending_payment",
  "paid",
  "shipped",
  "completed",
  "cancelled",
  "refunded",
];

interface TimelineItem {
  label: string;
  time: string;
  desc?: string;
  dot: string;
}

function buildTimeline(o: AdminOrderDetail): TimelineItem[] {
  const list: TimelineItem[] = [];
  list.push({
    label: "创建订单",
    time: o.created_at,
    desc: o.buyer_note ? `买家备注：${o.buyer_note}` : undefined,
    dot: "bg-gray-400",
  });
  if (o.paid_at) {
    list.push({
      label: "支付成功",
      time: o.paid_at,
      desc: o.payment_method ? `支付方式：${methodLabel(o.payment_method)} · 实付 ${formatYuan(o.paid_amount)}` : undefined,
      dot: "bg-blue-500",
    });
  }
  if (o.shipped_at) {
    const tracking = o.tracking;
    list.push({
      label: "商家发货",
      time: o.shipped_at,
      desc: tracking ? `${tracking.company ?? ""} ${tracking.tracking_no ?? ""}`.trim() : undefined,
      dot: "bg-indigo-500",
    });
  }
  if (o.refund?.requested_at) {
    list.push({
      label: "买家申请退款",
      time: o.refund.requested_at,
      desc: o.refund.reason ? `退款原因：${o.refund.reason}` : undefined,
      dot: "bg-amber-500",
    });
  }
  if (o.refund?.reviewed_at) {
    const rejected = o.refund.status === "rejected";
    list.push({
      label: rejected ? "退款申请被拒绝" : "退款审核通过",
      time: o.refund.reviewed_at,
      desc: rejected ? `拒绝原因：${o.refund.reject_reason ?? "—"}` : `退款金额 ${formatYuan(o.refund.amount)}`,
      dot: rejected ? "bg-red-500" : "bg-rose-500",
    });
  }
  if (o.refund?.refunded_at) {
    list.push({
      label: "退款完成",
      time: o.refund.refunded_at,
      desc: `退款金额 ${formatYuan(o.refund.amount)}`,
      dot: "bg-rose-500",
    });
  }
  if (o.completed_at) {
    list.push({ label: "订单完成", time: o.completed_at, dot: "bg-emerald-500" });
  }
  if (o.cancelled_at) {
    const desc = [o.cancel_reason, o.cancelled_by ? `操作人：${o.cancelled_by}` : ""].filter(Boolean).join(" · ");
    list.push({
      label: "订单关闭",
      time: o.cancelled_at,
      desc: desc || undefined,
      dot: "bg-gray-500",
    });
  }
  return list.filter((t) => !!t.time).sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
}

export function AdminOrderDetailPage() {
  const { orderNo } = useParams<{ orderNo: string }>();
  const queryClient = useQueryClient();

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-order", orderNo],
    queryFn: () => adminOrderApi.get(orderNo as string),
    enabled: !!orderNo,
    retry: false,
  });

  // 弹层状态
  const [shipOpen, setShipOpen] = useState(false);
  const [shipCompany, setShipCompany] = useState("");
  const [shipNo, setShipNo] = useState("");
  const [shipErrors, setShipErrors] = useState<Record<string, string>>({});
  const [shipConfirm, setShipConfirm] = useState(false);

  const [approveOpen, setApproveOpen] = useState(false);
  const [restock, setRestock] = useState(true);

  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);

  const [closeOpen, setCloseOpen] = useState(false);
  const [closeReason, setCloseReason] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);

  const [completeOpen, setCompleteOpen] = useState(false);

  const [busy, setBusy] = useState(false);

  // 备注
  const [noteDraft, setNoteDraft] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  useEffect(() => {
    setNoteDraft(data?.admin_note ?? "");
  }, [data?.order_no, data?.admin_note]);

  const applyUpdated = (updated: AdminOrderDetail) => {
    queryClient.setQueryData(["admin-order", orderNo], updated);
    void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-inventory"] });
  };

  const timeline = useMemo(() => (data ? buildTimeline(data) : []), [data]);

  if (isLoading) {
    return (
      <div>
        <div className="mb-4 flex items-center gap-3">
          <Skeleton className="h-8 w-64" />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-4">
          <div className="space-y-4">
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (isError || !data) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <div>
        <div className="mb-4">
          <Link to="/admin/orders" className="inline-flex items-center gap-0.5 text-xs text-ink-muted hover:text-brand">
            <ArrowLeft className="h-3.5 w-3.5" />
            返回订单列表
          </Link>
        </div>
        <AdminCard>
          <ErrorBlock
            message={notFound ? "订单不存在" : error instanceof Error ? error.message : "订单加载失败"}
            onRetry={notFound ? undefined : () => void refetch()}
          />
        </AdminCard>
      </div>
    );
  }

  const o = data;
  const actions = o.allowed_actions ?? [];
  const refund = o.refund;
  const hasRefund = !!refund && refund.status !== "none";
  const showRefundAmount = hasRefund && refund.status === "completed";
  const tracking = o.tracking;
  const noteDirty = noteDraft.trim() !== (o.admin_note ?? "").trim();

  const runAction = async (fn: () => Promise<AdminOrderDetail>, successMsg: string) => {
    setBusy(true);
    try {
      const updated = await fn();
      applyUpdated(updated);
      toast.success(successMsg);
      return true;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "操作失败，请稍后重试");
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openShip = () => {
    setShipCompany("");
    setShipNo("");
    setShipErrors({});
    setShipOpen(true);
  };

  const validateShip = (): boolean => {
    const fe: Record<string, string> = {};
    const company = shipCompany.trim();
    const no = shipNo.trim();
    if (!company) fe.company = "请填写快递公司";
    else if (company.length > 30) fe.company = "快递公司最多 30 个字";
    if (!no) fe.no = "请填写运单号";
    else if (!TRACKING_NO_RE.test(no)) fe.no = "运单号仅支持字母、数字和连字符（-）";
    else if (no.length > 40) fe.no = "运单号最多 40 位";
    setShipErrors(fe);
    return Object.keys(fe).length === 0;
  };

  const submitShip = async () => {
    const ok = await runAction(
      () => adminOrderApi.ship(o.order_no, { tracking_company: shipCompany.trim(), tracking_no: shipNo.trim() }),
      "已发货",
    );
    if (ok) {
      setShipConfirm(false);
      setShipOpen(false);
    }
  };

  const submitApprove = async () => {
    const ok = await runAction(() => adminOrderApi.approveRefund(o.order_no, restock), "已通过退款");
    if (ok) setApproveOpen(false);
  };

  const submitReject = async () => {
    const reason = rejectReason.trim();
    if (!reason) {
      setRejectError("请填写拒绝原因");
      return;
    }
    if (reason.length > 200) {
      setRejectError("拒绝原因最多 200 个字");
      return;
    }
    const ok = await runAction(() => adminOrderApi.rejectRefund(o.order_no, reason), "已拒绝退款申请");
    if (ok) setRejectOpen(false);
  };

  const submitClose = async () => {
    const reason = closeReason.trim();
    if (!reason) {
      setCloseError("请填写关闭原因");
      return;
    }
    if (reason.length > 200) {
      setCloseError("关闭原因最多 200 个字");
      return;
    }
    const ok = await runAction(() => adminOrderApi.close(o.order_no, reason), "订单已关闭");
    if (ok) setCloseOpen(false);
  };

  const submitComplete = async () => {
    const ok = await runAction(() => adminOrderApi.complete(o.order_no), "订单已完成");
    if (ok) setCompleteOpen(false);
  };

  const saveNote = async () => {
    if (noteDraft.trim().length > 500) {
      toast.error("备注最多 500 个字");
      return;
    }
    setNoteSaving(true);
    try {
      const updated = await adminOrderApi.updateNote(o.order_no, noteDraft.trim() ? noteDraft.trim() : null);
      applyUpdated(updated);
      toast.success("备注已保存");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "备注保存失败，请稍后重试");
    } finally {
      setNoteSaving(false);
    }
  };

  return (
    <div>
      {/* 页头 */}
      <div className="mb-4">
        <Link to="/admin/orders" className="mb-1 inline-flex items-center gap-0.5 text-xs text-ink-muted hover:text-brand">
          <ArrowLeft className="h-3.5 w-3.5" />
          返回订单列表
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-xl font-bold text-ink">{o.order_no}</h1>
            <span className={`chip ${ORDER_STATUS_STYLE[o.status]}`}>{ORDER_STATUS_LABEL[o.status]}</span>
            {hasRefund && (
              <span className={`chip ${REFUND_STATUS_STYLE[o.refund_status]}`}>
                {REFUND_STATUS_LABEL[o.refund_status]}
              </span>
            )}
            <CopyButton text={o.order_no} label="复制订单号" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {actions.includes("ship") && (
              <button type="button" className="btn-primary min-h-[36px] px-3.5 text-sm" onClick={openShip}>
                <Truck className="h-4 w-4" />
                发货
              </button>
            )}
            {actions.includes("approve_refund") && (
              <button
                type="button"
                className="btn-primary min-h-[36px] px-3.5 text-sm"
                onClick={() => {
                  setRestock(true);
                  setApproveOpen(true);
                }}
              >
                <RotateCcw className="h-4 w-4" />
                通过退款
              </button>
            )}
            {actions.includes("reject_refund") && (
              <button
                type="button"
                className="btn-outline min-h-[36px] px-3.5 text-sm"
                onClick={() => {
                  setRejectReason("");
                  setRejectError(null);
                  setRejectOpen(true);
                }}
              >
                拒绝退款
              </button>
            )}
            {actions.includes("complete") && (
              <button type="button" className="btn-outline min-h-[36px] px-3.5 text-sm" onClick={() => setCompleteOpen(true)}>
                <Check className="h-4 w-4" />
                完成订单
              </button>
            )}
            {actions.includes("close") && (
              <button
                type="button"
                className="btn-danger min-h-[36px] px-3.5 text-sm"
                onClick={() => {
                  setCloseReason("");
                  setCloseError(null);
                  setCloseOpen(true);
                }}
              >
                <X className="h-4 w-4" />
                关闭订单
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 状态说明条 */}
      <div className="mb-4 rounded-card bg-white px-4 py-3 text-xs text-ink-muted shadow-soft">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <span>
            下单时间：<span className="text-ink">{formatDateTimeSec(o.created_at)}</span>
          </span>
          <span>
            支付时间：<span className="text-ink">{o.paid_at ? formatDateTimeSec(o.paid_at) : "—"}</span>
          </span>
          <span>
            发货时间：<span className="text-ink">{o.shipped_at ? formatDateTimeSec(o.shipped_at) : "—"}</span>
          </span>
          <span>
            完成时间：<span className="text-ink">{o.completed_at ? formatDateTimeSec(o.completed_at) : "—"}</span>
          </span>
          {o.status === "pending_payment" && (
            <span className="text-amber-600">支付截止：{formatDateTimeSec(o.expire_at)}</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-4">
        {/* 左列 */}
        <div className="space-y-4">
          {/* 商品明细 */}
          <AdminCard title={`商品明细（共 ${o.items.reduce((acc, it) => acc + it.quantity, 0)} 件）`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs text-ink-muted">
                    <th className="pb-2 font-semibold">商品</th>
                    <th className="w-24 pb-2 text-right font-semibold">单价</th>
                    <th className="w-16 pb-2 text-right font-semibold">数量</th>
                    <th className="w-28 pb-2 text-right font-semibold">小计</th>
                  </tr>
                </thead>
                <tbody>
                  {o.items.map((it, idx) => (
                    <tr key={`${it.sku_id}-${idx}`} className="border-t border-line/70">
                      <td className="py-3 pr-3">
                        <div className="flex items-start gap-3">
                          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-brand-soft">
                            <ImageWithFallback src={it.image_url} alt={it.title} className="h-full w-full" />
                          </div>
                          <div className="min-w-0">
                            <Link
                              to={`/admin/products/${it.product_id}/edit`}
                              className="line-clamp-2 text-sm font-medium text-ink hover:text-brand"
                            >
                              {it.title}
                            </Link>
                            <div className="mt-0.5 text-xs text-ink-muted">{it.specs_text}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              <span className="chip bg-page text-[11px] text-ink-muted">{PRODUCT_TYPE_LABEL[it.product_type]}</span>
                              <span className="text-[11px] text-ink-muted">SKU #{it.sku_id}</span>
                            </div>
                            {it.estimated_ship_at && (
                              <div className="mt-1 text-[11px] text-amber-600">
                                预售 · 预计 {formatDate(it.estimated_ship_at)} 发货
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-3 text-right tabular-nums">{formatYuan(it.unit_price)}</td>
                      <td className="py-3 text-right tabular-nums">×{it.quantity}</td>
                      <td className="whitespace-nowrap py-3 text-right font-semibold tabular-nums text-ink">
                        {formatYuan(it.subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-muted">
              <span>订单项为下单时的快照，商品后续修改不影响本订单。</span>
              <Link
                to={`/admin/inventory?order_no=${o.order_no}`}
                className="inline-flex items-center gap-1 text-accent hover:underline"
              >
                <Package className="h-3.5 w-3.5" />
                查看该订单库存流水
              </Link>
            </div>
          </AdminCard>

          {/* 金额 */}
          <AdminCard title="金额信息">
            <div className="ml-auto max-w-sm space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-muted">商品小计</span>
                <span className="tabular-nums">{formatYuan(o.goods_amount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">运费</span>
                <span className="tabular-nums">{o.shipping_fee === 0 ? "免运费" : formatYuan(o.shipping_fee)}</span>
              </div>
              <div className="flex justify-between border-t border-line pt-2 font-medium">
                <span>应付金额</span>
                <span className="tabular-nums">{formatYuan(o.payable_amount)}</span>
              </div>
              <div className="flex justify-between text-base font-bold">
                <span>实付金额</span>
                <span className="tabular-nums text-brand">{formatYuan(o.paid_amount)}</span>
              </div>
              {showRefundAmount && (
                <div className="flex justify-between text-rose-600">
                  <span>退款金额</span>
                  <span className="tabular-nums">-{formatYuan(refund.amount)}</span>
                </div>
              )}
            </div>
          </AdminCard>

          {/* 支付记录 */}
          <AdminCard title="支付记录">
            {o.payments.length === 0 ? (
              <div className="py-6 text-center text-sm text-ink-muted">暂无支付记录</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs text-ink-muted">
                      <th className="pb-2 font-semibold">支付单号</th>
                      <th className="pb-2 font-semibold">渠道</th>
                      <th className="pb-2 text-right font-semibold">金额</th>
                      <th className="pb-2 font-semibold">状态</th>
                      <th className="pb-2 font-semibold">交易号</th>
                      <th className="pb-2 font-semibold">支付时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.payments.map((p) => (
                      <tr key={p.payment_no} className="border-t border-line/70">
                        <td className="whitespace-nowrap py-2.5 font-mono text-xs">{p.payment_no}</td>
                        <td className="whitespace-nowrap py-2.5 text-xs">{methodLabel(p.method)}</td>
                        <td className="whitespace-nowrap py-2.5 text-right tabular-nums">{formatYuan(p.amount)}</td>
                        <td className="whitespace-nowrap py-2.5 text-xs">
                          <span
                            className={clsx(
                              "chip",
                              p.status === "paid" || p.status === "success"
                                ? "bg-green-50 text-green-700"
                                : p.status === "pending"
                                  ? "bg-amber-50 text-amber-700"
                                  : "bg-gray-100 text-gray-500",
                            )}
                          >
                            {PAYMENT_STATUS_LABEL[p.status] ?? p.status}
                          </span>
                        </td>
                        <td className="max-w-[180px] truncate py-2.5 font-mono text-xs text-ink-muted" title={p.transaction_id ?? ""}>
                          {p.transaction_id || "—"}
                        </td>
                        <td className="whitespace-nowrap py-2.5 text-xs text-ink-muted">{formatDateTime(p.paid_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </AdminCard>
        </div>

        {/* 右列 */}
        <div className="space-y-4">
          {/* 买家信息 */}
          <AdminCard
            title={
              <span className="flex items-center gap-1.5">
                <User className="h-4 w-4 text-accent" />
                买家信息
              </span>
            }
          >
            <div className="space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">昵称</span>
                <span className="font-medium text-ink">{o.user.nickname || "未设置昵称"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">邮箱</span>
                <span className="break-all text-ink">{o.user.email}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">用户 ID</span>
                <span className="tabular-nums text-ink">#{o.user.id}</span>
              </div>
              <div className="flex flex-wrap gap-2 pt-1 text-xs">
                <Link
                  to={`/admin/customers?keyword=${encodeURIComponent(o.user.email)}`}
                  className="rounded-full border border-line px-2.5 py-1.5 text-accent hover:bg-accent/10"
                >
                  查看用户资料
                </Link>
                <Link
                  to={`/admin/orders?user_id=${o.user.id}`}
                  className="rounded-full border border-line px-2.5 py-1.5 text-accent hover:bg-accent/10"
                >
                  该用户全部订单
                </Link>
              </div>
            </div>
          </AdminCard>

          {/* 收货信息 */}
          <AdminCard title="收货信息">
            <div className="space-y-1.5 text-sm">
              <div className="flex gap-2">
                <span className="w-16 shrink-0 text-ink-muted">收货人</span>
                <span className="font-medium text-ink">{o.receiver.name}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-16 shrink-0 text-ink-muted">手机号</span>
                <span className="tabular-nums text-ink">{o.receiver.phone}</span>
                <CopyButton text={o.receiver.phone} label="复制" />
              </div>
              <div className="flex gap-2">
                <span className="w-16 shrink-0 text-ink-muted">地址</span>
                <span className="leading-6 text-ink">
                  {o.receiver.province}
                  {o.receiver.city}
                  {o.receiver.district} {o.receiver.detail}
                </span>
              </div>
            </div>
          </AdminCard>

          {/* 物流信息 */}
          <AdminCard title="物流信息">
            {tracking && (tracking.company || tracking.tracking_no) ? (
              <div className="space-y-2 text-sm">
                <div className="flex gap-2">
                  <span className="w-16 shrink-0 text-ink-muted">快递公司</span>
                  <span className="text-ink">{tracking.company || "—"}</span>
                </div>
                <div className="flex gap-2">
                  <span className="w-16 shrink-0 text-ink-muted">运单号</span>
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-ink">{tracking.tracking_no || "—"}</span>
                    {tracking.tracking_no && <CopyButton text={tracking.tracking_no} label="复制" />}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="w-16 shrink-0 text-ink-muted">发货时间</span>
                  <span className="text-ink">{formatDateTime(tracking.shipped_at)}</span>
                </div>
              </div>
            ) : (
              <div className="py-3 text-sm text-ink-muted">尚未发货</div>
            )}
          </AdminCard>

          {/* 退款信息 */}
          {hasRefund && (
            <AdminCard
              title={
                <span className="flex items-center gap-1.5">
                  <RotateCcw className="h-4 w-4 text-rose-500" />
                  退款信息
                </span>
              }
            >
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-muted">退款状态</span>
                  <span className={`chip ${REFUND_STATUS_STYLE[refund.status]}`}>{REFUND_STATUS_LABEL[refund.status]}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-muted">退款金额</span>
                  <span className="font-medium tabular-nums text-ink">{formatYuan(refund.amount)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="shrink-0 text-ink-muted">买家原因</span>
                  <span className="text-right leading-5 text-ink">{refund.reason || "—"}</span>
                </div>
                {refund.reject_reason && (
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0 text-ink-muted">拒绝原因</span>
                    <span className="text-right leading-5 text-red-600">{refund.reject_reason}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2 text-xs text-ink-muted">
                  <span>申请时间</span>
                  <span>{formatDateTime(refund.requested_at)}</span>
                </div>
                {refund.reviewed_at && (
                  <div className="flex justify-between gap-2 text-xs text-ink-muted">
                    <span>审核时间</span>
                    <span>{formatDateTime(refund.reviewed_at)}</span>
                  </div>
                )}
                {refund.refunded_at && (
                  <div className="flex justify-between gap-2 text-xs text-ink-muted">
                    <span>退款完成</span>
                    <span>{formatDateTime(refund.refunded_at)}</span>
                  </div>
                )}
              </div>
            </AdminCard>
          )}

          {/* 时间线 */}
          <AdminCard title="订单时间线">
            {timeline.length === 0 ? (
              <div className="py-3 text-sm text-ink-muted">暂无记录</div>
            ) : (
              <ol className="relative space-y-3 pl-5">
                <span className="absolute left-[5px] top-1.5 h-[calc(100%-12px)] w-px bg-line" aria-hidden />
                {timeline.map((t, idx) => (
                  <li key={`${t.label}-${idx}`} className="relative">
                    <span className={clsx("absolute -left-5 top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white", t.dot)} />
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-ink">{t.label}</span>
                      <span className="text-[11px] tabular-nums text-ink-muted">{formatDateTimeSec(t.time)}</span>
                    </div>
                    {t.desc && <div className="mt-0.5 break-all text-xs leading-5 text-ink-muted">{t.desc}</div>}
                  </li>
                ))}
              </ol>
            )}
          </AdminCard>

          {/* 管理员备注 */}
          <AdminCard title="管理员备注（仅内部可见）">
            <textarea
              className="input min-h-[92px]"
              maxLength={500}
              placeholder="记录与买家的沟通、补发、特殊说明等，不超过 500 字"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-xs text-ink-muted">{noteDraft.trim().length}/500</span>
              <div className="flex gap-2">
                {noteDirty && (
                  <button
                    type="button"
                    className="btn-ghost min-h-[34px] border border-line px-3 text-xs"
                    onClick={() => setNoteDraft(o.admin_note ?? "")}
                    disabled={noteSaving}
                  >
                    撤销修改
                  </button>
                )}
                <button
                  type="button"
                  className="btn-primary min-h-[34px] px-3 text-xs"
                  onClick={() => void saveNote()}
                  disabled={noteSaving || !noteDirty}
                >
                  {noteSaving && <Spinner className="h-3.5 w-3.5" />}
                  保存备注
                </button>
              </div>
            </div>
            {o.admin_note && (
              <div className="mt-2 text-[11px] text-ink-muted">最近保存：{noteDraft.trim() === o.admin_note ? "与当前内容一致" : "已修改未保存"}</div>
            )}
          </AdminCard>

          {/* 状态流转提示 */}
          <div className="rounded-card border border-dashed border-line bg-white/70 px-4 py-3 text-[11px] leading-5 text-ink-muted">
            当前可执行操作：
            {actions.length === 0
              ? "无（订单已处于终态或当前状态不允许操作）"
              : actions.map((a) => {
                  const map: Record<string, string> = {
                    ship: "发货",
                    approve_refund: "通过退款",
                    reject_refund: "拒绝退款",
                    close: "关闭订单",
                    complete: "完成订单",
                  };
                  return map[a] ?? a;
                }).join(" / ")}
            <div className="mt-1">
              状态集合：{REFUND_STATUS_ORDER.map((s) => ORDER_STATUS_LABEL[s]).join("、")}。
            </div>
          </div>
        </div>
      </div>

      {/* 发货弹层 */}
      <Modal
        open={shipOpen}
        onClose={() => {
          if (!busy) {
            setShipOpen(false);
            setShipConfirm(false);
          }
        }}
        title="订单发货"
        size="md"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setShipOpen(false)} disabled={busy}>
              取消
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => {
                if (validateShip()) setShipConfirm(true);
              }}
            >
              下一步
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl bg-page px-3.5 py-3 text-xs leading-5 text-ink-muted">
            收货人：{o.receiver.name}（{o.receiver.phone}）
            <br />
            {o.receiver.province}
            {o.receiver.city}
            {o.receiver.district} {o.receiver.detail}
          </div>
          <Field label="快递公司" required error={shipErrors.company}>
            <input
              className={clsx("input", shipErrors.company && "border-danger")}
              maxLength={30}
              placeholder="如：顺丰速运 / 中通快递"
              value={shipCompany}
              onChange={(e) => setShipCompany(e.target.value)}
            />
          </Field>
          <Field label="运单号" required error={shipErrors.no} hint="仅支持字母、数字和连字符（-），最多 40 位">
            <input
              className={clsx("input", shipErrors.no && "border-danger")}
              maxLength={40}
              placeholder="如：SF1234567890"
              value={shipNo}
              onChange={(e) => setShipNo(e.target.value)}
            />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={shipConfirm}
        title="确认发货"
        description={
          <>
            请确认快递信息无误：
            <div className="mt-2 rounded-xl bg-page px-3 py-2 text-ink">
              <div>快递公司：{shipCompany.trim()}</div>
              <div>运单号：{shipNo.trim()}</div>
            </div>
            <div className="mt-2">提交后订单将变为「已发货」，用户可查看物流信息。</div>
          </>
        }
        confirmText="确认发货"
        loading={busy}
        onCancel={() => {
          if (!busy) setShipConfirm(false);
        }}
        onConfirm={() => void submitShip()}
      />

      {/* 通过退款弹层 */}
      <Modal
        open={approveOpen}
        onClose={() => {
          if (!busy) setApproveOpen(false);
        }}
        title="通过退款申请"
        size="md"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setApproveOpen(false)} disabled={busy}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void submitApprove()} disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />}
              确认通过退款
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <div className="rounded-xl bg-rose-50 px-3.5 py-3 text-xs leading-6 text-rose-700">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4" />
              通过后订单将变为「已退款」，操作不可撤销
            </div>
            <div className="mt-1 flex justify-between">
              <span>退款原因</span>
              <span className="max-w-[70%] text-right">{refund?.reason || "—"}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>退款金额</span>
              <span className="tabular-nums">{formatYuan(refund?.amount ?? o.paid_amount)}</span>
            </div>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-page px-3.5 py-3">
            <div>
              <div className="text-sm font-medium">回补库存</div>
              <div className="text-xs text-ink-muted">开启后退回的商品库存会恢复到对应 SKU，并记录库存流水</div>
            </div>
            <Switch checked={restock} onChange={setRestock} />
          </div>
          <p className="text-xs leading-5 text-ink-muted">
            说明：已发货订单的退款通过后不回补库存时，请自行确认货物退回情况。
          </p>
        </div>
      </Modal>

      {/* 拒绝退款弹层 */}
      <Modal
        open={rejectOpen}
        onClose={() => {
          if (!busy) setRejectOpen(false);
        }}
        title="拒绝退款申请"
        size="md"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setRejectOpen(false)} disabled={busy}>
              取消
            </button>
            <button type="button" className="btn-danger" onClick={() => void submitReject()} disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />}
              确认拒绝
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl bg-page px-3.5 py-3 text-xs leading-5 text-ink-muted">
            买家退款原因：<span className="text-ink">{refund?.reason || "—"}</span>
            <div className="mt-1">拒绝后订单状态保持不变，用户前台会看到拒绝原因。</div>
          </div>
          <Field label="拒绝原因" required error={rejectError} hint={`${rejectReason.trim().length}/200`}>
            <textarea
              className={clsx("input min-h-[96px]", rejectError && "border-danger")}
              maxLength={200}
              placeholder="请填写拒绝原因，将展示给用户"
              value={rejectReason}
              onChange={(e) => {
                setRejectReason(e.target.value);
                if (rejectError) setRejectError(null);
              }}
            />
          </Field>
        </div>
      </Modal>

      {/* 关闭订单弹层 */}
      <Modal
        open={closeOpen}
        onClose={() => {
          if (!busy) setCloseOpen(false);
        }}
        title="关闭订单"
        size="md"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setCloseOpen(false)} disabled={busy}>
              取消
            </button>
            <button type="button" className="btn-danger" onClick={() => void submitClose()} disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />}
              确认关闭
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl bg-page px-3.5 py-3 text-xs leading-5 text-ink-muted">
            仅待支付订单可关闭；关闭后占用库存会回补，订单不可恢复。
          </div>
          <Field label="关闭原因" required error={closeError} hint={`${closeReason.trim().length}/200`}>
            <textarea
              className={clsx("input min-h-[96px]", closeError && "border-danger")}
              maxLength={200}
              placeholder="请填写关闭原因"
              value={closeReason}
              onChange={(e) => {
                setCloseReason(e.target.value);
                if (closeError) setCloseError(null);
              }}
            />
          </Field>
        </div>
      </Modal>

      {/* 完成订单确认 */}
      <ConfirmDialog
        open={completeOpen}
        title="完成订单"
        description="仅已发货订单可完成；完成后用户不可再申请退款。确定将订单标记为已完成吗？"
        confirmText="确认完成"
        loading={busy}
        onCancel={() => {
          if (!busy) setCompleteOpen(false);
        }}
        onConfirm={() => void submitComplete()}
      />
    </div>
  );
}
