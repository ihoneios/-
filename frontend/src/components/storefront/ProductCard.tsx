import { Link } from "react-router-dom";
import { Flame, ShoppingBag } from "lucide-react";
import clsx from "clsx";
import type { ProductCard as ProductCardType } from "@/types";
import { FenToYuanRange, formatMonth } from "./format";
import { ImageWithFallback } from "@/components/ui";
import { ProductTypeTag, SaleModeBadge } from "./Badges";

export function ProductCard({ product, className }: { product: ProductCardType; className?: string }) {
  return (
    <Link
      to={`/products/${product.id}`}
      className={clsx(
        "group flex flex-col overflow-hidden rounded-card bg-white shadow-soft transition hover:-translate-y-0.5 hover:shadow-md",
        className,
      )}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-brand-soft">
        <ImageWithFallback
          src={product.cover_url}
          alt={product.title}
          className="h-full w-full transition duration-300 group-hover:scale-[1.03]"
        />
        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          <ProductTypeTag type={product.product_type} className="bg-white/95 shadow-sm backdrop-blur" />
        </div>
        <div className="absolute right-2 top-2">
          <SaleModeBadge mode={product.sale_mode} className="bg-white/95 shadow-sm backdrop-blur" />
        </div>
        {product.sold_out && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/45">
            <span className="rounded-full bg-white/95 px-4 py-1.5 text-sm font-semibold text-ink">已售罄</span>
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col p-2.5 sm:p-3">
        <div className="line-clamp-2 min-h-[2.6em] text-sm font-medium leading-[1.35] text-ink">
          {product.title}
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
          <FenToYuanRange min={product.price_min} max={product.price_max} />
          {product.original_price && product.original_price > product.price_max && (
            <span className="text-xs text-ink-muted line-through">
              ¥{(product.original_price / 100).toFixed(2)}
            </span>
          )}
        </div>
        {product.sale_mode === "presale" && product.estimated_ship_at && (
          <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-accent">
            <ShoppingBag className="h-3 w-3" />
            预计 {formatMonth(product.estimated_ship_at)}发货
          </div>
        )}
        <div className="mt-auto flex items-center justify-between pt-2 text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-0.5">
            <Flame className="h-3 w-3" />
            已售 {product.sales_count}
          </span>
          {product.ip && <span className="max-w-[55%] truncate">{product.ip.name}</span>}
        </div>
      </div>
    </Link>
  );
}
