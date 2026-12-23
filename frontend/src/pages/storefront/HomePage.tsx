import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Sparkles, Timer } from "lucide-react";
import { catalogApi } from "@/api/catalog";
import { ErrorBlock, ImageWithFallback, Skeleton } from "@/components/ui";
import { AnnouncementTicker, BannerCarousel } from "@/components/storefront/BannerCarousel";
import { ProductCard } from "@/components/storefront/ProductCard";

const CATEGORY_TINTS = [
  "bg-rose-50 text-rose-500",
  "bg-violet-50 text-violet-500",
  "bg-sky-50 text-sky-500",
  "bg-amber-50 text-amber-600",
  "bg-emerald-50 text-emerald-600",
  "bg-pink-50 text-pink-500",
  "bg-indigo-50 text-indigo-500",
  "bg-orange-50 text-orange-500",
];

function HomeSkeleton() {
  return (
    <div className="mx-auto max-w-[1200px] space-y-5 px-4 py-4">
      <Skeleton className="aspect-[21/9] w-full sm:aspect-[3/1]" />
      <Skeleton className="h-10 w-full rounded-full" />
      <div className="grid grid-cols-4 gap-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <Skeleton className="h-6 w-28" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="aspect-square w-full" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-2/5" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function HomePage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["home"],
    queryFn: catalogApi.home,
    staleTime: 60_000,
  });

  if (isLoading) return <HomeSkeleton />;
  if (isError || !data) {
    return <ErrorBlock message="首页加载失败，请检查网络后重试" onRetry={() => void refetch()} />;
  }

  const topCategories = data.categories.slice(0, 7);
  const hasCategories = data.categories.length > 0;

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 px-4 py-4 sm:px-6 sm:py-6">
      {data.banners.length > 0 && <BannerCarousel banners={data.banners} />}
      {data.announcements.length > 0 && <AnnouncementTicker announcements={data.announcements} />}

      {hasCategories && (
        <section>
          <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-8 sm:gap-3">
            {topCategories.map((cat, idx) => (
              <Link
                key={cat.id}
                to={`/products?category_id=${cat.id}`}
                className="flex flex-col items-center gap-1.5 rounded-2xl bg-white px-1 py-3 shadow-soft transition hover:-translate-y-0.5"
              >
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-full text-base font-bold ${CATEGORY_TINTS[idx % CATEGORY_TINTS.length]}`}
                >
                  {cat.name.slice(0, 1)}
                </span>
                <span className="line-clamp-2 text-center text-xs leading-4 text-ink">{cat.name}</span>
              </Link>
            ))}
            {data.categories.length > topCategories.length && (
              <Link
                to="/products"
                className="flex flex-col items-center gap-1.5 rounded-2xl bg-white px-1 py-3 shadow-soft transition hover:-translate-y-0.5"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <ArrowRight className="h-4 w-4" />
                </span>
                <span className="text-center text-xs leading-4 text-ink">全部分类</span>
              </Link>
            )}
          </div>
        </section>
      )}

      {data.ips.length > 0 && (
        <section className="scrollbar-hide -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          {data.ips.map((ip) => (
            <Link
              key={ip.id}
              to={`/products?ip_id=${ip.id}`}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 py-1.5 text-sm shadow-soft transition hover:border-brand hover:text-brand"
            >
              {ip.cover_url && (
                <ImageWithFallback src={ip.cover_url} alt={ip.name} className="h-5 w-5 rounded-full" />
              )}
              {ip.name}
            </Link>
          ))}
          <Link
            to="/products"
            className="flex shrink-0 items-center rounded-full bg-brand-soft px-3.5 py-1.5 text-sm font-medium text-brand"
          >
            全部 IP
          </Link>
        </section>
      )}

      {data.featured_products.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-lg font-bold">
              <Sparkles className="h-5 w-5 text-brand" />
              编辑推荐
            </h2>
            <Link to="/products" className="flex items-center gap-0.5 text-sm text-ink-muted hover:text-brand">
              查看全部
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {data.featured_products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {data.presale_products.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-lg font-bold">
              <Timer className="h-5 w-5 text-accent" />
              预售中
            </h2>
            <Link
              to="/products?sale_mode=presale"
              className="flex items-center gap-0.5 text-sm text-ink-muted hover:text-brand"
            >
              查看全部
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {data.presale_products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {data.banners.length === 0 &&
        data.featured_products.length === 0 &&
        data.presale_products.length === 0 && (
          <div className="card flex flex-col items-center gap-3 px-6 py-16 text-center">
            <div className="text-5xl">✧</div>
            <div className="text-base font-semibold">小店正在备货中</div>
            <p className="text-sm text-ink-muted">很快就有新商品上架，先去公告区看看吧。</p>
            <Link to="/announcements" className="btn-primary">
              查看公告
            </Link>
          </div>
        )}
    </div>
  );
}
