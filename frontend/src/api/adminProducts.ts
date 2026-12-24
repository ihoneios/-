import { api } from "@/api/http";
import type { AdminProductDetail, AdminProductListItem, Paginated, ProductUpsertPayload, SkuAdmin } from "@/types/admin";

export interface AdminProductQuery {
  keyword?: string;
  status?: string;
  category_id?: number | null;
  ip_id?: number | null;
  product_type?: string;
  sale_mode?: string;
  stock_warning?: boolean;
  page?: number;
  page_size?: number;
}

export const adminProductApi = {
  list: (params: AdminProductQuery = {}) =>
    api.get<Paginated<AdminProductListItem>>("/admin/products", { query: { ...params }, auth: "admin" }),
  get: (id: number | string) => api.get<AdminProductDetail>(`/admin/products/${id}`, { auth: "admin" }),
  create: (payload: ProductUpsertPayload) =>
    api.post<AdminProductDetail>("/admin/products", payload, { auth: "admin" }),
  update: (id: number | string, payload: ProductUpsertPayload) =>
    api.put<AdminProductDetail>(`/admin/products/${id}`, payload, { auth: "admin" }),
  updateStatus: (id: number | string, status: "on_sale" | "off_sale") =>
    api.patch<AdminProductDetail>(`/admin/products/${id}/status`, { status }, { auth: "admin" }),
  remove: (id: number | string) => api.delete<void>(`/admin/products/${id}`, { auth: "admin" }),
  adjustStock: (
    skuId: number,
    payload: { stock?: number; unlimited_stock?: boolean; note?: string },
  ) => api.patch<SkuAdmin>(`/admin/skus/${skuId}/stock`, payload, { auth: "admin" }),
};
