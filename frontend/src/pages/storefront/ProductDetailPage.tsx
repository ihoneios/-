import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  AlertCircle,
  Check,
  Clock,
  Heart,
  Info,
  Mail,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Truck,
  Wallet,
} from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { cartApi } from "@/api/cart";
import { catalogApi } from "@/api/catalog";
import { QuantityStepper } from "@/components/storefront/QuantityStepper";
import { ProductCard } from "@/components/storefront/ProductCard";
import { ErrorBlock, ImageWithFallback, MarkdownView, Skeleton } from "@/components/ui";
import { useFavoriteIds, useFavoriteToggle } from "@/hooks/useFavorite";
import { useNow } from "@/hooks/useNow";
import { formatYuan, formatYuanNumber } from "@/lib/money";
import { countdownText, formatDate, formatDateTime, formatMonth } from "@/lib/time";
import { useAuthStore } from "@/stores/auth";
import { useGuestCartStore } from "@/stores/guestCart";
import { toast } from "@/stores/toast";
import type { ProductDetail, SkuPublic } from "@/types";

const LOW_STOCK_LIMIT = 5;

/** 默认选中：每个规格维度挑选第一个存在可售 SKU 的取值 */
function buildDefaultSpec(product: ProductDetail): Record<string, string> {
  const values: Record<string, string> = {};
  for (const spec of product.specs) {
    const available = spec.values.find((v) =>
      product.skus.some((s) => s.available && s.spec_values?.[spec.name] === v),
    );
    values[spec.name] = available ?? spec.values[0] ?? "";
  }
  return values;
}

function DetailSkeleton() {
  return (
    <div className="container" style={{ paddingTop: 18 }}>
      <Skeleton className="mb-4 h-4 w-64" />
      <div className="detail-top">
        <div>
          <Skeleton className="aspect-square w-full rounded-[20px]" />
          <div className="gallery-thumbs" style={{ marginTop: 12 }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="aspect-square w-[72px] rounded-[12px]" />
            ))}
          </div>
        </div>
        <div>
          <Skeleton className="mb-3 h-7 w-3/4" />
          <Skeleton className="mb-4 h-4 w-1/2" />
          <Skeleton className="mb-4 h-20 w-full rounded-[16px]" />
          <Skeleton className="mb-4 h-14 w-full rounded-[16px]" />
          <Skeleton className="h-11 w-full rounded-[12px]" />
        </div>
      </div>
    </div>
  );
}

function DetailNotFound() {
  const navigate = useNavigate();
  return (
    <div className="container">
      <div className="empty" style={{ marginTop: 40 }}>
        <div className="e-ico">
          <AlertCircle size={34} />
        </div>
        <b>商品不存在或已下架</b>
        <p>可能是链接有误，或该商品已停售</p>
        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/")}>
            回首页
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/products")}>
            去逛逛
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProductDetailPage() {
  const { id } = useParams();
  const productId = Number(id);
  const validId = Number.isInteger(productId) && productId > 0;
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const favIds = useFavoriteIds();
  const { toggle: toggleFavorite, isPending: favPending } = useFavoriteToggle();
  const guestAddItem = useGuestCartStore((s) => s.addItem);
  const now = useNow(1000);

  const [specOverride, setSpecOverride] = useState<Record<string, string>>({});
  const [imageIdx, setImageIdx] = useState(0);
  const [qty, setQty] = useState(1);

  const {
    data: product,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["product", productId],
    queryFn: () => catalogApi.product(productId),
    enabled: validId,
  });

  const { data: settings } = useQuery({
    queryKey: ["public-settings"],
    queryFn: catalogApi.publicSettings,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    setSpecOverride({});
    setImageIdx(0);
    setQty(1);
  }, [product?.id]);

  const defaults = useMemo(() => (product ? buildDefaultSpec(product) : {}), [product]);

  const selectedSpecs = useMemo(() => {
    const out: Record<string, string> = {};
    if (!product) return out;
    for (const spec of product.specs) {
      const override = specOverride[spec.name];
      out[spec.name] =
        override && spec.values.includes(override) ? override : (defaults[spec.name] ?? "");
    }
    return out;
  }, [product, specOverride, defaults]);

  const activeSkus = useMemo(
    () => (product ? product.skus.filter((s) => s.is_active !== false) : []),
    [product],
  );

  const sku: SkuPublic | undefined = useMemo(() => {
    if (!product) return undefined;
    if (product.specs.length === 0) return activeSkus.find((s) => s.available) ?? activeSkus[0];
    const matched = activeSkus.find((s) =>
      product.specs.every((sp) => s.spec_values?.[sp.name] === selectedSpecs[sp.name]),
    );
    if (matched) return matched;
    for (const s of activeSkus) {
      if (product.specs.every((sp) => {
        const val = selectedSpecs[sp.name];
        return !val || s.spec_values?.[sp.name] === val;
      })) {
        return s;
      }
    }
    return undefined;
  }, [product, activeSkus, selectedSpecs]);

  const maxQty = sku ? (sku.unlimited_stock ? 99 : Math.min(99, Math.max(1, sku.stock))) : 1;
  useEffect(() => {
    setQty(1);
  }, [sku?.id]);

  const addCartMutation = useMutation({
    mutationFn: (vars: { skuId: number; quantity: number }) => cartApi.add(vars.skuId, vars.quantity),
    onSuccess: () => {
      toast.success("已加入购物车");
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
    onError: (e) => {
      const err = e instanceof ApiError ? e : null;
      toast.error(err?.message || "加入购物车失败，请稍后重试");
      if (err && ["PRODUCT_NOT_ON_SALE", "PRESALE_ENDED", "SKU_OUT_OF_STOCK", "SKU_NOT_FOUND"].includes(err.code)) {
        void refetch();
      }
    },
  });

  if (!validId) return <DetailNotFound />;

  if (isLoading) return <DetailSkeleton />;

  if (isError) {
    const err = error instanceof ApiError ? error : null;
    if (err && (err.status === 404 || err.code === "PRODUCT_NOT_FOUND")) return <DetailNotFound />;
    return (
      <div className="container" style={{ padding: "28px 0" }}>
        <ErrorBlock message={err?.message || "商品详情加载失败，请稍后重试"} onRetry={() => void refetch()} />
      </div>
    );
  }

  if (!product) return <DetailNotFound />;

  const images = product.images.length > 0 ? product.images : [product.cover_url];
  const activeImage = images[Math.min(imageIdx, images.length - 1)];
  const ended =
    product.sale_mode === "presale" &&
    (product.presale_ended ||
      (product.presale_end_at ? new Date(product.presale_end_at).getTime() <= now : false));
  const soldOut = sku ? (!sku.unlimited_stock && sku.stock <= 0) : product.sold_out;
  const price = sku?.price ?? product.price_min;
  const originalPrice = sku?.original_price ?? product.original_price;
  const canBuy = !!sku && sku.available && !ended && !soldOut;
  const favorited = Boolean(product.is_favorited || favIds.has(product.id));
  const currentQty = Math.min(Math.max(1, qty), maxQty);

  let stockText = "不限库存";
  let stockCls = "";
  if (!sku) {
    stockText = "该规格暂不可售";
    stockCls = "out";
  } else if (soldOut) {
    stockText = "已售罄";
    stockCls = "out";
  } else if (sku && !sku.unlimited_stock) {
    stockText = sku.stock <= LOW_STOCK_LIMIT ? `仅剩 ${sku.stock} 件` : `库存 ${sku.stock} 件`;
    stockCls = sku.stock <= LOW_STOCK_LIMIT ? "low" : "";
  }

  const isOptionAvailable = (specName: string, value: string) =>
    activeSkus.some(
      (s) =>
        s.available &&
        s.spec_values?.[specName] === value &&
        product.specs.every(
          (sp) => sp.name === specName || s.spec_values?.[sp.name] === selectedSpecs[sp.name],
        ),
    );

  const doAddCart = () => {
    if (!sku || !canBuy) {
      toast.error(ended ? "该预售已截单，无法加入购物车" : "该规格暂时无法购买");
      return;
    }
    if (user) {
      if (addCartMutation.isPending) return;
      addCartMutation.mutate({ skuId: sku.id, quantity: currentQty });
      return;
    }
    const res = guestAddItem(
      {
        sku_id: sku.id,
        product_id: product.id,
        title: product.title,
        cover_url: sku.image_url || product.cover_url,
        specs_text: sku.specs_text,
        price: sku.price,
        stock: sku.stock,
        unlimited_stock: sku.unlimited_stock,
        sale_mode: product.sale_mode,
        presale_end_at: product.presale_end_at,
        estimated_ship_at: product.estimated_ship_at,
      },
      currentQty,
    );
    if (res.ok) toast.success("已加入购物车");
    else toast.error(res.message || "加入购物车失败");
  };

  const doBuyNow = () => {
    if (!sku || !canBuy) {
      toast.error(ended ? "该预售已截单，无法购买" : "该规格暂时无法购买");
      return;
    }
    if (!user) {
      toast.info("请先登录后再购买");
      const back = `${location.pathname}${location.search}`;
      navigate(`/login?redirect=${encodeURIComponent(back)}`);
      return;
    }
    navigate(`/checkout?mode=buy&sku_id=${sku.id}&qty=${currentQty}`);
  };

  const defaultNotices =
    product.sale_mode === "presale"
      ? [
          "全款预售，截单前可随时下单；截单后不再接受新订单。",
          "截单时间与预计发货时间以本页展示为准，可能因制作进度顺延。",
          "截单前已下单但未支付的订单，在支付时限内仍可完成支付。",
          "截单后申请退款按「未发货订单」处理；已发货订单请联系站点静态客服线下沟通。",
        ]
      : [
          "现货商品下单后 48 小时内安排发货，模拟发货会填写快递公司与运单号。",
          `满 ¥${formatYuanNumber(settings?.free_shipping_threshold ?? 9900)} 包邮，未满收取 ¥${formatYuanNumber(settings?.shipping_fee ?? 800)} 运费；运费以结算页试算为准。`,
          "支付后未发货前可申请退款，由运营审核；发货后不支持在线退款。",
        ];

  const originalPriceText =
    originalPrice !== null && originalPrice !== undefined && originalPrice > price
      ? formatYuan(originalPrice)
      : "—";
  const contact = settings?.contact || "demo@example.com";

  return (
    <div className="container">
      <div className="crumb">
        <a href="/">首页</a>
        <span aria-hidden="true">/</span>
        <a href="/products">周边商城</a>
        <span aria-hidden="true">/</span>
        <a href={`/products?category=${product.category.id}`}>{product.category.name}</a>
        <span aria-hidden="true">/</span>
        <span>{product.title}</span>
      </div>

      <div className="detail-top">
        <div>
          <div className="gallery-main">
            <ImageWithFallback src={activeImage} alt={`${product.title} 商品图（占位图）`} className="h-full w-full" />
            <div className="pcard-badges">
              {product.sale_mode === "presale" ? (
                <span className="tag tag-presale">预售</span>
              ) : (
                <span className="tag tag-stock">现货</span>
              )}
              {ended && <span className="tag tag-muted">已截单</span>}
              {soldOut && <span className="tag tag-muted">已售罄</span>}
            </div>
          </div>
          {images.length > 1 && (
            <div className="gallery-thumbs">
              {images.map((img, i) => (
                <button
                  key={`${img}-${i}`}
                  type="button"
                  className={imageIdx === i ? "active" : undefined}
                  onClick={() => setImageIdx(i)}
                  aria-label={`查看第 ${i + 1} 张图`}
                  aria-pressed={imageIdx === i}
                >
                  <ImageWithFallback src={img} alt={`商品图 ${i + 1}`} className="h-full w-full" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <h1 className="di-title">{product.title}</h1>
          {product.subtitle && <div className="di-sub">{product.subtitle}</div>}
          <div className="di-tags">
            <span className="tag tag-purple">{product.category.name}</span>
            {product.studio_name && (
              <span className="tag tag-muted">
                <Tag size={11} /> {product.studio_name}
              </span>
            )}
            <span className={product.sale_mode === "presale" ? "tag tag-presale" : "tag tag-green"}>
              {product.sale_mode === "presale" ? "全款预售" : "现货发售"}
            </span>
            {soldOut && <span className="tag tag-danger">已售罄</span>}
          </div>

          <div className="price-panel">
            <div className="now">
              <small>¥</small>
              {formatYuanNumber(price)}
              {product.specs.length > 0 && (
                <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 500, marginLeft: 6 }}>
                  不同款式价格略有差异
                </span>
              )}
            </div>
            <div className="meta">
              <span>
                划线价 <span className="price-orig">{originalPriceText}</span>
              </span>
              <span>已售 {product.sales_count} 件</span>
              <span>
                预计发货 {product.sale_mode === "presale" ? formatDate(product.estimated_ship_at) : "48 小时内"}
              </span>
            </div>
          </div>

          {product.sale_mode === "presale" && (
            ended ? (
              <div className="presale-box ended">
                <div className="row">
                  <Clock size={15} /> 预售已截单 · {formatDateTime(product.presale_end_at)} 截止
                </div>
                <div className="note">
                  该预售已截止下单，无法加入购物车或立即购买。预计发货时间为 {formatDate(product.estimated_ship_at)}，已下单的订单不受影响。
                </div>
              </div>
            ) : (
              <div className="presale-box">
                <div className="row">
                  <Clock size={15} /> 截单时间：{formatDateTime(product.presale_end_at)}（剩余{" "}
                  <span>{countdownText(product.presale_end_at, now)}</span>）
                </div>
                <div className="row">
                  <Truck size={15} /> 预计发货：{formatDate(product.estimated_ship_at)} 起（约{" "}
                  {formatMonth(product.estimated_ship_at)}）
                </div>
                <div className="note">
                  全款预售：截单前可下单，截单后统一制作并按预计时间发货；如遇制作进度变化将顺延发货并在公告说明。截单后未支付订单仍可在支付时限内完成支付。
                </div>
              </div>
            )
          )}

          {product.specs.map((spec) => (
            <div className="spec-group" key={spec.id}>
              <div className="spec-label">{spec.name}</div>
              <div className="spec-opts">
                {spec.values.map((v) => {
                  const active = selectedSpecs[spec.name] === v;
                  const unavailable = !isOptionAvailable(spec.name, v);
                  return (
                    <button
                      key={v}
                      type="button"
                      className={clsx("spec-opt", active && "active")}
                      style={unavailable && !active ? { opacity: 0.55 } : undefined}
                      aria-pressed={active}
                      onClick={() => setSpecOverride((prev) => ({ ...prev, [spec.name]: v }))}
                    >
                      {v}
                      {unavailable && !active ? "（缺货）" : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          <div className="qty-row">
            <span className="spec-label" style={{ margin: 0 }}>
              数量
            </span>
            <QuantityStepper value={currentQty} min={1} max={maxQty} onChange={setQty} disabled={!canBuy} />
            <span className={clsx("stock-hint", stockCls)}>{stockText}</span>
            {ended && <span className="stock-hint out">已截单，不可购买</span>}
          </div>

          <div className="detail-actions">
            <button
              type="button"
              className={clsx("btn btn-soft", favorited && "on")}
              style={{ flex: "0 0 auto", minWidth: 112 }}
              disabled={favPending}
              onClick={() => toggleFavorite(product.id, !favorited)}
              aria-pressed={favorited}
            >
              <Heart size={17} fill={favorited ? "currentColor" : "none"} /> {favorited ? "已收藏" : "收藏"}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canBuy || addCartMutation.isPending}
              onClick={doAddCart}
            >
              <ShoppingCart size={17} /> 加入购物车
            </button>
            <button type="button" className="btn btn-pink" disabled={!canBuy} onClick={doBuyNow}>
              立即购买
            </button>
          </div>

          <div className="service-row">
            <span>
              <ShieldCheck size={14} /> 虚构示例 · 不涉及真实 IP
            </span>
            <span>
              <Wallet size={14} /> 模拟支付
            </span>
            <span>
              <Truck size={14} /> 满 ¥{formatYuanNumber(settings?.free_shipping_threshold ?? 9900)} 包邮
            </span>
            <span>
              <RotateCcw size={14} /> 未发货可申请退款
            </span>
          </div>
        </div>
      </div>

      <div className="detail-extra">
        <div className="panel">
          <h3>商品详情</h3>
          <div className="prose">
            <MarkdownView content={product.description} />
          </div>
        </div>
        <div className="panel">
          <h3>{product.sale_mode === "presale" ? "预售说明" : "购买须知"}</h3>
          {product.purchase_notice ? (
            <MarkdownView content={product.purchase_notice} />
          ) : (
            <ul className="notice-list">
              {defaultNotices.map((t) => (
                <li key={t}>
                  <Check size={14} />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="service-row" style={{ marginTop: 14 }}>
            <span>
              <Info size={14} /> 客服：仅展示静态联系方式
            </span>
            <span>
              <Mail size={14} /> {contact}
            </span>
          </div>
        </div>
      </div>

      {product.related_products.length > 0 && (
        <section className="section">
          <div className="section-head">
            <div>
              <h2>
                <span className="dot" />
                相关推荐
              </h2>
              <div className="sub">同分类的其他在售商品（固定规则推荐，非个性化）</div>
            </div>
          </div>
          <div className="product-grid">
            {product.related_products.map((p) => (
              <ProductCard key={p.id} product={p} favorited={favIds.has(p.id)} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
