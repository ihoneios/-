import { api } from "@/api/http";
import type { AdminOrderDetail, AdminOrderList, InventoryLogItem, Paginated } from "@/types/admin";

export interface AdminOrderQuery {
  keyword?: string;
  status?: string;
  refund_status?: string;
  user_id?: number | null;
  product_keyword?: string;
  created_from?: string;
  created_to?: string;
  page?: number;
  page_size?: number;
}

export interface InventoryLogQuery {
  sku_id?: number | null;
  product_id?: number | null;
  order_no?: string;
  type?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}

export const adminOrderApi = {
  list: (params: AdminOrderQuery = {}) =>
    api.get<AdminOrderList>("/admin/orders", { query: { ...params }, auth: "admin" }),
  get: (orderNo: string) => api.get<AdminOrderDetail>(`/admin/orders/${orderNo}`, { auth: "admin" }),
  ship: (orderNo: string, payload: { tracking_company: string; tracking_no: string }) =>
    api.post<AdminOrderDetail>(`/admin/orders/${orderNo}/ship`, payload, { auth: "admin" }),
  approveRefund: (orderNo: string, restock: boolean) =>
    api.post<AdminOrderDetail>(`/admin/orders/${orderNo}/refund/approve`, { restock }, { auth: "admin" }),
  rejectRefund: (orderNo: string, reason: string) =>
    api.post<AdminOrderDetail>(`/admin/orders/${orderNo}/refund/reject`, { reason }, { auth: "admin" }),
  close: (orderNo: string, reason: string) =>
    api.post<AdminOrderDetail>(`/admin/orders/${orderNo}/close`, { reason }, { auth: "admin" }),
  complete: (orderNo: string) =>
    api.post<AdminOrderDetail>(`/admin/orders/${orderNo}/complete`, undefined, { auth: "admin" }),
  updateNote: (orderNo: string, admin_note: string | null) =>
    api.patch<AdminOrderDetail>(`/admin/orders/${orderNo}/note`, { admin_note }, { auth: "admin" }),
  inventoryLogs: (params: InventoryLogQuery = {}) =>
    api.get<Paginated<InventoryLogItem>>("/admin/inventory-logs", { query: { ...params }, auth: "admin" }),
};
