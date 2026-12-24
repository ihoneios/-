import { api } from "@/api/http";
import type { CategoryAdmin, CharacterAdmin, IpAdmin, TagAdmin } from "@/types/admin";

export const adminCatalogApi = {
  categories: () => api.get<CategoryAdmin[]>("/admin/categories", { auth: "admin" }),
  createCategory: (payload: { name: string; parent_id?: number | null; sort_order?: number }) =>
    api.post<CategoryAdmin>("/admin/categories", payload, { auth: "admin" }),
  updateCategory: (
    id: number,
    payload: { name?: string; parent_id?: number | null; sort_order?: number; is_active?: boolean },
  ) => api.patch<CategoryAdmin>(`/admin/categories/${id}`, payload, { auth: "admin" }),
  deleteCategory: (id: number) => api.delete<void>(`/admin/categories/${id}`, { auth: "admin" }),

  ips: (keyword?: string) =>
    api.get<IpAdmin[]>("/admin/ips", { query: { keyword }, auth: "admin" }),
  createIp: (payload: {
    name: string;
    cover_url?: string | null;
    description?: string | null;
    sort_order?: number;
  }) => api.post<IpAdmin>("/admin/ips", payload, { auth: "admin" }),
  updateIp: (
    id: number,
    payload: {
      name?: string;
      cover_url?: string | null;
      description?: string | null;
      sort_order?: number;
      is_active?: boolean;
    },
  ) => api.patch<IpAdmin>(`/admin/ips/${id}`, payload, { auth: "admin" }),
  deleteIp: (id: number) => api.delete<void>(`/admin/ips/${id}`, { auth: "admin" }),

  createCharacter: (payload: { ip_id: number; name: string; sort_order?: number }) =>
    api.post<CharacterAdmin>("/admin/characters", payload, { auth: "admin" }),
  updateCharacter: (id: number, payload: { name?: string; sort_order?: number; is_active?: boolean }) =>
    api.patch<CharacterAdmin>(`/admin/characters/${id}`, payload, { auth: "admin" }),
  deleteCharacter: (id: number) => api.delete<void>(`/admin/characters/${id}`, { auth: "admin" }),

  tags: () => api.get<TagAdmin[]>("/admin/tags", { auth: "admin" }),
  createTag: (payload: { name: string }) => api.post<TagAdmin>("/admin/tags", payload, { auth: "admin" }),
  updateTag: (id: number, payload: { name: string }) =>
    api.patch<TagAdmin>(`/admin/tags/${id}`, payload, { auth: "admin" }),
  deleteTag: (id: number) => api.delete<void>(`/admin/tags/${id}`, { auth: "admin" }),
};
