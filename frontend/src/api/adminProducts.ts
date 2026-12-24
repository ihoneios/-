import { api } from "@/api/http";
import type {
  AdminProductDetail,
  AdminProductListItem,
  AdminProductQuery,
  Page,
  ProductUpsertInput,
  SkuPublic,
} from "@/types";

export const adminProductApi = {
  list: (params: AdminProductQuery = {}) =>
    api.get<Page<AdminProductListItem>>("/admin/products", { query: { ...params }, auth: "admin" }),
  get: (id: number | string) => api.get<AdminProductDetail>(`/admin/products/${id}`, { auth: "admin" }),
  create: (payload: ProductUpsertInput) =>
    api.post<AdminProductDetail>("/admin/products", payload, { auth: "admin" }),
  update: (id: number | string, payload: ProductUpsertInput) =>
    api.put<AdminProductDetail>(`/admin/products/${id}`, payload, { auth: "admin" }),
  updateStatus: (id: number | string, status: "on_sale" | "off_sale") =>
    api.patch<AdminProductDetail>(`/admin/products/${id}/status`, { status }, { auth: "admin" }),
  remove: (id: number | string) => api.delete<void>(`/admin/products/${id}`, { auth: "admin" }),
  adjustStock: (
    skuId: number,
    payload: { stock?: number; unlimited_stock?: boolean; note?: string },
  ) => api.patch<SkuPublic>(`/admin/skus/${skuId}/stock`, payload, { auth: "admin" }),
};
