import { useQuery } from "@tanstack/react-query";
import { cartApi } from "@/api/cart";
import { useAuthStore } from "@/stores/auth";
import { useGuestCartStore } from "@/stores/guestCart";

/** 购物车角标件数：登录用户取服务端 total_quantity，游客取本地合计 */
export function useCartCount(): number {
  const user = useAuthStore((s) => s.user);
  const guestItems = useGuestCartStore((s) => s.items);
  const { data } = useQuery({
    queryKey: ["cart"],
    queryFn: cartApi.get,
    enabled: !!user,
    staleTime: 15_000,
  });
  if (user) return data?.total_quantity ?? 0;
  return guestItems.reduce((sum, it) => sum + it.quantity, 0);
}
