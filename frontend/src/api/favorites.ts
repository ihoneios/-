import { api } from "@/api/http";
import type { FavoriteItem, FavoriteOut, Page } from "@/types";

export const favoriteApi = {
  list: (params: { page?: number; page_size?: number } = {}) =>
    api.get<Page<FavoriteItem>>("/favorites", { query: { ...params }, auth: "user" }),
  add: (productId: number) =>
    api.post<FavoriteOut>("/favorites", { product_id: productId }, { auth: "user" }),
  remove: (productId: number) => api.delete<void>(`/favorites/${productId}`, { auth: "user" }),
};
