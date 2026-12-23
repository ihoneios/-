import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Trash2 } from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { cartApi } from "@/api/cart";
import { catalogApi } from "@/api/catalog";
import { EmptyState, ErrorBlock, ImageWithFallback, PriceText, Skeleton } from "@/components/ui";
import { SaleModeBadge } from "@/components/storefront/Badges";
import { QuantityStepper } from "@/components/storefront/QuantityStepper";
import { useAuthStore } from "@/stores/auth";
import { guestMaxQuantity, useGuestCartStore } from "@/stores/guestCart";
import { toast } from "@/stores/toast";
import { formatYuan } from "@/lib/money";
import { INVALID_REASON_LABEL, SALE_MODE_LABEL } from "@/lib/constants";
import type { CartItemView, CartView } from "@/types";

function recalcCart(cart: CartView, items: CartItemView[]): CartView {
  const validSelected = items.filter((i) => i.valid && i.selected);
  const selected_quantity = validSelected.reduce((s, i) => s + i.quantity, 0);
  const selected_goods_amount = validSelected.reduce((s, i) => s + i.price * i.quantity, 0);
  let estimated_shipping_fee = 0;
  if (selected_quantity > 0) {
    if (cart.free_shipping_threshold > 0 && selected_goods_amount >= cart.free_shipping_threshold) {
      estimated_shipping_fee = 0;
    } else {
      estimated_shipping_fee = cart.shipping_fee_rule;
    }
  }
  return {
    ...cart,
    items,
    selected_quantity,
    selected_goods_amount,
    estimated_shipping_fee,
    invalid_count: items.filter((i) => !i.valid).length,
  };
}

function CheckBox({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label || "选择"}
      disabled={disabled}
      onClick={onChange}
      className={clsx(
        "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition",
        checked ? "border-brand bg-brand text-white" : "border-line bg-white",
        disabled && "cursor-not-allowed border-line bg-gray-100",
      )}
    >
      {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
    </button>
  );
}

function shippingHint(selectedQty: number, goods: number, fee: number, threshold: number): string {
  if (selectedQty === 0) return "请选择要结算的商品";
  if (threshold > 0 && goods >= threshold) return "已享包邮";
  if (threshold > 0) return `再买 ${formatYuan(threshold - goods)} 可包邮`;
  if (fee === 0) return "已免运费";
  return `运费 ${formatYuan(fee)}`;
}

function ServerCart() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busyAll, setBusyAll] = useState(false);

  const { data: cart, isLoading, isError, refetch } = useQuery({
    queryKey: ["cart"],
    queryFn: cartApi.get,
  });

  const applyOptimistic = (updater: (items: CartItemView[]) => CartItemView[]) => {
    const prev = queryClient.getQueryData<CartView>(["cart"]);
    if (!prev) return;
    queryClient.setQueryData<CartView>(["cart"], recalcCart(prev, updater(prev.items)));
  };

  const updateMutation = useMutation({
    mutationFn: ({ itemId, payload }: { itemId: number; payload: { quantity?: number; selected?: boolean } }) =>
      cartApi.update(itemId, payload),
    onMutate: async ({ itemId, payload }) => {
      await queryClient.cancelQueries({ queryKey: ["cart"] });
      const prev = queryClient.getQueryData<CartView>(["cart"]);
      applyOptimistic((items) =>
        items.map((it) =>
          it.id === itemId
            ? {
                ...it,
                quantity: payload.quantity ?? it.quantity,
                selected: payload.selected ?? it.selected,
              }
            : it,
        ),
      );
      return { prev };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(["cart"], ctx.prev);
      toast.error(err instanceof ApiError ? err.message : "更新失败，请重试");
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["cart"], data);
    },
  });

  const removeMutation = useMutation({
    mutationFn: (itemId: number) => cartApi.remove(itemId),
    onMutate: async (itemId) => {
      await queryClient.cancelQueries({ queryKey: ["cart"] });
      const prev = queryClient.getQueryData<CartView>(["cart"]);
      applyOptimistic((items) => items.filter((it) => it.id !== itemId));
      return { prev };
    },
    onError: (err, _id, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(["cart"], ctx.prev);
      toast.error(err instanceof ApiError ? err.message : "删除失败，请重试");
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
    onSuccess: (data) => queryClient.setQueryData(["cart"], data),
  });

  const clearInvalidMutation = useMutation({
    mutationFn: () => cartApi.clearInvalid(),
    onSuccess: (data) => {
      queryClient.setQueryData(["cart"], data);
      toast.success("已清除失效商品");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "操作失败"),
  });

  if (isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full" />
        ))}
      </div>
    );
  }
  if (isError || !cart) return <ErrorBlock message="购物车加载失败" onRetry={() => void refetch()} />;
  if (cart.items.length === 0) {
    return (
      <EmptyState
        title="购物车还是空的"
        description="去挑几件喜欢的周边吧"
        action={
          <Link to="/products" className="btn-primary">
            去逛逛
          </Link>
        }
      />
    );
  }

  const validItems = cart.items.filter((i) => i.valid);
  const allSelected = validItems.length > 0 && validItems.every((i) => i.selected);
  const someSelected = validItems.some((i) => i.selected);

  const toggleAll = async () => {
    if (busyAll) return;
    const target = !allSelected;
    const changed = validItems.filter((i) => i.selected !== target);
    if (changed.length === 0) return;
    setBusyAll(true);
    applyOptimistic((items) => items.map((it) => (it.valid ? { ...it, selected: target } : it)));
    try {
      await Promise.all(changed.map((it) => cartApi.update(it.id, { selected: target })));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "操作失败，请重试");
    } finally {
      setBusyAll(false);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    }
  };

  const changeQty = (item: CartItemView, next: number) => {
    if (next === item.quantity) return;
    if (next > 99) {
      toast.error("单件商品最多购买 99 件");
      return;
    }
    if (!item.unlimited_stock && next > item.stock) {
      toast.error(`库存不足，最多可购买 ${Math.min(99, item.stock)} 件`);
      return;
    }
    updateMutation.mutate({ itemId: item.id, payload: { quantity: next } });
  };

  const freeShipText = shippingHint(
    cart.selected_quantity,
    cart.selected_goods_amount,
    cart.estimated_shipping_fee,
    cart.free_shipping_threshold,
  );

  return (
    <>
      {cart.invalid_count > 0 && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span>{cart.invalid_count} 件商品已失效（下架或售罄），不参与结算</span>
          <button
            type="button"
            className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-medium text-amber-800 shadow-sm disabled:opacity-50"
            disabled={clearInvalidMutation.isPending}
            onClick={() => clearInvalidMutation.mutate()}
          >
            清除失效商品
          </button>
        </div>
      )}

      <div className="space-y-3">
        {cart.items.map((item) => {
          const invalid = !item.valid;
          const max = item.unlimited_stock ? 99 : Math.min(99, item.stock);
          return (
            <div
              key={item.id}
              className={clsx("card flex gap-3 p-3 sm:p-4", invalid && "opacity-70")}
            >
              <div className="flex items-start pt-8">
                <CheckBox
                  checked={!invalid && item.selected}
                  disabled={invalid}
                  onChange={() => {
                    if (invalid) return;
                    updateMutation.mutate({ itemId: item.id, payload: { selected: !item.selected } });
                  }}
                  label={`选择 ${item.title}`}
                />
              </div>
              <Link to={`/products/${item.product_id}`} className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-brand-soft sm:h-24 sm:w-24">
                <ImageWithFallback src={item.cover_url} alt={item.title} className="h-full w-full" />
              </Link>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to={`/products/${item.product_id}`}
                    className="line-clamp-2 min-w-0 text-sm font-medium leading-5 hover:text-brand"
                  >
                    {item.title}
                  </Link>
                  <button
                    type="button"
                    aria-label="删除"
                    className="shrink-0 rounded-full p-1.5 text-ink-muted hover:bg-page hover:text-danger"
                    onClick={() => removeMutation.mutate(item.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                  <span className="rounded bg-page px-1.5 py-0.5">{item.specs_text || "默认规格"}</span>
                  {invalid ? (
                    <span className="chip bg-red-50 text-danger">{INVALID_REASON_LABEL[item.invalid_reason || ""] || "已失效"}</span>
                  ) : (
                    <SaleModeBadge mode={item.sale_mode} className="px-1.5 py-0 text-[11px]" />
                  )}
                </div>
                <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-2">
                  <div>
                    <PriceText value={item.price} />
                    {!invalid && !item.unlimited_stock && item.stock <= 5 && (
                      <span className="ml-2 text-xs text-warning">仅剩 {item.stock} 件</span>
                    )}
                  </div>
                  {!invalid ? (
                    <div className="flex items-center gap-2">
                      <QuantityStepper
                        size="sm"
                        value={item.quantity}
                        min={1}
                        max={max}
                        onChange={(v) => changeQty(item, v)}
                      />
                      <span className="hidden w-20 text-right text-sm font-semibold text-ink sm:inline">
                        {formatYuan(item.price * item.quantity)}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-ink-muted">不参与结算</span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 底部结算栏 */}
      <div className="safe-bottom fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] z-20 border-t border-line bg-white/95 px-4 py-2.5 backdrop-blur md:static md:mt-4 md:rounded-card md:border-0 md:p-4 md:shadow-soft">
        <div className="mx-auto flex max-w-[1200px] items-center gap-2.5">
          <button type="button" className="flex shrink-0 items-center gap-1.5 text-sm" onClick={() => void toggleAll()} disabled={busyAll || validItems.length === 0}>
            <CheckBox
              checked={allSelected}
              disabled={busyAll || validItems.length === 0}
              onChange={() => void toggleAll()}
              label="全选"
            />
            <span className={clsx(someSelected && !allSelected && "text-brand")}>全选</span>
          </button>
          <div className="min-w-0 flex-1 text-right leading-tight">
            <div className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5">
              <span className="text-xs text-ink-muted">已选 {cart.selected_quantity} 件</span>
              <span className="text-sm">
                合计 <PriceText value={cart.selected_goods_amount} />
              </span>
            </div>
            <div className={clsx("text-xs", cart.estimated_shipping_fee === 0 && cart.selected_quantity > 0 ? "text-success" : "text-ink-muted")}>
              {freeShipText}
            </div>
          </div>
          <button
            type="button"
            className="btn-primary shrink-0 px-6"
            disabled={cart.selected_quantity === 0}
            onClick={() => navigate("/checkout?mode=cart")}
          >
            去结算
          </button>
        </div>
      </div>
    </>
  );
}

function GuestCart() {
  const navigate = useNavigate();
  const items = useGuestCartStore((s) => s.items);
  const updateQuantity = useGuestCartStore((s) => s.updateQuantity);
  const removeItem = useGuestCartStore((s) => s.removeItem);
  const clear = useGuestCartStore((s) => s.clear);
  const [confirmClear, setConfirmClear] = useState(false);

  const { data: settings } = useQuery({
    queryKey: ["public-settings"],
    queryFn: catalogApi.publicSettings,
    staleTime: 5 * 60 * 1000,
  });

  const totalQty = items.reduce((s, i) => s + i.quantity, 0);
  const goodsAmount = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const fee = settings?.shipping_fee ?? 800;
  const threshold = settings?.free_shipping_threshold ?? 9900;
  const shipping = totalQty > 0 ? (threshold > 0 && goodsAmount >= threshold ? 0 : fee) : 0;

  if (items.length === 0) {
    return (
      <EmptyState
        title="购物车还是空的"
        description="去挑几件喜欢的周边吧，登录后自动合并"
        action={
          <Link to="/products" className="btn-primary">
            去逛逛
          </Link>
        }
      />
    );
  }

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-accent/5 px-4 py-2.5 text-xs text-accent">
        <span>游客购物车：登录后价格与库存以实际为准，已选商品会自动合并</span>
      </div>

      <div className="space-y-3">
        {items.map((item) => {
          const max = guestMaxQuantity(item);
          return (
            <div key={item.sku_id} className="card flex gap-3 p-3 sm:p-4">
              <Link to={`/products/${item.product_id}`} className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-brand-soft sm:h-24 sm:w-24">
                <ImageWithFallback src={item.image_url} alt={item.title} className="h-full w-full" />
              </Link>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/products/${item.product_id}`} className="line-clamp-2 min-w-0 text-sm font-medium leading-5 hover:text-brand">
                    {item.title}
                  </Link>
                  <button
                    type="button"
                    aria-label="删除"
                    className="shrink-0 rounded-full p-1.5 text-ink-muted hover:bg-page hover:text-danger"
                    onClick={() => removeItem(item.sku_id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                  <span className="rounded bg-page px-1.5 py-0.5">{item.specs_text || "默认规格"}</span>
                  <span className="chip bg-emerald-50 px-1.5 py-0 text-[11px] text-emerald-700">
                    {SALE_MODE_LABEL[item.sale_mode]}
                  </span>
                </div>
                <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-2">
                  <PriceText value={item.price} />
                  <div className="flex items-center gap-2">
                    <QuantityStepper
                      size="sm"
                      value={item.quantity}
                      min={1}
                      max={Math.max(1, max)}
                      onChange={(v) => {
                        const res = updateQuantity(item.sku_id, v);
                        if (!res.ok) toast.error(res.message || "数量调整失败");
                      }}
                    />
                    <span className="hidden w-20 text-right text-sm font-semibold text-ink sm:inline">
                      {formatYuan(item.price * item.quantity)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex justify-end">
        {confirmClear ? (
          <div className="flex items-center gap-2 text-xs text-ink-muted">
            确定清空购物车？
            <button type="button" className="font-medium text-danger" onClick={() => { clear(); setConfirmClear(false); }}>
              清空
            </button>
            <button type="button" className="text-accent" onClick={() => setConfirmClear(false)}>
              取消
            </button>
          </div>
        ) : (
          <button type="button" className="text-xs text-ink-muted hover:text-danger" onClick={() => setConfirmClear(true)}>
            清空购物车
          </button>
        )}
      </div>

      <div className="safe-bottom fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] z-20 border-t border-line bg-white/95 px-4 py-2.5 backdrop-blur md:static md:mt-4 md:rounded-card md:border-0 md:p-4 md:shadow-soft">
        <div className="mx-auto flex max-w-[1200px] items-center gap-2.5">
          <div className="min-w-0 flex-1 text-right leading-tight">
            <div className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5">
              <span className="text-xs text-ink-muted">共 {totalQty} 件</span>
              <span className="text-sm">
                合计 <PriceText value={goodsAmount} />
              </span>
            </div>
            <div className={clsx("text-xs", shipping === 0 ? "text-success" : "text-ink-muted")}>
              {shippingHint(totalQty, goodsAmount, shipping, threshold)}
            </div>
          </div>
          <button
            type="button"
            className="btn-primary shrink-0 px-6"
            onClick={() => navigate(`/login?redirect=${encodeURIComponent("/cart")}`)}
          >
            登录后结算
          </button>
        </div>
      </div>
    </>
  );
}

export function CartPage() {
  const user = useAuthStore((s) => s.user);
  return (
    <div className="mx-auto max-w-[1200px] px-4 pb-40 pt-4 sm:px-6 sm:py-6 md:pb-8">
      <h1 className="mb-4 text-xl font-bold">购物车</h1>
      {user ? <ServerCart /> : <GuestCart />}
    </div>
  );
}
