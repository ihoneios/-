import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Check, ShoppingCart, Trash2 } from "lucide-react";

import { ApiError } from "@/api/http";
import { cartApi } from "@/api/cart";
import { catalogApi } from "@/api/catalog";
import { QuantityStepper } from "@/components/storefront/QuantityStepper";
import { ErrorBlock, ImageWithFallback, Skeleton } from "@/components/ui";
import { INVALID_REASON_LABEL } from "@/lib/constants";
import { formatYuan, formatYuanNumber } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { useAuthStore } from "@/stores/auth";
import { guestMaxQuantity, useGuestCartStore, type GuestCartItem } from "@/stores/guestCart";
import { toast } from "@/stores/toast";
import type { CartItemView, CartView } from "@/types";

const LOW_STOCK_LIMIT = 5;

interface Row {
  key: string;
  itemId: number | null;
  skuId: number;
  productId: number;
  title: string;
  cover: string;
  specs: string;
  price: number;
  quantity: number;
  maxQty: number;
  stock: number;
  unlimitedStock: boolean;
  saleMode: "in_stock" | "presale";
  estimatedShipAt: string | null;
  valid: boolean;
  invalidReason: string | null;
}

function guestInvalidReason(it: GuestCartItem, nowMs: number): string | null {
  if (it.sale_mode === "presale" && it.presale_end_at && new Date(it.presale_end_at).getTime() <= nowMs) {
    return "presale_ended";
  }
  if (!it.unlimited_stock && it.stock <= 0) return "sold_out";
  return null;
}

function reasonLabel(reason: string | null): string {
  if (!reason) return "已失效";
  return (INVALID_REASON_LABEL as Record<string, string>)[reason] || "已失效";
}

function invalidTagText(reason: string | null): string {
  if (reason === "presale_ended") return "已截单";
  if (reason === "sold_out") return "已售罄";
  return "已下架";
}

export function CartPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const guestItems = useGuestCartStore((s) => s.items);
  const guestUpdate = useGuestCartStore((s) => s.updateQuantity);
  const guestRemove = useGuestCartStore((s) => s.removeItem);
  const [guestSelected, setGuestSelected] = useState<Record<number, boolean>>({});

  const { data: settings } = useQuery({
    queryKey: ["public-settings"],
    queryFn: catalogApi.publicSettings,
    staleTime: 5 * 60_000,
  });

  const cartQuery = useQuery({
    queryKey: ["cart"],
    queryFn: cartApi.get,
    enabled: !!user,
    staleTime: 15_000,
  });

  const setCartData = (data: CartView) => queryClient.setQueryData(["cart"], data);

  const updateMutation = useMutation({
    mutationFn: (vars: { id: number; quantity?: number; selected?: boolean }) =>
      cartApi.update(vars.id, { quantity: vars.quantity, selected: vars.selected }),
    onSuccess: setCartData,
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : "更新购物车失败，请稍后重试");
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
  });
  const removeMutation = useMutation({
    mutationFn: (id: number) => cartApi.remove(id),
    onSuccess: (data) => {
      setCartData(data);
      toast.success("已从购物车移除");
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : "删除失败，请稍后重试");
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
  });
  const clearInvalidMutation = useMutation({
    mutationFn: cartApi.clearInvalid,
    onSuccess: (data) => {
      setCartData(data);
      toast.success("已清空失效商品");
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : "操作失败，请稍后重试");
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
  });

  const rows: Row[] = useMemo(() => {
    if (user) {
      const items = cartQuery.data?.items ?? [];
      return items.map((it: CartItemView) => ({
        key: `s-${it.id}`,
        itemId: it.id,
        skuId: it.sku_id,
        productId: it.product_id,
        title: it.title,
        cover: it.cover_url,
        specs: it.specs_text,
        price: it.price,
        quantity: it.quantity,
        maxQty: it.unlimited_stock ? 99 : Math.min(99, Math.max(1, it.stock)),
        stock: it.stock,
        unlimitedStock: it.unlimited_stock,
        saleMode: it.sale_mode,
        estimatedShipAt: it.estimated_ship_at,
        valid: it.valid,
        invalidReason: it.invalid_reason,
      }));
    }
    const nowMs = Date.now();
    return guestItems.map((it) => {
      const reason = guestInvalidReason(it, nowMs);
      return {
        key: `g-${it.sku_id}`,
        itemId: null,
        skuId: it.sku_id,
        productId: it.product_id,
        title: it.title,
        cover: it.cover_url,
        specs: it.specs_text,
        price: it.price,
        quantity: it.quantity,
        maxQty: Math.max(1, guestMaxQuantity(it)),
        stock: it.stock,
        unlimitedStock: it.unlimited_stock,
        saleMode: it.sale_mode,
        estimatedShipAt: it.estimated_ship_at,
        valid: reason === null,
        invalidReason: reason,
      };
    });
  }, [user, cartQuery.data, guestItems]);

  const selectedMap = (row: Row): boolean => {
    if (!row.valid) return false;
    if (user) {
      const it = cartQuery.data?.items.find((x) => x.id === row.itemId);
      return it?.selected ?? false;
    }
    return guestSelected[row.skuId] ?? true;
  };

  if (user && cartQuery.isLoading) {
    return (
      <div className="container">
        <div className="page-head">
          <h1>购物车</h1>
        </div>
        <div className="cart-layout">
          <div className="cart-list">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="mb-3 h-[104px] w-full rounded-[16px]" />
            ))}
          </div>
          <Skeleton className="h-[300px] w-full rounded-[18px]" />
        </div>
      </div>
    );
  }

  if (user && cartQuery.isError) {
    return (
      <div className="container" style={{ padding: "28px 0" }}>
        <ErrorBlock message="购物车加载失败，请稍后重试" onRetry={() => void cartQuery.refetch()} />
      </div>
    );
  }

  const validRows = rows.filter((r) => r.valid);
  const invalidRows = rows.filter((r) => !r.valid);
  const selectedRows = validRows.filter((r) => selectedMap(r));
  const allChecked = validRows.length > 0 && validRows.every((r) => selectedMap(r));
  const invalidCount = user ? (cartQuery.data?.invalid_count ?? invalidRows.length) : invalidRows.length;
  const totalQty = rows.reduce((s, r) => s + r.quantity, 0);
  const selQty = selectedRows.reduce((s, r) => s + r.quantity, 0);

  const threshold =
    user && cartQuery.data ? cartQuery.data.free_shipping_threshold : (settings?.free_shipping_threshold ?? 9900);
  const shippingRule =
    user && cartQuery.data ? cartQuery.data.shipping_fee_rule : (settings?.shipping_fee ?? 800);

  const goods = user && cartQuery.data
    ? cartQuery.data.selected_goods_amount
    : selectedRows.reduce((s, r) => s + r.price * r.quantity, 0);
  const shipping = goods <= 0 ? 0 : goods >= threshold ? 0 : shippingRule;
  const total = goods + shipping;
  const progress = threshold > 0 ? Math.min(100, Math.round((goods / threshold) * 100)) : 100;

  const toggleItem = (row: Row, checked: boolean) => {
    if (!row.valid) return;
    if (user && row.itemId !== null) {
      if (updateMutation.isPending) return;
      updateMutation.mutate({ id: row.itemId, selected: checked });
    } else {
      setGuestSelected((prev) => ({ ...prev, [row.skuId]: checked }));
    }
  };

  const toggleAll = (checked: boolean) => {
    if (user) {
      validRows.forEach((row) => {
        if (row.itemId !== null && selectedMap(row) !== checked) {
          updateMutation.mutate({ id: row.itemId, selected: checked });
        }
      });
    } else {
      const next: Record<number, boolean> = { ...guestSelected };
      validRows.forEach((row) => {
        next[row.skuId] = checked;
      });
      setGuestSelected(next);
    }
  };

  const changeQty = (row: Row, next: number) => {
    if (next < 1 || next > row.maxQty) return;
    if (user && row.itemId !== null) {
      if (updateMutation.isPending) return;
      updateMutation.mutate({ id: row.itemId, quantity: next });
    } else {
      const res = guestUpdate(row.skuId, next);
      if (!res.ok) toast.error(res.message || "数量更新失败");
    }
  };

  const removeRow = (row: Row) => {
    if (user && row.itemId !== null) {
      if (removeMutation.isPending) return;
      removeMutation.mutate(row.itemId);
    } else {
      guestRemove(row.skuId);
      toast.success("已从购物车移除");
    }
  };

  const goCheckout = () => {
    if (selectedRows.length === 0) {
      toast.info("请先勾选可结算的商品");
      return;
    }
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent("/checkout")}`);
      return;
    }
    navigate("/checkout");
  };

  const renderRow = (row: Row) => {
    const checked = selectedMap(row);
    const subtotal = row.price * row.quantity;
    if (!row.valid) {
      const label = reasonLabel(row.invalidReason);
      return (
        <div className="cart-item invalid" key={row.key}>
          <input className="chk" type="checkbox" disabled aria-label="失效商品不可选择" />
          <div className="cart-thumb" onClick={() => navigate(`/products/${row.productId}`)}>
            <ImageWithFallback src={row.cover} alt="失效商品占位图" className="h-full w-full" />
          </div>
          <div className="cart-info">
            <div className="t" style={{ cursor: "default" }}>
              {row.title}
            </div>
            <div className="spec">{row.specs || "—"}</div>
            <div className="warn">
              <AlertTriangle size={13} /> {label}，不可结算
            </div>
          </div>
          <div className="cart-ops">
            <span className="tag tag-muted">{invalidTagText(row.invalidReason)}</span>
            <button type="button" className="del" onClick={() => removeRow(row)}>
              <Trash2 size={14} /> 删除
            </button>
          </div>
        </div>
      );
    }
    const lowStock = !row.unlimitedStock && row.stock <= LOW_STOCK_LIMIT;
    return (
      <div className="cart-item" key={row.key}>
        <input
          className="chk"
          type="checkbox"
          checked={checked}
          onChange={(e) => toggleItem(row, e.target.checked)}
          aria-label={`选择 ${row.title}`}
        />
        <div className="cart-thumb" onClick={() => navigate(`/products/${row.productId}`)}>
          <ImageWithFallback src={row.cover} alt={`${row.title} 占位图`} className="h-full w-full" />
        </div>
        <div className="cart-info">
          <div className="t" style={{ cursor: "pointer" }} onClick={() => navigate(`/products/${row.productId}`)}>
            {row.title}
          </div>
          <div className="spec">{row.specs}</div>
          <div className="price-line">
            <span className="price" style={{ fontSize: 17 }}>
              <small>¥</small>
              {formatYuanNumber(row.price)}
            </span>
            {row.saleMode === "presale" ? (
              <>
                <span className="tag tag-presale">预售</span>
                {row.estimatedShipAt && (
                  <span style={{ fontSize: 11.5, color: "var(--muted)" }}>
                    预计 {formatDate(row.estimatedShipAt)} 发货
                  </span>
                )}
              </>
            ) : (
              <span className="tag tag-green">现货</span>
            )}
            {lowStock && <span className="tag tag-warn">仅剩 {row.stock} 件</span>}
          </div>
        </div>
        <div className="cart-ops">
          <span className="line-total">{formatYuan(subtotal)}</span>
          <QuantityStepper size="sm" value={row.quantity} max={row.maxQty} onChange={(v) => changeQty(row, v)} />
          <button type="button" className="del" onClick={() => removeRow(row)}>
            <Trash2 size={14} /> 删除
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="container">
      <div className="page-head">
        <h1>
          购物车{" "}
          <span style={{ fontSize: 14, color: "var(--muted)", fontWeight: 500 }}>共 {totalQty} 件</span>
        </h1>
        <p>
          {invalidCount > 0
            ? `有 ${invalidCount} 件商品已失效，已自动置灰且不可结算`
            : `勾选要结算的商品，满 ¥${formatYuanNumber(threshold)} 包邮`}
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="empty">
          <div className="e-ico">
            <ShoppingCart size={34} />
          </div>
          <b>购物车还是空的</b>
          <p>去周边商城挑几件喜欢的周边吧</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/products")}>
            去逛逛
          </button>
        </div>
      ) : (
        <div className="cart-layout">
          <div>
            <div className="cart-list">{rows.map(renderRow)}</div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                marginTop: 12,
                flexWrap: "wrap",
              }}
            >
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 13,
                  color: "var(--ink2)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  className="chk"
                  style={{ width: 18, height: 18, accentColor: "var(--brand)" }}
                  checked={allChecked}
                  onChange={(e) => toggleAll(e.target.checked)}
                />{" "}
                全选（仅可售商品）
              </label>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                {user && invalidRows.length > 0 && (
                  <button
                    type="button"
                    className="link-more"
                    disabled={clearInvalidMutation.isPending}
                    onClick={() => clearInvalidMutation.mutate()}
                  >
                    清空失效商品
                  </button>
                )}
                <span style={{ fontSize: 12, color: "var(--muted)" }}>
                  购物车最多保留 200 条 · 同一 SKU 自动合并
                </span>
              </div>
            </div>
          </div>

          <aside className="cart-summary">
            <h3>结算信息</h3>
            <div className="ship-progress">
              <p>
                {goods >= threshold ? (
                  <>
                    已享包邮 <Check size={13} />
                  </>
                ) : goods > 0 ? (
                  <>
                    再买 <b style={{ color: "#E02D5B" }}>{formatYuan(threshold - goods)}</b> 即可包邮
                  </>
                ) : (
                  `满 ¥${formatYuanNumber(threshold)} 包邮`
                )}
              </p>
              <div className="bar">
                <i style={{ width: `${progress}%` }} />
              </div>
            </div>
            <div className="sum-row">
              <span>已选商品</span>
              <b>{selQty} 件</b>
            </div>
            <div className="sum-row">
              <span>商品小计</span>
              <b>{formatYuan(goods)}</b>
            </div>
            <div className="sum-row">
              <span>运费{goods >= threshold && goods > 0 ? "（已免）" : ""}</span>
              <b>{goods === 0 ? "—" : formatYuan(shipping)}</b>
            </div>
            <div className="sum-row total">
              <span>应付合计</span>
              <b>{formatYuan(total)}</b>
            </div>
            <div className="summary-btns">
              <button
                type="button"
                className="btn btn-primary btn-lg btn-block"
                onClick={goCheckout}
                disabled={selectedRows.length === 0}
              >
                去结算{selectedRows.length > 0 ? `（${selQty}）` : ""}
              </button>
              <button type="button" className="btn btn-outline btn-block" onClick={() => navigate("/products")}>
                继续逛逛
              </button>
            </div>
            <p style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.7, marginTop: 12 }}>
              金额以结算页服务端试算为准；提交订单后 15 分钟内完成模拟支付，超时自动关闭并回补库存。
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
