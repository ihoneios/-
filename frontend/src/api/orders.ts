import { api } from "@/api/http";
import type { OrderDetail, OrderListItem, OrderPreview, Paginated } from "@/types";

export interface BuyNowItem {
  sku_id: number;
  quantity: number;
}

export interface OrderPreviewPayload {
  address_id?: number | null;
  cart_item_ids?: number[];
  buy_now_items?: BuyNowItem[];
  buyer_note?: string | null;
}

export interface OrderCreatePayload extends OrderPreviewPayload {
  address_id: number;
  client_token: string;
}

export const orderApi = {
  preview: (payload: OrderPreviewPayload) =>
    api.post<OrderPreview>("/orders/preview", payload, { auth: "user" }),
  create: (payload: OrderCreatePayload) => api.post<OrderDetail>("/orders", payload, { auth: "user" }),
  list: (params: { status?: string; page?: number; page_size?: number }) =>
    api.get<Paginated<OrderListItem>>("/orders", { query: { ...params }, auth: "user" }),
  get: (orderNo: string) => api.get<OrderDetail>(`/orders/${orderNo}`, { auth: "user" }),
  pay: (orderNo: string) => api.post<OrderDetail>(`/orders/${orderNo}/pay`, undefined, { auth: "user" }),
  cancel: (orderNo: string, reason?: string) =>
    api.post<OrderDetail>(`/orders/${orderNo}/cancel`, { reason: reason || undefined }, { auth: "user" }),
  confirmReceipt: (orderNo: string) =>
    api.post<OrderDetail>(`/orders/${orderNo}/confirm-receipt`, undefined, { auth: "user" }),
  refund: (orderNo: string, reason: string) =>
    api.post<OrderDetail>(`/orders/${orderNo}/refund`, { reason }, { auth: "user" }),
};
