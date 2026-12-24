import { useNavigate } from "react-router-dom";
import { Clock, Heart, Package } from "lucide-react";
import clsx from "clsx";
import type { ProductCard as ProductCardType } from "@/types";
import { ImageWithFallback } from "@/components/ui";
import { useFavoriteToggle } from "@/hooks/useFavorite";
import { formatYuanNumber } from "@/lib/money";
import { formatMonth, formatShortDateTime } from "@/lib/time";

/**
 * 商品卡（S01/S02/S04/S13）：预售/现货、已截单、已售罄、收藏按钮、价格与销量。
 * 数据字段以 v3.0 契约（ProductCard）为准，不展示后端未返回的库存数。
 */
export function ProductCard({
  product,
  favorited = false,
  showFav = true,
}: {
  product: ProductCardType;
  favorited?: boolean;
  showFav?: boolean;
}) {
  const navigate = useNavigate();
  const { toggle } = useFavoriteToggle();
  const isPresale = product.sale_mode === "presale";
  const ended =
    isPresale &&
    (product.presale_ended ||
      (product.presale_end_at ? new Date(product.presale_end_at).getTime() <= Date.now() : false));
  const soldOut = product.sold_out;

  return (
    <article
      className="pcard"
      role="link"
      tabIndex={0}
      onClick={() => navigate(`/products/${product.id}`)}
      onKeyDown={(e) => {
        if (e.key === "Enter") navigate(`/products/${product.id}`);
      }}
      aria-label={product.title}
    >
      <div className="pcard-media">
        <ImageWithFallback src={product.cover_url} alt={`${product.title} 占位图`} className="h-full w-full" />
        <div className="pcard-badges">
          {isPresale ? (
            <span className="tag tag-presale">预售</span>
          ) : (
            <span className="tag tag-stock">现货</span>
          )}
          {ended && <span className="tag tag-muted">已截单</span>}
          {soldOut && <span className="tag tag-muted">已售罄</span>}
        </div>
        {showFav && (
          <button
            type="button"
            className={clsx("fav-btn", favorited && "on")}
            aria-label={favorited ? "取消收藏" : "收藏"}
            aria-pressed={favorited}
            onClick={(e) => {
              e.stopPropagation();
              toggle(product.id, !favorited);
            }}
          >
            <Heart size={17} fill={favorited ? "currentColor" : "none"} />
          </button>
        )}
      </div>
      <div className="pcard-body">
        <div className="pcard-title">{product.title}</div>
        <div className="pcard-sub">{product.subtitle || product.category.name}</div>
        {isPresale ? (
          <div className="pcard-meta">
            <Clock size={13} />
            {ended
              ? "已截单"
              : `截单 ${formatShortDateTime(product.presale_end_at)}`}
            {product.estimated_ship_at ? ` · 预计 ${formatMonth(product.estimated_ship_at)}发货` : ""}
          </div>
        ) : (
          <div className="pcard-meta" style={{ color: "var(--teal)" }}>
            <Package size={13} /> 现货 · 48 小时内发货
          </div>
        )}
        <div className="pcard-foot">
          <span className="price">
            <small>¥</small>
            {formatYuanNumber(product.price_min)}
            {product.price_max > product.price_min && (
              <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 500, marginLeft: 3 }}>起</span>
            )}
          </span>
          <span className="sold">已售 {product.sales_count}</span>
        </div>
      </div>
    </article>
  );
}
