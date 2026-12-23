import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, MapPin, Plus, TicketPercent } from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { addressApi } from "@/api/addresses";
import { cartApi } from "@/api/cart";
import { orderApi, type OrderPreviewPayload } from "@/api/orders";
import { EmptyState, ErrorBlock, ImageWithFallback, Modal, PriceText, Skeleton, Spinner } from "@/components/ui";
import { AddressFormSheet } from "@/components/storefront/AddressFormSheet";
import { SaleModeBadge } from "@/components/storefront/Badges";
import { formatMonth } from "@/components/storefront/format";
import { toast } from "@/stores/toast";
import { formatYuan } from "@/lib/money";
import type { Address } from "@/types";

interface StockIssue {
  sku_id: number;
  product_id?: number;
  title?: string;
  available: number;
  requested?: number;
}

function makeToken(key: string): string {
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const token =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `t-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(key, token);
    return token;
  } catch {
    return `t-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function CheckoutPage() {
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const mode = sp.get("mode") === "buy" ? "buy" : "cart";
  const skuId = Number(sp.get("sku_id") || 0);
  const buyQty = Math.min(99, Math.max(1, Number(sp.get("quantity") || 1) || 1));
  const sourceValid = mode === "cart" || (Number.isInteger(skuId) && skuId > 0);

  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [buyerNote, setBuyerNote] = useState("");
  const [issueModal, setIssueModal] = useState<{ kind: "stock" | "other"; title: string; message: string; items?: StockIssue[] } | null>(null);

  const tokenKey = `acg_checkout_token:${mode}:${mode === "buy" ? skuId : "cart"}`;
  const tokenRef = useRef<string | null>(null);

  // 购物车结算时先确认有勾选的有效商品，避免空购物车直接调用试算接口
  const { data: cartData, isLoading: cartLoading } = useQuery({
    queryKey: ["cart"],
    queryFn: cartApi.get,
    enabled: mode === "cart",
  });
  const cartHasSelection =
    mode !== "cart" || (!!cartData && cartData.items.some((i) => i.valid && i.selected));

  const { data: addresses, isLoading: addrLoading, isError: addrError, refetch: refetchAddr } = useQuery({
    queryKey: ["addresses"],
    queryFn: addressApi.list,
  });

  useEffect(() => {
    if (!addresses || addresses.length === 0) return;
    if (selectedAddressId !== null && addresses.some((a) => a.id === selectedAddressId)) return;
    const def = addresses.find((a) => a.is_default) ?? addresses[0];
    setSelectedAddressId(def.id);
  }, [addresses, selectedAddressId]);

  const selectedAddress = useMemo(
    () => addresses?.find((a) => a.id === selectedAddressId) ?? null,
    [addresses, selectedAddressId],
  );

  const payload: OrderPreviewPayload = useMemo(() => {
    if (mode === "buy") {
      return {
        address_id: selectedAddressId ?? undefined,
        buy_now_items: [{ sku_id: skuId, quantity: buyQty }],
      };
    }
    return { address_id: selectedAddressId ?? undefined };
  }, [mode, selectedAddressId, skuId, buyQty]);

  const {
    data: preview,
    isLoading: previewLoading,
    isError: previewError,
    error: previewErrorObj,
    refetch: refetchPreview,
    isFetching: previewFetching,
  } = useQuery({
    queryKey: ["order-preview", payload],
    queryFn: () => orderApi.preview(payload),
    enabled: sourceValid && cartHasSelection,
    retry: false,
  });

  const previewErr = previewErrorObj instanceof ApiError ? previewErrorObj : null;
  const previewStockIssues: StockIssue[] = useMemo(() => {
    if (previewErr?.code === "SKU_OUT_OF_STOCK" && Array.isArray(previewErr.details)) {
      return previewErr.details as StockIssue[];
    }
    return [];
  }, [previewErr]);

  const submitMutation = useMutation({
    mutationFn: (clientToken: string) => {
      if (selectedAddressId === null) throw new ApiError(400, "VALIDATION_ERROR", "请选择收货地址");
      return orderApi.create({
        ...payload,
        address_id: selectedAddressId,
        buyer_note: buyerNote.trim() || undefined,
        client_token: clientToken,
      });
    },
    onSuccess: (order) => {
      try {
        sessionStorage.removeItem(tokenKey);
      } catch {
        // 忽略
      }
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast.success("订单提交成功，请在有效期内完成支付");
      navigate(`/pay/${order.order_no}`, { replace: true });
    },
    onError: (err) => {
      const e = err instanceof ApiError ? err : null;
      if (e?.code === "SKU_OUT_OF_STOCK") {
        const list = Array.isArray(e.details) ? (e.details as StockIssue[]) : [];
        setIssueModal({
          kind: "stock",
          title: "部分商品库存不足",
          message: "以下商品的可售数量已发生变化，请返回购物车调整或重新试算。",
          items: list,
        });
      } else if (e?.code === "PRODUCT_NOT_ON_SALE" || e?.code === "CART_ITEM_NOT_FOUND" || e?.code === "SKU_NOT_FOUND") {
        setIssueModal({
          kind: "other",
          title: e.code === "PRODUCT_NOT_ON_SALE" ? "部分商品已下架" : "商品信息已变化",
          message: e.message,
        });
      } else {
        toast.error(e?.message || "提交订单失败，请稍后重试");
      }
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
  });

  const handleSubmit = () => {
    if (!preview || !selectedAddressId || submitMutation.isPending) return;
    if (!tokenRef.current) tokenRef.current = makeToken(tokenKey);
    submitMutation.mutate(tokenRef.current);
  };

  const handleRetryPreview = () => {
    setIssueModal(null);
    void refetchPreview();
    void queryClient.invalidateQueries({ queryKey: ["cart"] });
  };

  const goBackToCart = () => {
    setIssueModal(null);
    if (mode === "buy" && skuId) navigate(`/products/${preview?.items[0]?.product_id ?? ""}`);
    else navigate("/cart");
  };

  const onAddressSaved = (saved: Address) => {
    queryClient.setQueryData<Address[]>(["addresses"], (old) => {
      if (!old) return [saved];
      if (old.some((a) => a.id === saved.id)) {
        return old
          .map((a) => (a.id === saved.id ? saved : saved.is_default ? { ...a, is_default: false } : a))
          .sort((a, b) => Number(b.is_default) - Number(a.is_default));
      }
      return [saved, ...old.map((a) => (saved.is_default ? { ...a, is_default: false } : a))];
    });
    setSelectedAddressId(saved.id);
    setFormOpen(false);
    setEditingAddress(null);
    void queryClient.invalidateQueries({ queryKey: ["addresses"] });
  };

  if (!sourceValid) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <EmptyState
          title="结算信息有误"
          description="缺少商品信息，请从商品详情或购物车重新进入结算"
          action={
            <Link to="/products" className="btn-primary">
              去逛逛
            </Link>
          }
        />
      </div>
    );
  }

  const items = preview?.items ?? [];
  const cartPending = mode === "cart" && cartLoading;
  const cartEmpty = mode === "cart" && !cartLoading && !cartHasSelection;
  const emptySelection = cartEmpty || previewErr?.code === "VALIDATION_ERROR";
  const totalQty = items.reduce((s, i) => s + i.quantity, 0);
  const freeShipNote = (() => {
    if (!preview || preview.shipping_fee !== 0) return "";
    if (preview.shipping_fee_rule === 0) return "已免运费（统一运费为 0）";
    if (preview.free_shipping_threshold > 0 && preview.goods_amount >= preview.free_shipping_threshold) {
      return "已免运费（满额包邮）";
    }
    return "已免运费";
  })();

  const submitDisabled =
    !selectedAddressId || !preview || items.length === 0 || previewLoading || previewFetching || submitMutation.isPending;

  return (
    <div className="mx-auto max-w-3xl px-4 pb-36 pt-4 sm:px-6 sm:py-6 md:pb-8">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">确认订单</h1>
        {mode === "cart" ? (
          <Link to="/cart" className="text-sm text-ink-muted hover:text-brand">
            返回购物车
          </Link>
        ) : (
          <Link to="/products" className="text-sm text-ink-muted hover:text-brand">
            继续逛逛
          </Link>
        )}
      </div>

      {/* 收货地址 */}
      <section className="card mb-3 p-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <MapPin className="h-4 w-4 text-brand" />
            收货地址
          </h2>
          <span className="text-xs text-ink-muted">{mode === "buy" ? "立即购买" : "购物车结算"}</span>
        </div>
        {addrLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : addrError ? (
          <div className="text-sm text-danger">
            地址加载失败，<button type="button" className="underline" onClick={() => void refetchAddr()}>重试</button>
          </div>
        ) : !addresses || addresses.length === 0 ? (
          <button
            type="button"
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand/50 py-4 text-sm font-medium text-brand hover:bg-brand-soft"
            onClick={() => {
              setEditingAddress(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            添加收货地址
          </button>
        ) : selectedAddress ? (
          <button
            type="button"
            className="flex w-full items-center gap-3 rounded-xl bg-page px-3.5 py-3 text-left transition hover:bg-brand-soft"
            onClick={() => setPickerOpen(true)}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                {selectedAddress.receiver_name}
                <span className="font-normal text-ink-muted">{selectedAddress.phone}</span>
                {selectedAddress.is_default && <span className="chip bg-brand-soft px-1.5 py-0 text-[11px] text-brand">默认</span>}
              </div>
              <div className="mt-1 text-sm leading-5 text-ink-muted">
                {selectedAddress.province}
                {selectedAddress.city}
                {selectedAddress.district} {selectedAddress.detail}
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" />
          </button>
        ) : (
          <Skeleton className="h-16 w-full" />
        )}
      </section>

      {/* 商品清单 / 预览状态 */}
      <section className="card mb-3 p-4">
        <h2 className="mb-3 text-sm font-semibold">商品清单</h2>
        {previewLoading || cartPending ? (
          <div className="space-y-3">
            {Array.from({ length: 2 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
        ) : emptySelection ? (
          <div className="py-4">
            <EmptyState
              title={cartEmpty ? "购物车还没有可结算的商品" : "还没有勾选要结算的商品"}
              description="请先去购物车勾选商品，或直接购买商品"
              action={
                <div className="flex gap-2">
                  <Link to="/cart" className="btn-primary">
                    去购物车
                  </Link>
                  <Link to="/products" className="btn-outline">
                    去逛逛
                  </Link>
                </div>
              }
            />
          </div>
        ) : previewError ? (
          <div className="py-4">
            {previewErr?.code === "SKU_OUT_OF_STOCK" ? (
              <div className="rounded-2xl bg-red-50 p-4">
                <div className="mb-2 text-sm font-semibold text-danger">部分商品库存不足</div>
                <ul className="mb-3 space-y-1 text-sm text-ink">
                  {(previewStockIssues.length > 0 ? previewStockIssues : []).map((it) => (
                    <li key={it.sku_id}>
                      {it.title || `SKU #${it.sku_id}`}：需要 {it.requested ?? "-"} 件，可售 {it.available} 件
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-primary" onClick={goBackToCart}>
                    {mode === "cart" ? "返回购物车" : "返回商品页"}
                  </button>
                  <button type="button" className="btn-outline" onClick={handleRetryPreview}>
                    重新试算
                  </button>
                </div>
              </div>
            ) : (
              <ErrorBlock
                message={previewErr?.message || "结算信息加载失败"}
                onRetry={() => void refetchPreview()}
              />
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div key={item.sku_id} className="flex gap-3">
                <Link
                  to={`/products/${item.product_id}`}
                  className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-brand-soft"
                >
                  <ImageWithFallback src={item.image_url} alt={item.title} className="h-full w-full" />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-2 text-sm font-medium leading-5">{item.title}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                    <span className="rounded bg-page px-1.5 py-0.5">{item.specs_text || "默认规格"}</span>
                    <SaleModeBadge mode={item.sale_mode} className="px-1.5 py-0 text-[11px]" />
                  </div>
                  {item.sale_mode === "presale" && item.estimated_ship_at && (
                    <div className="mt-1 text-xs text-accent">
                      预计 {item.estimated_ship_at}（{formatMonth(item.estimated_ship_at)}）发货
                    </div>
                  )}
                  <div className="mt-1 flex items-center justify-between text-sm">
                    <span className="text-ink-muted">
                      {formatYuan(item.unit_price)} × {item.quantity}
                    </span>
                    <PriceText value={item.subtotal} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 买家备注 */}
      <section className="card mb-3 p-4">
        <div className="mb-2 flex items-center justify-between">
          <label htmlFor="buyer-note" className="text-sm font-semibold">
            买家备注
          </label>
          <span className="text-xs text-ink-muted">{buyerNote.length}/200</span>
        </div>
        <textarea
          id="buyer-note"
          className="input min-h-[72px]"
          placeholder="选填：如包装要求、发货提醒等（最多 200 字）"
          maxLength={200}
          value={buyerNote}
          onChange={(e) => setBuyerNote(e.target.value)}
        />
      </section>

      {/* 金额明细 */}
      <section className="card p-4">
        <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold">
          <TicketPercent className="h-4 w-4 text-brand" />
          金额明细
        </h2>
        {emptySelection ? (
          <div className="py-2 text-sm text-ink-muted">暂无结算商品</div>
        ) : previewLoading || cartPending || previewError || !preview ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-6 w-1/2" />
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-muted">商品小计（共 {totalQty} 件）</span>
              <span>{formatYuan(preview.goods_amount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">运费</span>
              <span className={clsx(preview.shipping_fee === 0 && "text-success")}>
                {preview.shipping_fee === 0 ? freeShipNote || "已免运费" : formatYuan(preview.shipping_fee)}
              </span>
            </div>
            {preview.shipping_fee > 0 && preview.free_shipping_threshold > 0 && (
              <div className="text-xs text-ink-muted">
                满 {formatYuan(preview.free_shipping_threshold)} 包邮，还差{" "}
                {formatYuan(Math.max(0, preview.free_shipping_threshold - preview.goods_amount))}
              </div>
            )}
            <div className="flex items-baseline justify-between border-t border-line pt-3">
              <span className="font-medium">应付合计</span>
              <PriceText value={preview.payable_amount} size="lg" />
            </div>
            <p className="text-xs text-ink-muted">最终金额以提交时服务端计算为准，提交后请在规定时间内完成支付。</p>
          </div>
        )}
      </section>

      {/* 底部提交栏 */}
      <div className="safe-bottom fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom,0px))] z-20 border-t border-line bg-white/95 px-4 py-2.5 backdrop-blur md:static md:mt-4 md:rounded-card md:border-0 md:p-4 md:shadow-soft">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <div className="min-w-0 flex-1 leading-tight">
            {!selectedAddressId && addresses && addresses.length > 0 && (
              <div className="mb-0.5 text-xs text-warning">请先选择收货地址</div>
            )}
            {addresses && addresses.length === 0 && (
              <div className="mb-0.5 text-xs text-warning">请先添加收货地址</div>
            )}
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs text-ink-muted">应付</span>
              <PriceText value={preview?.payable_amount ?? 0} size="lg" />
            </div>
          </div>
          <button
            type="button"
            className="btn-primary min-h-[44px] shrink-0 px-7"
            disabled={submitDisabled}
            onClick={handleSubmit}
          >
            {submitMutation.isPending ? <Spinner className="h-4 w-4" /> : null}
            {submitMutation.isPending ? "提交中…" : "提交订单"}
          </button>
        </div>
      </div>

      {/* 地址选择弹层 */}
      <Modal open={pickerOpen} onClose={() => setPickerOpen(false)} title="选择收货地址" variant="sheet">
        <div className="space-y-2.5">
          {(addresses ?? []).map((addr) => {
            const active = addr.id === selectedAddressId;
            return (
              <div
                key={addr.id}
                className={clsx(
                  "flex items-start gap-3 rounded-xl border p-3",
                  active ? "border-brand bg-brand-soft/60" : "border-line bg-white",
                )}
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => {
                    setSelectedAddressId(addr.id);
                    setPickerOpen(false);
                  }}
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    {addr.receiver_name}
                    <span className="font-normal text-ink-muted">{addr.phone}</span>
                    {addr.is_default && <span className="chip bg-brand-soft px-1.5 py-0 text-[11px] text-brand">默认</span>}
                    {active && <span className="chip bg-brand px-1.5 py-0 text-[11px] text-white">当前</span>}
                  </div>
                  <div className="mt-1 text-sm leading-5 text-ink-muted">
                    {addr.province}
                    {addr.city}
                    {addr.district} {addr.detail}
                    {addr.postal_code ? `（${addr.postal_code}）` : ""}
                  </div>
                </button>
                <button
                  type="button"
                  className="shrink-0 rounded-full border border-line bg-white px-2.5 py-1 text-xs text-ink-muted hover:text-brand"
                  onClick={() => {
                    setEditingAddress(addr);
                    setPickerOpen(false);
                    setFormOpen(true);
                  }}
                >
                  编辑
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand/50 py-3 text-sm font-medium text-brand hover:bg-brand-soft"
            onClick={() => {
              setEditingAddress(null);
              setPickerOpen(false);
              setFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            新增收货地址
          </button>
        </div>
      </Modal>

      <AddressFormSheet
        open={formOpen}
        initial={editingAddress}
        onClose={() => {
          setFormOpen(false);
          setEditingAddress(null);
        }}
        onSaved={onAddressSaved}
      />

      {/* 缺货 / 失效提示弹层 */}
      <Modal
        open={!!issueModal}
        onClose={() => setIssueModal(null)}
        title={issueModal?.title}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setIssueModal(null)}>
              关闭
            </button>
            <button type="button" className="btn-outline" onClick={handleRetryPreview}>
              重新试算
            </button>
            <button type="button" className="btn-primary" onClick={goBackToCart}>
              {mode === "cart" ? "返回购物车" : "返回商品页"}
            </button>
          </>
        }
      >
        <p className="text-sm leading-6 text-ink-muted">{issueModal?.message}</p>
        {issueModal?.items && issueModal.items.length > 0 && (
          <ul className="mt-3 space-y-1.5 rounded-xl bg-page p-3 text-sm">
            {issueModal.items.map((it) => (
              <li key={it.sku_id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{it.title || `SKU #${it.sku_id}`}</span>
                <span className="shrink-0 text-xs text-danger">
                  可售 {it.available}
                  {it.requested !== undefined ? ` / 需要 ${it.requested}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
