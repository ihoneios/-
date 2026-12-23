import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Home,
  ShoppingCart,
  X,
} from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { catalogApi } from "@/api/catalog";
import { cartApi } from "@/api/cart";
import { EmptyState, ErrorBlock, ImageWithFallback, MarkdownView, PriceText, Skeleton, Spinner } from "@/components/ui";
import { ProductTypeTag, SaleModeBadge } from "@/components/storefront/Badges";
import { ProductCard } from "@/components/storefront/ProductCard";
import { useCartCount } from "@/hooks/useCartCount";
import { useAuthStore } from "@/stores/auth";
import { useGuestCartStore } from "@/stores/guestCart";
import { toast } from "@/stores/toast";
import { formatMonth } from "@/components/storefront/format";
import { formatYuan } from "@/lib/money";
import type { SkuPublic } from "@/types";

function DetailSkeleton() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-5 sm:px-6">
      <div className="grid gap-6 md:grid-cols-2">
        <Skeleton className="aspect-square w-full" />
        <div className="space-y-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-7 w-4/5" />
          <Skeleton className="h-4 w-3/5" />
          <Skeleton className="h-12 w-40" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    </div>
  );
}

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const guestAdd = useGuestCartStore((s) => s.addItem);
  const cartCount = useCartCount();

  const { data: product, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["product", id],
    queryFn: () => catalogApi.product(id as string),
    enabled: !!id,
    retry: false,
  });

  const [selection, setSelection] = useState<Record<string, string>>({});
  const [imageIndex, setImageIndex] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [adding, setAdding] = useState(false);
  const specsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelection({});
    setImageIndex(0);
    setDescExpanded(false);
  }, [id]);

  const specs = useMemo(
    () => (product ? [...product.specs].sort((a, b) => a.sort_order - b.sort_order) : []),
    [product],
  );

  const selectedSku: SkuPublic | null = useMemo(() => {
    if (!product) return null;
    if (specs.length === 0) return product.skus[0] ?? null;
    const allSelected = specs.every((sp) => selection[sp.name]);
    if (!allSelected) return null;
    return (
      product.skus.find((sku) => specs.every((sp) => sku.spec_values[sp.name] === selection[sp.name])) ?? null
    );
  }, [product, specs, selection]);

  const valueDisabled = (specIndex: number, value: string): boolean => {
    if (!product) return true;
    const spec = specs[specIndex];
    const prefix: Record<string, string> = {};
    for (let i = 0; i < specIndex; i++) {
      const name = specs[i].name;
      if (selection[name]) prefix[name] = selection[name];
    }
    return !product.skus.some(
      (sku) =>
        sku.available &&
        sku.spec_values[spec.name] === value &&
        Object.entries(prefix).every(([k, v]) => sku.spec_values[k] === v),
    );
  };

  const selectValue = (specIndex: number, value: string) => {
    if (valueDisabled(specIndex, value)) return;
    const next: Record<string, string> = {};
    for (let i = 0; i < specIndex; i++) {
      const name = specs[i].name;
      if (selection[name]) next[name] = selection[name];
    }
    next[specs[specIndex].name] = value;
    setSelection(next);
  };

  const stockText = (sku: SkuPublic): string => {
    if (sku.unlimited_stock) return "不限量";
    if (sku.stock > 5) return "有货";
    if (sku.stock >= 1) return `仅剩 ${sku.stock} 件`;
    return "售罄";
  };

  const ensureSku = (): SkuPublic | null => {
    if (!product) return null;
    if (specs.length > 0 && !selectedSku) {
      toast.info("请选择规格");
      specsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return null;
    }
    if (!selectedSku) {
      toast.error("商品规格暂不可售");
      return null;
    }
    if (!selectedSku.available) {
      toast.error("该规格已售罄");
      return null;
    }
    return selectedSku;
  };

  const handleAddCart = async () => {
    if (!product) return;
    const sku = ensureSku();
    if (!sku) return;
    if (user) {
      setAdding(true);
      try {
        await cartApi.add(sku.id, 1);
        await queryClient.invalidateQueries({ queryKey: ["cart"] });
        toast.success("已加入购物车", { actionLabel: "去购物车", onAction: () => navigate("/cart") });
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : "加入购物车失败");
      } finally {
        setAdding(false);
      }
    } else {
      const res = guestAdd(
        {
          sku_id: sku.id,
          product_id: product.id,
          title: product.title,
          specs_text: sku.specs_text,
          price: sku.price,
          image_url: sku.image_url || product.cover_url,
          stock: sku.stock,
          unlimited_stock: sku.unlimited_stock,
          sale_mode: product.sale_mode,
        },
        1,
      );
      if (!res.ok) {
        toast.error(res.message || "加入购物车失败");
        return;
      }
      toast.success("已加入购物车", { actionLabel: "去购物车", onAction: () => navigate("/cart") });
    }
  };

  const handleBuyNow = () => {
    const sku = ensureSku();
    if (!sku) return;
    navigate(`/checkout?mode=buy&sku_id=${sku.id}&quantity=1`);
  };

  if (isLoading) return <DetailSkeleton />;
  if (isError || !product) {
    const err = error instanceof ApiError ? error : null;
    if (err?.status === 404) {
      return (
        <EmptyState
          title="商品不存在或已下架"
          description="这件商品可能已经售罄下架，去看看其他周边吧"
          action={
            <Link to="/products" className="btn-primary">
              去逛逛
            </Link>
          }
        />
      );
    }
    return <ErrorBlock message="商品加载失败，请稍后重试" onRetry={() => void refetch()} />;
  }

  const images = product.images.length > 0 ? product.images : [product.cover_url];
  const displayPrice = selectedSku ? selectedSku.price : product.price_min;
  const displayOriginal = selectedSku ? selectedSku.original_price : product.original_price;
  const descLong = (product.description?.length ?? 0) > 600;
  const noticeLines = (product.purchase_notice ?? "").trim();

  const ActionButtons = ({ desktop = false }: { desktop?: boolean }) => (
    <div className={clsx("flex items-center gap-2", desktop && "w-full")}>
      {!desktop && (
        <div className="flex items-center gap-1">
          <Link to="/" className="flex h-11 w-11 flex-col items-center justify-center rounded-full text-ink-muted hover:bg-page" aria-label="首页">
            <Home className="h-5 w-5" />
          </Link>
          <Link to="/cart" className="relative flex h-11 w-11 flex-col items-center justify-center rounded-full text-ink-muted hover:bg-page" aria-label="购物车">
            <ShoppingCart className="h-5 w-5" />
            {cartCount > 0 && (
              <span className="absolute -right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </Link>
        </div>
      )}
      <button
        type="button"
        className="btn-outline flex-1"
        onClick={() => void handleAddCart()}
        disabled={adding || product.sold_out}
      >
        {adding && <Spinner className="h-4 w-4" />}
        加入购物车
      </button>
      <button
        type="button"
        className="btn-primary flex-1"
        onClick={handleBuyNow}
        disabled={product.sold_out}
      >
        立即购买
      </button>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1200px] px-4 pb-36 pt-3 sm:px-6 sm:py-5 md:pb-8">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/products"))}
          className="inline-flex items-center gap-0.5 text-sm text-ink-muted hover:text-brand"
        >
          <ChevronLeft className="h-4 w-4" />
          返回
        </button>
        <Link to="/products" className="text-sm text-ink-muted hover:text-brand">
          全部商品
        </Link>
      </div>

      <div className="grid gap-5 md:grid-cols-2 md:gap-8">
        {/* 图集 */}
        <div>
          <div className="relative overflow-hidden rounded-card bg-white shadow-soft">
            <div
              className="aspect-square w-full cursor-zoom-in"
              onClick={() => setPreviewOpen(true)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter") setPreviewOpen(true);
              }}
            >
              <ImageWithFallback
                src={images[Math.min(imageIndex, images.length - 1)]}
                alt={product.title}
                className="h-full w-full"
              />
            </div>
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="上一张"
                  className="absolute left-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/25 text-white hover:bg-black/40"
                  onClick={() => setImageIndex((i) => (i - 1 + images.length) % images.length)}
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-label="下一张"
                  className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/25 text-white hover:bg-black/40"
                  onClick={() => setImageIndex((i) => (i + 1) % images.length)}
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
                <span className="absolute bottom-3 right-3 rounded-full bg-black/50 px-2.5 py-0.5 text-xs text-white">
                  {imageIndex + 1}/{images.length}
                </span>
              </>
            )}
          </div>
          {images.length > 1 && (
            <div className="scrollbar-hide mt-2.5 flex gap-2 overflow-x-auto">
              {images.map((img, idx) => (
                <button
                  key={`${img}-${idx}`}
                  type="button"
                  onClick={() => setImageIndex(idx)}
                  className={clsx(
                    "h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-white",
                    idx === imageIndex ? "border-brand" : "border-transparent",
                  )}
                >
                  <ImageWithFallback src={img} alt="" className="h-full w-full" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 核心信息 */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <ProductTypeTag type={product.product_type} />
            <SaleModeBadge mode={product.sale_mode} />
            {product.tags.map((t) => (
              <Link key={t.id} to={`/products?tag_id=${t.id}`} className="chip bg-page text-ink-muted hover:text-brand">
                # {t.name}
              </Link>
            ))}
          </div>
          <h1 className="mt-2 text-xl font-bold leading-7 sm:text-2xl sm:leading-8">{product.title}</h1>
          {product.subtitle && <p className="mt-1 text-sm text-ink-muted">{product.subtitle}</p>}

          <div className="mt-3 rounded-2xl bg-gradient-to-r from-brand-soft to-white px-4 py-3">
            <div className="flex flex-wrap items-baseline gap-2">
              {selectedSku ? (
                <PriceText value={displayPrice} size="xl" />
              ) : (
                <span className="text-2xl font-bold tabular-nums text-brand">
                  {product.price_min === product.price_max
                    ? formatYuan(product.price_min)
                    : `${formatYuan(product.price_min)} ~ ${formatYuan(product.price_max)}`}
                </span>
              )}
              {displayOriginal && displayOriginal > displayPrice && (
                <PriceText value={displayOriginal} strike size="sm" />
              )}
            </div>
            <div className="mt-1 flex flex-wrap gap-3 text-xs text-ink-muted">
              <span>已售 {product.sales_count} 件</span>
              <span>浏览 {product.view_count} 次</span>
            </div>
          </div>

          {product.sale_mode === "presale" && product.estimated_ship_at && (
            <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-accent/20 bg-accent/5 px-4 py-3 text-sm">
              <span className="mt-0.5 rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-white">预售</span>
              <div>
                <div className="font-semibold text-accent">
                  预计 {product.estimated_ship_at}（{formatMonth(product.estimated_ship_at)}）发货
                </div>
                <div className="mt-0.5 text-xs text-ink-muted">预售商品按下单顺序发货，请留意工期说明</div>
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
            {product.studio_name && (
              <span>
                <span className="text-ink-muted">社团 / 画师：</span>
                {product.studio_name}
              </span>
            )}
            {product.ip && (
              <span>
                <span className="text-ink-muted">IP：</span>
                <Link to={`/products?ip_id=${product.ip.id}`} className="text-accent hover:underline">
                  {product.ip.name}
                </Link>
              </span>
            )}
            {product.character && (
              <span>
                <span className="text-ink-muted">角色：</span>
                <Link
                  to={`/products?ip_id=${product.ip?.id ?? ""}&character_id=${product.character.id}`}
                  className="text-accent hover:underline"
                >
                  {product.character.name}
                </Link>
              </span>
            )}
            <Link to={`/products?category_id=${product.category.id}`} className="text-ink-muted hover:text-brand">
              分类：{product.category.name}
            </Link>
          </div>

          {/* 规格选择 */}
          {specs.length > 0 && (
            <div ref={specsRef} className="mt-4 space-y-3 rounded-2xl bg-white p-4 shadow-soft">
              {specs.map((spec, idx) => (
                <div key={spec.name}>
                  <div className="mb-2 text-sm font-semibold">{spec.name}</div>
                  <div className="flex flex-wrap gap-2">
                    {spec.values.map((value) => {
                      const disabled = valueDisabled(idx, value);
                      const active = selection[spec.name] === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          disabled={disabled}
                          onClick={() => selectValue(idx, value)}
                          className={clsx(
                            "relative rounded-full border px-4 py-2 text-sm transition",
                            active
                              ? "border-brand bg-brand-soft font-semibold text-brand"
                              : "border-line bg-white text-ink hover:border-brand/60",
                            disabled && "cursor-not-allowed border-dashed border-line bg-gray-50 text-ink-muted/50 line-through",
                          )}
                        >
                          {value}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="border-t border-line pt-3 text-sm">
                {selectedSku ? (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="text-ink-muted">
                      已选：<span className="text-ink">{specs.map((sp) => selectedSku.spec_values[sp.name]).join(" / ")}</span>
                    </span>
                    <span
                      className={clsx(
                        "font-medium",
                        selectedSku.available ? (selectedSku.unlimited_stock || selectedSku.stock > 5 ? "text-success" : "text-warning") : "text-danger",
                      )}
                    >
                      库存：{stockText(selectedSku)}
                    </span>
                    {selectedSku.sku_code && <span className="text-xs text-ink-muted">编码 {selectedSku.sku_code}</span>}
                  </div>
                ) : (
                  <span className="text-ink-muted">
                    {product.sold_out ? "该商品暂时售罄" : "请选择完整规格，查看库存与对应价格"}
                  </span>
                )}
              </div>
            </div>
          )}

          {specs.length === 0 && product.skus[0] && (
            <div className="mt-4 rounded-2xl bg-white px-4 py-3 text-sm shadow-soft">
              <span className="text-ink-muted">库存：</span>
              <span
                className={clsx(
                  "font-medium",
                  product.skus[0].available
                    ? product.skus[0].unlimited_stock || product.skus[0].stock > 5
                      ? "text-success"
                      : "text-warning"
                    : "text-danger",
                )}
              >
                {stockText(product.skus[0])}
              </span>
            </div>
          )}

          {/* 桌面端操作按钮 */}
          <div className="mt-4 hidden md:block">
            <ActionButtons desktop />
          </div>

          {/* 购买须知 */}
          {noticeLines && (
            <details open className="mt-4 rounded-2xl bg-white shadow-soft">
              <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold">
                购买须知
                <span className="float-right text-xs font-normal text-ink-muted">点击展开 / 收起</span>
              </summary>
              <div className="whitespace-pre-line border-t border-line px-4 py-3 text-sm leading-6 text-ink-muted">
                {noticeLines}
              </div>
            </details>
          )}
        </div>
      </div>

      {/* 商品描述 */}
      {product.description && (
        <section className="mt-6 rounded-card bg-white p-4 shadow-soft sm:p-5">
          <h2 className="mb-2 text-base font-bold">商品描述</h2>
          <div className={clsx("relative overflow-hidden", !descExpanded && descLong && "max-h-64")}>
            <MarkdownView content={product.description} />
            {!descExpanded && descLong && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-white to-transparent" />
            )}
          </div>
          {descLong && (
            <button
              type="button"
              className="mt-2 w-full rounded-full py-2 text-center text-sm font-medium text-accent hover:bg-accent-soft"
              onClick={() => setDescExpanded((v) => !v)}
            >
              {descExpanded ? "收起" : "展开全部"}
            </button>
          )}
        </section>
      )}

      {/* 相关推荐 */}
      {product.related_products.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-base font-bold">相关推荐</h2>
          <div className="scrollbar-hide -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0">
            {product.related_products.map((p) => (
              <div key={p.id} className="w-36 shrink-0 sm:w-auto">
                <ProductCard product={p} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 移动端吸底操作栏 */}
      <div className="safe-bottom fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] z-30 border-t border-line bg-white/95 px-3 py-2 backdrop-blur md:hidden">
        <ActionButtons />
      </div>

      {/* 全屏图片预览 */}
      {previewOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90" onClick={() => setPreviewOpen(false)}>
          <button
            type="button"
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white"
            aria-label="关闭预览"
            onClick={() => setPreviewOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={images[imageIndex]}
            alt={product.title}
            className="max-h-[86vh] max-w-[94vw] object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          {images.length > 1 && (
            <>
              <button
                type="button"
                aria-label="上一张"
                className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white"
                onClick={(e) => {
                  e.stopPropagation();
                  setImageIndex((i) => (i - 1 + images.length) % images.length);
                }}
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                aria-label="下一张"
                className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white"
                onClick={(e) => {
                  e.stopPropagation();
                  setImageIndex((i) => (i + 1) % images.length);
                }}
              >
                <ChevronRight className="h-6 w-6" />
              </button>
              <span className="absolute bottom-6 rounded-full bg-white/15 px-3 py-1 text-sm text-white">
                {imageIndex + 1}/{images.length}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
