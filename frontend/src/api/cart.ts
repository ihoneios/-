import { api } from "@/api/http";
import type { CartMergeOut, CartView } from "@/types";

export const cartApi = {
  get: () => api.get<CartView>("/cart", { auth: "user" }),
  add: (sku_id: number, quantity = 1) =>
    api.post<CartView>("/cart/items", { sku_id, quantity }, { auth: "user" }),
  update: (itemId: number, payload: { quantity?: number; selected?: boolean }) =>
    api.patch<CartView>(`/cart/items/${itemId}`, payload, { auth: "user" }),
  remove: (itemId: number) => api.delete<CartView>(`/cart/items/${itemId}`, { auth: "user" }),
  clearInvalid: () => api.delete<CartView>("/cart/invalid", { auth: "user" }),
  merge: (items: { sku_id: number; quantity: number }[]) =>
    api.post<CartMergeOut>("/cart/merge", { items }, { auth: "user" }),
};
