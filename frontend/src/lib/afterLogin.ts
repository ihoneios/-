import type { QueryClient } from "@tanstack/react-query";
import { cartApi } from "@/api/cart";
import { clearGuestCart, readGuestCart } from "@/stores/guestCart";
import { toast } from "@/stores/toast";

/** 登录 / 注册成功后合并本地游客购物车 */
export async function mergeGuestCart(queryClient: QueryClient): Promise<void> {
  const guestItems = readGuestCart();
  if (guestItems.length === 0) return;
  try {
    const res = await cartApi.merge(guestItems.map((it) => ({ sku_id: it.sku_id, quantity: it.quantity })));
    clearGuestCart();
    await queryClient.invalidateQueries({ queryKey: ["cart"] });
    if (res.merged > 0) {
      toast.success(`已把 ${res.merged} 件本地购物车商品合并到账号`);
    }
    if (res.skipped.length > 0) {
      toast.info(`${res.skipped.length} 件商品已失效，未加入购物车`);
    }
  } catch {
    // 合并失败时保留本地购物车，待用户下次登录再合并
  }
}
