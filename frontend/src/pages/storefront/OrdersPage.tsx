import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, Package } from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { orderApi } from "@/api/orders";
import { ConfirmDialog, ErrorBlock, ImageWithFallback, Modal, Skeleton, Spinner } from "@/components/ui";
import { ORDER_STATUS_LABEL } from "@/lib/constants";
import { formatYuan } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { toast } from "@/stores/toast";
import type { OrderListItem, OrderStatus, RefundStatus, UserOrderAction } from "@/types";

const TABS = [
  { k: "all", label: "全部" },
  { k: "pending_payment", label: "待付款" },
  { k: "paid", label: "待发货" },
  { k: "shipped", label: "待收货" },
  { k: "completed", label: "已完成" },
  { k: "closed", label: "已取消" },
] as const;
type TabKey = (typeof TABS)[number]["k"];
const TAB_KEYS = new Set<string>(TABS.map((t) => t.k));
const ORDER_PAGE_SIZE = 10;

interface OrderCounts {
  all: number;
  pending_payment: number;
  paid: number;
  shipped: number;
  completed: number;
  closed: number;
}

async function fetchCounts(): Promise<OrderCounts> {
  const keys = ["all", "pending_payment", "paid", "shipped", "completed", "closed"] as const;
  const res = await Promise.all(keys.map((status) => orderApi.list({ status, page: 1, page_size: 1 })));
  const out = {} as OrderCounts;
  keys.forEach((k, i) => {
    out[k] = res[i].total;
  });
  return out;
}

const STATUS_CLASS: Record<OrderStatus, string> = {
  pending_payment: "st-pending",
  paid: "st-paid",
  shipped: "st-shipped",
  completed: "st-completed",
  cancelled: "st-cancelled",
  refunded: "st-refunded",
};

function RefundTag({ status }: { status: RefundStatus }) {
  if (status === "requested") return <span className="tag tag-danger">退款申请中</span>;
  if (status === "rejected") return <span className="tag tag-muted">退款被拒</span>;
  if (status === "completed") return <span className="tag tag-pink">已退款</span>;
  return null;
}

type ConfirmKind = "cancel" | "confirm_receipt";
interface PendingConfirm {
  kind: ConfirmKind;
  orderNo: string;
}
interface RefundTarget {
  orderNo: string;
  amount: number;
}

export function OrdersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawStatus = searchParams.get("status") || "all";
  const tab: TabKey = TAB_KEYS.has(rawStatus) ? (rawStatus as TabKey) : "all";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [refundTarget, setRefundTarget] = useState<RefundTarget | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refundError, setRefundError] = useState<string | null>(null);

  const countsQuery = useQuery({
    queryKey: ["orders", "counts"],
    queryFn: fetchCounts,
    staleTime: 15_000,
  });
  const counts: OrderCounts = countsQuery.data ?? {
    all: 0,
    pending_payment: 0,
    paid: 0,
    shipped: 0,
    completed: 0,
    closed: 0,
  };

  const listQuery = useQuery({
    queryKey: ["orders", "list", tab, page],
    queryFn: () => orderApi.list({ status: tab, page, page_size: ORDER_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  });

  const setTab = (k: TabKey) => {
    const next = new URLSearchParams(searchParams);
    if (k === "all") next.delete("status");
    else next.set("status", k);
    next.delete("page");
    setSearchParams(next);
  };
  const setPage = (n: number) => {
    const next = new URLSearchParams(searchParams);
    if (n <= 1) next.delete("page");
    else next.set("page", String(n));
    setSearchParams(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const refreshOrders = () => {
    void queryClient.invalidateQueries({ queryKey: ["orders"] });
  };

  const actionMutation = useMutation({
    mutationFn: async (vars: { kind: "cancel" | "confirm_receipt" | "refund"; orderNo: string; reason?: string }) => {
      if (vars.kind === "cancel") return orderApi.cancel(vars.orderNo);
      if (vars.kind === "confirm_receipt") return orderApi.confirmReceipt(vars.orderNo);
      return orderApi.refund(vars.orderNo, vars.reason || "");
    },
    onSuccess: (_data, vars) => {
      if (vars.kind === "cancel") toast.success("订单已取消，库存已回补");
      else if (vars.kind === "confirm_receipt") toast.success("已确认收货，感谢支持");
      else {
        toast.success("退款申请已提交，等待运营审核");
        setRefundTarget(null);
        setRefundReason("");
        setRefundError(null);
      }
      setPendingConfirm(null);
      refreshOrders();
      void queryClient.invalidateQueries({ queryKey: ["order", vars.orderNo] });
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
    onError: (e) => {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === "ORDER_EXPIRED") {
        toast.error("订单已超时关闭");
        setPendingConfirm(null);
        refreshOrders();
      } else if (err?.code === "ORDER_ALREADY_PAID") {
        toast.info("订单已支付");
        setPendingConfirm(null);
        refreshOrders();
      } else {
        toast.error(err?.message || "操作失败，请稍后重试");
        if (
          err &&
          ["ORDER_STATUS_NOT_ALLOWED", "ORDER_NOT_FOUND", "REFUND_ALREADY_REQUESTED", "REFUND_NOT_ALLOWED"].includes(
            err.code,
          )
        ) {
          setPendingConfirm(null);
          refreshOrders();
        }
        if (err?.code === "VALIDATION_ERROR") {
          const fe = Array.isArray(err.details)
            ? (err.details as { field?: string; msg?: string }[])
            : [];
          const reasonErr = fe.find((x) => x.field === "reason");
          if (reasonErr?.msg) setRefundError(reasonErr.msg);
        }
      }
    },
  });

  const askCancel = (order: OrderListItem) => setPendingConfirm({ kind: "cancel", orderNo: order.order_no });
  const askConfirmReceipt = (order: OrderListItem) =>
    setPendingConfirm({ kind: "confirm_receipt", orderNo: order.order_no });

  const openRefundModal = (order: OrderListItem) => {
    setRefundReason("");
    setRefundError(null);
    setRefundTarget({
      orderNo: order.order_no,
      amount: order.paid_amount > 0 ? order.paid_amount : order.payable_amount,
    });
  };

  const submitRefund = () => {
    if (!refundTarget) return;
    const reason = refundReason.trim();
    if (!reason) {
      setRefundError("请填写退款原因");
      return;
    }
    if (reason.length > 200) {
      setRefundError("退款原因最多 200 字");
      return;
    }
    if (actionMutation.isPending) return;
    actionMutation.mutate({ kind: "refund", orderNo: refundTarget.orderNo, reason });
  };

  const renderActions = (order: OrderListItem) => {
    const actions: UserOrderAction[] = order.allowed_actions ?? [];
    const detailBtn = (
      <button
        key="detail"
        type="button"
        className="btn btn-outline btn-sm"
        onClick={(e) => {
          e.stopPropagation();
          navigate(`/orders/${order.order_no}`);
        }}
      >
        查看详情
      </button>
    );
    if (order.refund_status === "requested") {
      return (
        <>
          {detailBtn}
          <span className="tag tag-danger" style={{ alignSelf: "center" }}>
            退款审核中
          </span>
        </>
      );
    }
    const btns: React.ReactNode[] = [detailBtn];
    if (order.status === "pending_payment") {
      if (actions.includes("cancel")) {
        btns.push(
          <button
            key="cancel"
            type="button"
            className="btn btn-outline btn-sm"
            onClick={(e) => {
              e.stopPropagation();
              askCancel(order);
            }}
          >
            取消订单
          </button>,
        );
      }
      if (actions.includes("pay")) {
        btns.push(
          <button
            key="pay"
            type="button"
            className="btn btn-primary btn-sm"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/pay/${order.order_no}`);
            }}
          >
            去支付
          </button>,
        );
      }
    } else if (order.status === "paid") {
      if (actions.includes("apply_refund")) {
        btns.push(
          <button
            key="refund"
            type="button"
            className="btn btn-outline btn-sm"
            onClick={(e) => {
              e.stopPropagation();
              openRefundModal(order);
            }}
          >
            {order.refund_status === "rejected" ? "再次申请退款" : "申请退款"}
          </button>,
        );
      }
    } else if (order.status === "shipped") {
      if (actions.includes("confirm_receipt")) {
        btns.push(
          <button
            key="receipt"
            type="button"
            className="btn btn-primary btn-sm"
            onClick={(e) => {
              e.stopPropagation();
              askConfirmReceipt(order);
            }}
          >
            确认收货
          </button>,
        );
      }
    }
    return btns;
  };

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / ORDER_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  return (
    <div className="container">
      <div className="crumb">
        <a href="/account">我的</a>
        <span aria-hidden="true">/</span>
        <span>我的订单</span>
      </div>
      <div className="page-head" style={{ paddingTop: 0 }}>
        <h1>我的订单</h1>
        <p>待付款 / 待发货 / 待收货 / 已完成 / 已取消 · 已退款订单归入「已取消」并带已退款标签</p>
      </div>

      <div className="order-tabs" role="tablist" aria-label="订单状态筛选">
        {TABS.map((t) => (
          <button
            key={t.k}
            type="button"
            role="tab"
            aria-selected={tab === t.k}
            className={clsx(tab === t.k && "active")}
            onClick={() => setTab(t.k)}
          >
            {t.label}
            <span className="cnt">{counts[t.k]}</span>
          </button>
        ))}
      </div>

      {listQuery.isLoading ? (
        <div>
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="mb-4 h-[190px] w-full rounded-[18px]" />
          ))}
        </div>
      ) : listQuery.isError ? (
        <ErrorBlock message="订单列表加载失败，请稍后重试" onRetry={() => void listQuery.refetch()} />
      ) : items.length === 0 ? (
        <div className="empty">
          <div className="e-ico">
            <Package size={34} />
          </div>
          <b>这里还没有订单</b>
          <p>{tab === "all" ? "去周边商城看看有什么喜欢的吧" : "当前状态下暂无订单"}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/products")}>
            去逛逛
          </button>
        </div>
      ) : (
        <>
          {items.map((order) => {
            const closed = order.status === "cancelled" || order.status === "refunded";
            const amount =
              order.status === "pending_payment" || order.status === "cancelled"
                ? order.payable_amount
                : order.paid_amount || order.payable_amount;
            return (
              <div className="order-card" key={order.order_no}>
                <div className="order-head">
                  <div className="no">
                    订单号 {order.order_no} <span>· {formatDateTime(order.created_at)}</span>
                  </div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <RefundTag status={order.refund_status} />
                    <span className={clsx("status-badge", STATUS_CLASS[order.status])}>
                      {ORDER_STATUS_LABEL[order.status]}
                    </span>
                  </div>
                </div>
                <div className="order-body">
                  {order.items_preview.map((it, idx) => (
                    <div
                      className="order-item-row"
                      key={`${order.order_no}-${idx}`}
                      onClick={() => navigate(`/orders/${order.order_no}`)}
                    >
                      <ImageWithFallback src={it.image_url} alt={`${it.title} 占位图`} className="h-full w-full" />
                      <div className="oi-main">
                        <div className="oi-title">{it.title}</div>
                        <div className="oi-spec">{it.specs_text}</div>
                      </div>
                      <div className="oi-right">× {it.quantity}</div>
                    </div>
                  ))}
                </div>
                <div className="order-foot">
                  <div className="of-total">
                    共 {order.item_count} 件 · {closed ? "订单金额" : "实付"} <b>{formatYuan(amount)}</b>
                  </div>
                  <div className="of-actions">{renderActions(order)}</div>
                </div>
              </div>
            );
          })}
          {total > ORDER_PAGE_SIZE && (
            <div className="pagination">
              <button type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>
                上一页
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  className={currentPage === n ? "active" : undefined}
                  aria-current={currentPage === n ? "page" : undefined}
                  onClick={() => setPage(n)}
                >
                  {n}
                </button>
              ))}
              <button type="button" disabled={currentPage >= totalPages} onClick={() => setPage(currentPage + 1)}>
                下一页
              </button>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingConfirm?.kind === "cancel"}
        title="取消订单"
        description="取消后订单将关闭并回补占用库存，确定取消该订单吗？"
        confirmText="取消订单"
        danger
        loading={actionMutation.isPending}
        onConfirm={() => {
          if (pendingConfirm) actionMutation.mutate({ kind: "cancel", orderNo: pendingConfirm.orderNo });
        }}
        onCancel={() => {
          if (!actionMutation.isPending) setPendingConfirm(null);
        }}
      />

      <ConfirmDialog
        open={pendingConfirm?.kind === "confirm_receipt"}
        title="确认收货"
        description="确认已经收到商品并检查无误吗？确认后订单将变为「已完成」。"
        confirmText="确认收货"
        loading={actionMutation.isPending}
        onConfirm={() => {
          if (pendingConfirm) actionMutation.mutate({ kind: "confirm_receipt", orderNo: pendingConfirm.orderNo });
        }}
        onCancel={() => {
          if (!actionMutation.isPending) setPendingConfirm(null);
        }}
      />

      <Modal
        open={!!refundTarget}
        onClose={() => {
          if (!actionMutation.isPending) setRefundTarget(null);
        }}
        title="申请退款"
        footer={
          <>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={actionMutation.isPending}
              onClick={() => setRefundTarget(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={actionMutation.isPending}
              onClick={submitRefund}
            >
              {actionMutation.isPending ? <Spinner className="h-4 w-4" /> : "提交申请"}
            </button>
          </>
        }
      >
        <p style={{ fontSize: 13, color: "var(--ink2)", lineHeight: 1.7, marginBottom: 12 }}>
          订单 {refundTarget?.orderNo}，退款金额{" "}
          <b style={{ color: "#E02D5B" }}>{formatYuan(refundTarget?.amount ?? 0)}</b>
          。仅未发货订单可申请在线退款，提交后由运营审核。
        </p>
        <label
          htmlFor="refundReason"
          style={{
            display: "block",
            fontSize: 12.5,
            fontWeight: 600,
            color: "var(--ink2)",
            marginBottom: 5,
          }}
        >
          退款原因（必填，最多 200 字）
        </label>
        <textarea
          id="refundReason"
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
