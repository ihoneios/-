import { create } from "zustand";

/** 游客本地购物车条目（结构与服务端 CartItemView 对齐，便于登录后合并） */
export interface GuestCartItem {
  sku_id: number;
  product_id: number;
  title: string;
  cover_url: string;
  specs_text: string;
  price: number;
  stock: number;
  unlimited_stock: boolean;
  sale_mode: "in_stock" | "presale";
  presale_end_at: string | null;
  estimated_ship_at: string | null;
  quantity: number;
  added_at: string;
}

const STORAGE_KEY = "acg_guest_cart";

function load(): GuestCartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (it): it is GuestCartItem =>
        it && typeof it === "object" && typeof it.sku_id === "number" && typeof it.quantity === "number",
    );
  } catch {
    return [];
  }
}

function persist(items: GuestCartItem[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // 忽略存储异常
  }
}

export function guestMaxQuantity(item: Pick<GuestCartItem, "stock" | "unlimited_stock">): number {
  if (item.unlimited_stock) return 99;
  return Math.max(0, Math.min(99, item.stock));
}

interface GuestCartState {
  items: GuestCartItem[];
  addItem: (
    item: Omit<GuestCartItem, "quantity" | "added_at">,
    quantity: number,
  ) => { ok: boolean; message?: string };
  updateQuantity: (skuId: number, quantity: number) => { ok: boolean; message?: string };
  removeItem: (skuId: number) => void;
  clear: () => void;
}

export const useGuestCartStore = create<GuestCartState>((set, get) => ({
  items: load(),
  addItem: (item, quantity) => {
    const items = get().items;
    const existing = items.find((it) => it.sku_id === item.sku_id);
    const nextQty = (existing?.quantity ?? 0) + quantity;
    if (nextQty > 99) return { ok: false, message: "单件商品最多购买 99 件" };
    const max = guestMaxQuantity(item);
    if (max <= 0) return { ok: false, message: "该规格已售罄" };
    if (nextQty > max) return { ok: false, message: `库存不足，最多可购买 ${max} 件` };
    let next: GuestCartItem[];
    if (existing) {
      next = items.map((it) =>
        it.sku_id === item.sku_id
          ? { ...it, ...item, quantity: nextQty, added_at: new Date().toISOString() }
          : it,
      );
    } else {
      next = [{ ...item, quantity, added_at: new Date().toISOString() }, ...items];
    }
    persist(next);
    set({ items: next });
    return { ok: true };
  },
  updateQuantity: (skuId, quantity) => {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return { ok: false, message: "数量需为 1–99 的整数" };
    }
    const items = get().items;
    const target = items.find((it) => it.sku_id === skuId);
    if (!target) return { ok: false, message: "商品已不在购物车中" };
    const max = guestMaxQuantity(target);
    if (quantity > max) return { ok: false, message: `库存不足，最多可购买 ${max} 件` };
    const next = items.map((it) => (it.sku_id === skuId ? { ...it, quantity } : it));
    persist(next);
    set({ items: next });
    return { ok: true };
  },
  removeItem: (skuId) => {
    const next = get().items.filter((it) => it.sku_id !== skuId);
    persist(next);
    set({ items: next });
  },
  clear: () => {
    persist([]);
    set({ items: [] });
  },
}));

/** 非组件环境读取游客购物车 */
export function readGuestCart(): GuestCartItem[] {
  return useGuestCartStore.getState().items;
}

export function clearGuestCart(): void {
  useGuestCartStore.getState().clear();
}
