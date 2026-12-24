import { api } from "@/api/http";
import type {
  AdminOrderDetail,
  AdminOrderListOut,
  AdminOrderQuery,
  InventoryLogItem,
  InventoryLogQuery,
  Page,
} from "@/types";

export const adminOrderApi = {
  list: (params: AdminOrderQuery = {}) =>
    api.get<AdminOrderListOut>("/admin/orders", { query: { ...params }, auth: "admin" }),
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
    api.get<Page<InventoryLogItem>>("/admin/inventory-logs", { query: { ...params }, auth: "admin" }),
};
