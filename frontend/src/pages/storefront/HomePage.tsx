import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Gift, Package, Sparkles, Star, Tag } from "lucide-react";
import { catalogApi } from "@/api/catalog";
import { BannerCarousel } from "@/components/storefront/BannerCarousel";
import { ProductCard } from "@/components/storefront/ProductCard";
import { ErrorBlock, Skeleton } from "@/components/ui";
import { useFavoriteIds } from "@/hooks/useFavorite";
import type { CategoryNode } from "@/types";

const CAT_STYLE = [
  { desc: "同人志 · 画集 · 设定集", bg: "#EEF2FF", fg: "#4F46E5" },
  { desc: "吧唧 · 亚克力挂件", bg: "#FFF0F6", fg: "#DB2777" },
  { desc: "色纸 · 亚克力立牌", bg: "#ECFEFF", fg: "#0891B2" },
  { desc: "毛绒挂件 · 玩偶", bg: "#FFF7ED", fg: "#EA580C" },
  { desc: "文件夹 · 贴纸 · 文具", bg: "#FEFCE8", fg: "#A16207" },
];
const CAT_ICONS = [Package, Star, Sparkles, Gift, Tag];

function categoryDesc(cat: CategoryNode, idx: number): string {
  if (cat.children && cat.children.length > 0) {
    return cat.children
      .slice(0, 3)
      .map((c) => c.name)
      .join(" · ");
  }
  return CAT_STYLE[idx % CAT_STYLE.length].desc;
}

function GridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="product-grid">
      {Array.from({ length: count }).map((_, i) => (
        <div className="pcard" key={i}>
          <div className="pcard-media">
            <Skeleton className="h-full w-full" />
          </div>
          <div className="pcard-body">
            <Skeleton className="mb-2 h-4 w-3/4" />
            <Skeleton className="mb-3 h-3 w-1/2" />
            <Skeleton className="h-5 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  const favIds = useFavoriteIds();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["home"],
    queryFn: catalogApi.home,
    staleTime: 60_000,
  });

  if (isError) {
    return (
      <div className="container" style={{ padding: "28px 0" }}>
        <ErrorBlock message="首页数据加载失败，请稍后重试" onRetry={() => void refetch()} />
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="container" style={{ paddingTop: 18 }}>
        <Skeleton className="mb-[26px] h-[220px] w-full rounded-[24px] sm:h-[300px] lg:h-[360px]" />
        <GridSkeleton count={4} />
        <div style={{ height: 28 }} />
        <GridSkeleton count={4} />
      </div>
    );
  }

  const categories = data.categories.slice(0, 5);
  const newest = data.new_products.slice(0, 8);
  const hot = data.hot_products.slice(0, 4);
  const presales = data.presale_products.slice(0, 4);

  return (
    <div className="container">
      <BannerCarousel banners={data.banners} />

      <section className="section">
        <div className="section-head">
          <div>
            <h2>
              <span className="dot" />
              周边分类
            </h2>
            <div className="sub">{categories.length} 个一级分类，点击直达对应商品</div>
          </div>
        </div>
        <div className="cat-row">
          {categories.map((cat, idx) => {
            const style = CAT_STYLE[idx % CAT_STYLE.length];
            const Icon = CAT_ICONS[idx % CAT_ICONS.length];
            return (
              <button
                key={cat.id}
                type="button"
                className="cat-card"
                onClick={() => navigate(`/products?category=${cat.id}`)}
                aria-label={cat.name}
              >
                <span className="cat-ico" style={{ background: style.bg, color: style.fg }}>
                  <Icon size={24} />
                </span>
                <b>{cat.name}</b>
                <span>{categoryDesc(cat, idx)}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>
              <span className="dot" />
              新品推荐
            </h2>
            <div className="sub">最近上架的虚构示例周边</div>
          </div>
          <button type="button" className="link-more" onClick={() => navigate("/products?sort=latest")}>
            查看全部 <ArrowRight size={14} />
          </button>
        </div>
        {newest.length > 0 ? (
          <div className="product-grid">
            {newest.map((p) => (
              <ProductCard key={p.id} product={p} favorited={favIds.has(p.id)} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <b>暂无新品</b>
            <p>稍后再来看看吧</p>
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>
              <span className="dot" />
              热销商品
            </h2>
            <div className="sub">按累计销量排序</div>
          </div>
          <button type="button" className="link-more" onClick={() => navigate("/products?sort=sales")}>
            查看全部 <ArrowRight size={14} />
          </button>
        </div>
        {hot.length > 0 ? (
          <div className="product-grid">
            {hot.map((p) => (
              <ProductCard key={p.id} product={p} favorited={favIds.has(p.id)} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <b>暂无热销商品</b>
            <p>去周边商城看看吧</p>
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2>
              <span className="dot" />
              预售商品
            </h2>
            <div className="sub">截单前可下单，发货时间提前公示</div>
          </div>
          <button type="button" className="link-more" onClick={() => navigate("/presale")}>
            查看全部预售 <ArrowRight size={14} />
          </button>
        </div>
        {presales.length > 0 ? (
          <div className="product-grid">
            {presales.map((p) => (
              <ProductCard key={p.id} product={p} favorited={favIds.has(p.id)} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <b>暂无预售商品</b>
            <p>可以先看看现货周边</p>
          </div>
        )}
      </section>
    </div>
  );
}
