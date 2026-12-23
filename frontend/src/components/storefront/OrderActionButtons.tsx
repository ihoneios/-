import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "@/api/http";
import { orderApi } from "@/api/orders";
import { ConfirmDialog, Modal } from "@/components/ui";
import { toast } from "@/stores/toast";
import type { OrderDetail, UserOrderAction } from "@/types";

export function OrderActionButtons({
  orderNo,
  actions,
  onUpdated,
  className = "",
  size = "md",
}: {
  orderNo: string;
  actions: UserOrderAction[];
  onUpdated: (order?: OrderDetail) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<null | "cancel" | "receipt" | "refund">(null);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);

  const btnCls = size === "sm" ? "btn text-xs min-h-[34px] px-4" : "btn text-sm min-h-[40px] px-5";

  const run = async (fn: () => Promise<OrderDetail>, successMsg: string) => {
    setLoading(true);
    try {
      const updated = await fn();
      setDialog(null);
      setReason("");
      setReasonError(null);
      toast.success(successMsg);
      onUpdated(updated);
    } catch (e) {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === "ORDER_EXPIRED") {
        toast.error("订单已超时关闭");
        setDialog(null);
        onUpdated();
      } else if (err?.code === "ORDER_ALREADY_PAID") {
        toast.info("订单已支付");
        setDialog(null);
        onUpdated();
      } else {
        toast.error(err?.message || "操作失败，请稍后重试");
        if (err?.code === "ORDER_STATUS_NOT_ALLOWED" || err?.code === "REFUND_ALREADY_REQUESTED" || err?.code === "REFUND_NOT_ALLOWED") {
          setDialog(null);
          onUpdated();
        }
      }
    } finally {
      setLoading(false);
    }
  };

  if (actions.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {actions.includes("cancel") && (
        <button
          type="button"
          className={`${btnCls} border border-line bg-white text-ink hover:bg-page`}
          onClick={() => {
            setReason("");
            setDialog("cancel");
          }}
        >
          取消订单
        </button>
      )}
      {actions.includes("apply_refund") && (
        <button
          type="button"
          className={`${btnCls} border border-brand bg-white text-brand hover:bg-brand-soft`}
          onClick={() => {
            setReason("");
            setReasonError(null);
            setDialog("refund");
          }}
        >
          申请退款
        </button>
      )}
      {actions.includes("confirm_receipt") && (
        <button type="button" className={`${btnCls} btn-primary`} onClick={() => setDialog("receipt")}>
          确认收货
        </button>
      )}
      {actions.includes("pay") && (
        <button type="button" className={`${btnCls} btn-primary`} onClick={() => navigate(`/pay/${orderNo}`)}>
          去支付
        </button>
      )}

      <ConfirmDialog
        open={dialog === "cancel"}
        title="取消订单"
        description={
          <div className="space-y-3">
            <p>取消后订单将关闭，占用的库存会立即释放。确定取消该订单吗？</p>
            <textarea
              className="input min-h-[72px]"
              placeholder="取消原因（选填，最多 200 字）"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        }
        confirmText="确认取消"
        danger
        loading={loading}
        onCancel={() => setDialog(null)}
        onConfirm={() => run(() => orderApi.cancel(orderNo, reason.trim() || undefined), "订单已取消")}
      />

      <ConfirmDialog
        open={dialog === "receipt"}
        title="确认收货"
        description="请确认已收到商品且无误。确认后订单将完成，无法再申请退款。"
        confirmText="确认收货"
        loading={loading}
        onCancel={() => setDialog(null)}
        onConfirm={() => run(() => orderApi.confirmReceipt(orderNo), "已确认收货")}
      />

      <Modal
        open={dialog === "refund"}
        onClose={() => setDialog(null)}
        title="申请退款"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setDialog(null)} disabled={loading}>
              再想想
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={loading}
              onClick={() => {
                const trimmed = reason.trim();
                if (!trimmed) {
                  setReasonError("请填写退款原因");
                  return;
                }
                if (trimmed.length > 200) {
                  setReasonError("退款原因最多 200 字");
                  return;
                }
                void run(() => orderApi.refund(orderNo, trimmed), "退款申请已提交，等待商家审核");
              }}
            >
              提交申请
            </button>
          </>
        }
      >
        <p className="mb-2 text-sm text-ink-muted">仅待发货订单可申请退款，提交后由商家审核。请填写退款原因（1–200 字）：</p>
        <textarea
          className="input min-h-[96px]"
          placeholder="例如：不想等了 / 拍错了规格"
          maxLength={200}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setReasonError(null);
          }}
        />
        <div className="mt-1 flex justify-between text-xs">
          <span className="text-danger">{reasonError || ""}</span>
          <span className="text-ink-muted">{reason.length}/200</span>
        </div>
      </Modal>
    </div>
  );
}
