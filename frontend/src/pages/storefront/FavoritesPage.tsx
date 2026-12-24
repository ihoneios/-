import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Heart, ShoppingCart } from "lucide-react";
import { ApiError } from "@/api/http";
import { cartApi } from "@/api/cart";
import { catalogApi } from "@/api/catalog";
import { favoriteApi } from "@/api/favorites";
import { ErrorBlock, ImageWithFallback, Skeleton, Spinner } from "@/components/ui";
import { useFavoriteToggle } from "@/hooks/useFavorite";
import { formatYuanNumber } from "@/lib/money";
import { formatDateTime, formatShortDateTime } from "@/lib/time";
import { toast } from "@/stores/toast";
import type { FavoriteItem, ProductCard, ProductDetail, SkuPublic } from "@/types";

const PAGE_SIZE = 10;

function pickDefaultSku(detail: ProductDetail): SkuPublic | undefined {
  const active = detail.skus.filter((s) => s.is_active !== false);
  const available = active.find((s) => s.available);
  return available ?? active[0];
}

function StatusTag({ item }: { item: FavoriteItem }) {
  const p = item.product;
  if (item.state === "off_sale") return <span className="tag tag-muted">已下架</span>;
  if (item.state === "presale_ended") return <span className="tag tag-muted">已截单</span>;
  if (item.state === "sold_out") return <span className="tag tag-muted">已售罄</span>;
  if (p.sale_mode === "presale") return <span className="tag tag-presale">预售中</span>;
  return <span className="tag tag-green">在售</span>;
}

export function FavoritesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const { toggle: toggleFavorite, isPending: removePending } = useFavoriteToggle();
  const [addingId, setAddingId] = useState<number | null>(null);

  const listQuery = useQuery({
    queryKey: ["favorites", "list", page],
    queryFn: () => favoriteApi.list({ page, page_size: PAGE_SIZE }),
    placeholderData: (prev) => prev,
  });

  const addCartMutation = useMutation({
    mutationFn: async (product: ProductCard) => {
      const detail = await catalogApi.product(product.id);
      const sku = pickDefaultSku(detail);
      if (!sku || !sku.available) throw new Error("该商品当前规格已售罄，请进入详情页选择其他款式");
      await cartApi.add(sku.id, 1);
      return product;
    },
    onSuccess: () => {
      toast.success("已加入购物车");
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        toast.error(e.message);
        if (["PRODUCT_NOT_ON_SALE", "SKU_OUT_OF_STOCK", "SKU_NOT_FOUND", "PRESALE_ENDED"].includes(e.code)) {
          void queryClient.invalidateQueries({ queryKey: ["favorites"] });
        }
      } else if (e instanceof Error) {
        toast.error(e.message);
      } else {
        toast.error("加入购物车失败，请稍后重试");
      }
    },
    onSettled: () => {
      setAddingId(null);
    },
  });

  const addToCart = (product: ProductCard) => {
    if (addingId !== null || addCartMutation.isPending) return;
    setAddingId(product.id);
    addCartMutation.mutate(product);
  };

  const setPage = (n: number) => {
    const next = new URLSearchParams(searchParams);
    if (n <= 1) next.delete("page");
    else next.set("page", String(n));
    setSearchParams(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const items = listQuery.data?.items ?? [];
  const total = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  return (
    <div className="container">
      <div className="crumb">
        <a href="/account">我的</a>
        <span aria-hidden="true">/</span>
        <span>我的收藏</span>
      </div>
      <div className="page-head" style={{ paddingTop: 0 }}>
        <h1>
          我的收藏{" "}
          <span style={{ fontSize: 14, color: "var(--muted)", fontWeight: 500 }}>共 {total} 件</span>
        </h1>
        <p>已下架、售罄或已截单的商品仍会保留在列表中，并标记当前状态；取消收藏即时生效</p>
      </div>

      {listQuery.isLoading ? (
        <div className="fav-list">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-[150px] w-full rounded-[18px]" />
          ))}
        </div>
      ) : listQuery.isError ? (
        <ErrorBlock message="收藏列表加载失败，请稍后重试" onRetry={() => void listQuery.refetch()} />
      ) : items.length === 0 ? (
        <div className="empty">
          <div className="e-ico">
            <Heart size={34} />
          </div>
          <b>还没有收藏的商品</b>
          <p>在商品详情页点击爱心即可收藏喜欢的周边</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/products")}>
            去逛逛
          </button>
        </div>
      ) : (
        <>
          <div className="fav-list">
            {items.map((item) => {
              const p = item.product;
              const canBuy = item.state === "on_sale";
              const adding = addingId === p.id;
              const multiPrice = p.price_max > p.price_min;
              const presaleCutoff =
                p.sale_mode === "presale" && item.state === "on_sale" && p.presale_end_at;
              return (
                <div className="fav-item" key={p.id}>
                  <div className="fi-img" onClick={() => navigate(`/products/${p.id}`)}>
                    <ImageWithFallback src={p.cover_url} alt={`${p.title} 占位图`} className="h-full w-full" />
                  </div>
                  <div className="fi-main">
                    <div className="fi-title" onClick={() => navigate(`/products/${p.id}`)}>
                      {p.title}
                    </div>
                    <div className="fi-sub">{p.subtitle || `${p.category.name} · 虚构示例周边`}</div>
                    <div className="fi-tags">
                      <StatusTag item={item} />
                      <span className="tag tag-purple">{p.category.name}</span>
                      {presaleCutoff && (
                        <span className="tag tag-warn">{formatShortDateTime(p.presale_end_at)} 截单</span>
                      )}
                    </div>
                    <div className="fi-price-row">
                      <span className="price" style={{ fontSize: 19 }}>
                        <small>¥</small>
                        {formatYuanNumber(p.price_min)}
                        {multiPrice && (
                          <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 500 }}> 起</span>
                        )}
                      </span>
                      <span className="fi-time">收藏时间：{formatDateTime(item.favored_at)}</span>
                    </div>
                  </div>
                  <div className="fi-ops">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!canBuy || (addingId !== null && !adding)}
                      onClick={() => addToCart(p)}
                    >
                      {adding ? <Spinner className="h-4 w-4" /> : <ShoppingCart size={14} />}
                      {adding ? "加入中…" : "加入购物车"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => navigate(`/products/${p.id}`)}
                    >
                      查看详情
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: "var(--ink2)" }}
                      disabled={removePending}
                      onClick={() => toggleFavorite(p.id, false)}
                    >
                      <Heart size={14} /> 取消收藏
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {total > PAGE_SIZE && (
            <div className="pagination">
              <button type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>
                上一页
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  className={currentPage === n ? "active" : undefined}
                  aria-current={currentPage === n ? "page" : undefined}
                  onClick={() => setPage(n)}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage(currentPage + 1)}
              >
                下一页
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
