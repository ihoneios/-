import { useEffect, useState, type ReactNode } from "react";
import { PictureOutlined } from "@ant-design/icons";
import { Tag } from "antd";
import { ApiError } from "@/api/http";
import { assetUrl } from "@/lib/asset";
import {
  ORDER_STATUS_LABEL,
  PRODUCT_STATUS_LABEL,
  REFUND_STATUS_LABEL,
  ROLE_LABEL,
} from "@/lib/constants";
import type {
  OrderStatus,
  ProductStatus,
  RefundStatus,
  SaleMode,
  UserStatus,
} from "@/types";

export const ORDER_STATUS_COLOR: Record<OrderStatus, string> = {
  pending_payment: "gold",
  paid: "blue",
  shipped: "cyan",
  completed: "green",
  cancelled: "default",
  refunded: "red",
};

export const ORDER_STATUS_HEX: Record<OrderStatus, string> = {
  pending_payment: "#faad14",
  paid: "#1677ff",
  shipped: "#13c2c2",
  completed: "#52c41a",
  cancelled: "#bfbfbf",
  refunded: "#ff4d4f",
};

export function AdminPageHead({
  title,
  sub,
  extra,
  back,
}: {
  title: string;
  sub?: ReactNode;
  extra?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="adm-page-head">
      <div style={{ minWidth: 0 }}>
        {back}
        <h1>{title}</h1>
        {sub ? <div className="adm-page-sub">{sub}</div> : null}
      </div>
      {extra ? <div className="adm-page-head-extra">{extra}</div> : null}
    </div>
  );
}

export function OrderStatusTag({
  status,
  refundStatus,
}: {
  status: OrderStatus;
  refundStatus?: RefundStatus;
}) {
  if (status === "paid" && refundStatus === "requested") {
    return <Tag color="red">退款申请中</Tag>;
  }
  return <Tag color={ORDER_STATUS_COLOR[status]}>{ORDER_STATUS_LABEL[status]}</Tag>;
}

export function RefundTag({ status }: { status: RefundStatus }) {
  if (status === "requested") return <Tag color="red">待审核</Tag>;
  if (status === "rejected") return <Tag>已拒绝</Tag>;
  if (status === "completed") return <Tag color="green">已完成</Tag>;
  return null;
}

export function RefundListText({ status }: { status: RefundStatus }) {
  if (status === "none") return <span style={{ color: "rgba(0,0,0,.45)" }}>—</span>;
  if (status === "requested") return <span style={{ color: "#cf1322" }}>申请中</span>;
  if (status === "rejected") return <span>已拒绝</span>;
  return <span style={{ color: "#389e0d" }}>已完成</span>;
}

export function ProductStatusTag({ status }: { status: ProductStatus }) {
  const color = status === "on_sale" ? "green" : status === "off_sale" ? "default" : "gold";
  return <Tag color={color}>{PRODUCT_STATUS_LABEL[status]}</Tag>;
}

export function SaleModeTag({ mode, ended }: { mode: SaleMode; ended?: boolean }) {
  if (mode === "presale") {
    return (
      <>
        <Tag color="blue">预售</Tag>
        {ended ? <Tag color="red">已截单</Tag> : null}
      </>
    );
  }
  return <Tag color="green">现货</Tag>;
}

export function RoleTag({ role }: { role: "super_admin" | "operator" }) {
  return role === "super_admin" ? (
    <Tag color="purple">{ROLE_LABEL.super_admin}</Tag>
  ) : (
    <Tag color="cyan">{ROLE_LABEL.operator}</Tag>
  );
}

export function UserStatusText({ status }: { status: UserStatus }) {
  return status === "active" ? (
    <span style={{ color: "#389e0d", fontSize: 12.5, whiteSpace: "nowrap" }}>
      <i className="adm-dot adm-dot-green" />
      启用
    </span>
  ) : (
    <span style={{ color: "#cf1322", fontSize: 12.5, whiteSpace: "nowrap" }}>
      <i className="adm-dot adm-dot-red" />
      已禁用
    </span>
  );
}

export function RefundStatusText({ status }: { status: RefundStatus }) {
  return <span>{REFUND_STATUS_LABEL[status]}</span>;
}

/** 从 ApiError 取可展示文案；优先业务 message，其次校验 details 的第一条 */
export function errorText(err: unknown, fallback = "操作失败，请稍后重试"): string {
  if (err instanceof ApiError) {
    if (Array.isArray(err.details) && err.details.length > 0) {
      const first = err.details[0] as Record<string, unknown>;
      if (first && typeof first.msg === "string" && first.msg) return first.msg;
    }
    return err.message || fallback;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/** 从 ApiError 的 details 中提取 [{field,msg}] 并转为 field -> msg */
export function validationErrors(err: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  if (!(err instanceof ApiError) || !Array.isArray(err.details)) return map;
  for (const item of err.details) {
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const field = String(rec.field ?? rec.key ?? "");
      const msg = String(rec.msg ?? "");
      if (field && msg && !map[field]) map[field] = msg;
    }
  }
  return map;
}

/** 表单字段错误提示 */
export function FieldErr({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <div className="err-msg">{msg}</div>;
}

/** 后台缩略图（带加载失败占位） */
export function AdminThumb({
  src,
  alt = "",
  size = 44,
  radius = 6,
}: {
  src?: string | null;
  alt?: string;
  size?: number;
  radius?: number;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const resolved = assetUrl(src);
  return (
    <span
      className="adm-thumb"
      style={{ width: size, height: size, borderRadius: radius, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
    >
      {resolved && !failed ? (
        <img src={resolved} alt={alt} loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <PictureOutlined />
      )}
    </span>
  );
}

/** 列表空态描述 */
export function emptyText(title: string, hint?: string) {
  return (
    <div style={{ padding: "18px 0", lineHeight: 1.8 }}>
      <div style={{ fontSize: 14, color: "rgba(0,0,0,.65)" }}>{title}</div>
      {hint ? <div style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)" }}>{hint}</div> : null}
    </div>
  );
}
