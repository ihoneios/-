import clsx from "clsx";
import type { ProductType, SaleMode, OrderStatus, RefundStatus } from "@/types";
import {
  ORDER_STATUS_LABEL,
  ORDER_STATUS_STYLE,
  PRODUCT_TYPE_LABEL,
  REFUND_STATUS_LABEL,
  REFUND_STATUS_STYLE,
  SALE_MODE_LABEL,
} from "@/lib/constants";

export function ProductTypeTag({ type, className }: { type: ProductType; className?: string }) {
  return (
    <span
      className={clsx(
        "chip",
        type === "doujin" ? "bg-brand-soft text-brand" : "bg-indigo-50 text-indigo-600",
        className,
      )}
    >
      {PRODUCT_TYPE_LABEL[type]}
    </span>
  );
}

export function SaleModeBadge({ mode, className }: { mode: SaleMode; className?: string }) {
  return (
    <span
      className={clsx(
        "chip",
        mode === "presale" ? "bg-accent/10 text-accent" : "bg-emerald-50 text-emerald-700",
        className,
      )}
    >
      {SALE_MODE_LABEL[mode]}
    </span>
  );
}

export function OrderStatusBadge({
  status,
  className,
  refundStatus,
}: {
  status: OrderStatus;
  className?: string;
  refundStatus?: RefundStatus;
}) {
  return (
    <span className={clsx("chip", ORDER_STATUS_STYLE[status], className)}>
      {ORDER_STATUS_LABEL[status]}
      {refundStatus === "requested" && status === "paid" ? " · 退款审核中" : ""}
      {refundStatus === "rejected" && status === "paid" ? " · 退款被拒" : ""}
    </span>
  );
}

export function RefundStatusBadge({ status }: { status: RefundStatus }) {
  if (status === "none") return null;
  return <span className={clsx("chip", REFUND_STATUS_STYLE[status])}>{REFUND_STATUS_LABEL[status]}</span>;
}
