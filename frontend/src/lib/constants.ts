import type {
  AdminOrderAction,
  AdminRole,
  InventoryLogType,
  OrderStatus,
  ProductStatus,
  RefundStatus,
  SaleMode,
  ProductType,
  UserOrderAction,
} from "@/types";

export const PRODUCT_TYPE_LABEL: Record<ProductType, string> = {
  doujin: "同人制品",
  official: "正版周边",
};
export const SALE_MODE_LABEL: Record<SaleMode, string> = {
  in_stock: "现货",
  presale: "预售",
};
export const PRODUCT_STATUS_LABEL: Record<ProductStatus, string> = {
  draft: "草稿",
  on_sale: "在售",
  off_sale: "已下架",
};
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: "待付款",
  paid: "待发货",
  shipped: "待收货",
  completed: "已完成",
  cancelled: "已取消",
  refunded: "已退款",
};
export const REFUND_STATUS_LABEL: Record<RefundStatus, string> = {
  none: "无退款",
  requested: "退款申请中",
  rejected: "退款被拒",
  completed: "已退款",
};
export const INVENTORY_TYPE_LABEL: Record<InventoryLogType, string> = {
  order_deduct: "下单占库",
  order_release: "关闭回补",
  refund_restock: "退款回补",
  admin_adjust: "后台调整",
};
export const ROLE_LABEL: Record<AdminRole, string> = {
  super_admin: "超级管理员",
  operator: "运营",
};
export const INVALID_REASON_LABEL: Record<string, string> = {
  off_sale: "商品已下架",
  sku_disabled: "规格已停用",
  sold_out: "商品已售罄",
  presale_ended: "预售已截单",
};
export const SKIPPED_REASON_LABEL: Record<string, string> = {
  not_found: "商品不存在",
  off_sale: "已下架",
  sku_disabled: "规格已停用",
  sold_out: "已售罄",
  presale_ended: "预售已截单",
  cart_full: "购物车已满",
  limit: "超出限购数量",
};
export const USER_ACTION_LABEL: Record<UserOrderAction, string> = {
  pay: "去支付",
  cancel: "取消订单",
  confirm_receipt: "确认收货",
  apply_refund: "申请退款",
};
export const ADMIN_ORDER_ACTION_LABEL: Record<AdminOrderAction, string> = {
  ship: "发货",
  approve_refund: "通过退款",
  reject_refund: "拒绝退款",
  close: "关闭订单",
  complete: "完成订单",
};

/** 订单状态徽标样式（Tailwind，前台后台共用） */
export const ORDER_STATUS_STYLE: Record<OrderStatus, string> = {
  pending_payment: "bg-amber-50 text-amber-700",
  paid: "bg-brand-soft text-brand-deep",
  shipped: "bg-teal-50 text-teal-700",
  completed: "bg-green-50 text-green-700",
  cancelled: "bg-gray-100 text-gray-500",
  refunded: "bg-red-50 text-red-700",
};
export const REFUND_STATUS_STYLE: Record<RefundStatus, string> = {
  none: "bg-gray-100 text-gray-500",
  requested: "bg-red-50 text-red-700",
  rejected: "bg-gray-100 text-gray-500",
  completed: "bg-pink-50 text-pink-700",
};
export const PRODUCT_STATUS_STYLE: Record<ProductStatus, string> = {
  draft: "bg-gray-100 text-gray-600",
  on_sale: "bg-green-50 text-green-700",
  off_sale: "bg-amber-50 text-amber-700",
};
export const INVENTORY_TYPE_STYLE: Record<InventoryLogType, string> = {
  order_deduct: "bg-blue-50 text-blue-700",
  order_release: "bg-gray-100 text-gray-600",
  refund_restock: "bg-red-50 text-red-700",
  admin_adjust: "bg-amber-50 text-amber-700",
};

/** 前台商品列表每页条数（UI/UX S02：8 条分页） */
export const PRODUCT_PAGE_SIZE = 8;
export const ADMIN_PAGE_SIZE = 15;
