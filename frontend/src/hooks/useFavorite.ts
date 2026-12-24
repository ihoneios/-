import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "@/api/http";
import { favoriteApi } from "@/api/favorites";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

/** 当前登录用户的收藏商品 id 集合（游客返回空集合） */
export function useFavoriteIds(): Set<number> {
  const user = useAuthStore((s) => s.user);
  const { data } = useQuery({
    queryKey: ["favorite-ids"],
    queryFn: async () => {
      const page = await favoriteApi.list({ page: 1, page_size: 100 });
      return page.items.map((it) => it.product.id);
    },
    enabled: !!user,
    staleTime: 30_000,
  });
  return new Set(data ?? []);
}

/** 收藏 / 取消收藏：未登录跳登录页；成功后刷新收藏与商品相关缓存 */
export function useFavoriteToggle() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async ({ productId, next }: { productId: number; next: boolean }) => {
      if (next) await favoriteApi.add(productId);
      else await favoriteApi.remove(productId);
      return next;
    },
    onSuccess: (next) => {
      toast.success(next ? "已收藏" : "已取消收藏");
      void queryClient.invalidateQueries({ queryKey: ["favorite-ids"] });
      void queryClient.invalidateQueries({ queryKey: ["favorites"] });
      void queryClient.invalidateQueries({ queryKey: ["product"] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "操作失败，请稍后重试");
    },
  });

  const toggle = (productId: number, next: boolean) => {
    if (!user) {
      const back = `${location.pathname}${location.search}`;
      toast.info("请先登录后再收藏");
      navigate(`/login?redirect=${encodeURIComponent(back)}`);
      return;
    }
    if (mutation.isPending) return;
    mutation.mutate({ productId, next });
  };

  return { toggle, isPending: mutation.isPending };
}
