import { api } from "@/api/http";
import type { CategoryAdmin, CategoryInput } from "@/types";

export const adminCatalogApi = {
  categories: () => api.get<CategoryAdmin[]>("/admin/categories", { auth: "admin" }),
  createCategory: (payload: CategoryInput & { name: string }) =>
    api.post<CategoryAdmin>("/admin/categories", payload, { auth: "admin" }),
  updateCategory: (id: number, payload: CategoryInput) =>
    api.patch<CategoryAdmin>(`/admin/categories/${id}`, payload, { auth: "admin" }),
  deleteCategory: (id: number) => api.delete<void>(`/admin/categories/${id}`, { auth: "admin" }),
};
