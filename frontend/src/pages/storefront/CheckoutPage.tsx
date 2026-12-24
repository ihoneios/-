import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, Clock, MapPin, Plus, ShoppingCart } from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { addressApi } from "@/api/addresses";
import { orderApi, type OrderCreatePayload, type OrderPreviewPayload } from "@/api/orders";
import { AddressFormSheet } from "@/components/storefront/AddressFormSheet";
import { ErrorBlock, ImageWithFallback, Skeleton, Spinner } from "@/components/ui";
import { formatYuan, formatYuanNumber } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

function makeClientToken(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    // 降级
  }
  return `ct-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const [searchParams] = useSearchParams();
  const isBuy = searchParams.get("mode") === "buy";
  const buySkuId = Number(searchParams.get("sku_id")) || 0;
  const buyQtyRaw = Number(searchParams.get("qty")) || 1;
  const buyQty = Math.max(1, Math.min(99, Math.floor(buyQtyRaw)));
  const buyValid = !isBuy || buySkuId > 0;

  const [selectedAddrId, setSelectedAddrId] = useState<number | null>(null);
  const [addressSheetOpen, setAddressSheetOpen] = useState(false);
  const [note, setNote] = useState("");
  const clientTokenRef = useRef<string>(makeClientToken());

  const addressesQuery = useQuery({
    queryKey: ["addresses"],
    queryFn: addressApi.list,
    enabled: !!user,
    staleTime: 30_000,
  });
  const addresses = useMemo(() => addressesQuery.data ?? [], [addressesQuery.data]);

  useEffect(() => {
    if (addresses.length === 0) {
      setSelectedAddrId(null);
      return;
    }
    setSelectedAddrId((cur) => {
      if (cur && addresses.some((a) => a.id === cur)) return cur;
      const def = addresses.find((a) => a.is_default) ?? addresses[0];
      return def ? def.id : null;
    });
  }, [addresses]);

  const previewPayload: OrderPreviewPayload = useMemo(
    () => ({
      address_id: selectedAddrId ?? undefined,
      buy_now_items: isBuy ? [{ sku_id: buySkuId, quantity: buyQty }] : undefined,
    }),
    [selectedAddrId, isBuy, buySkuId, buyQty],
  );

  const previewQuery = useQuery({
    queryKey: ["order-preview", selectedAddrId, isBuy ? buySkuId : null, isBuy ? buyQty : null],
    queryFn: () => orderApi.preview(previewPayload),
    enabled: !!user && buyValid,
    retry: false,
    staleTime: 0,
  });
  const preview = previewQuery.data;

  useEffect(() => {
    if (
      previewQuery.error instanceof ApiError &&
      previewQuery.error.code === "ADDRESS_NOT_FOUND"
    ) {
      setSelectedAddrId(null);
      void queryClient.invalidateQueries({ queryKey: ["addresses"] });
    }
  }, [previewQuery.error, queryClient]);

  useEffect(() => {
    clientTokenRef.current = makeClientToken();
  }, [isBuy, buySkuId, buyQty, selectedAddrId]);

  const createMutation = useMutation({
    mutationFn: (payload: OrderCreatePayload) => orderApi.create(payload),
    onSuccess: (order) => {
      toast.success("订单已提交，请在 15 分钟内完成模拟支付");
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      navigate(`/pay/${order.order_no}`, { replace: true });
    },
    onError: (e, variables) => {
      const err = e instanceof ApiError ? e : null;
      toast.error(err?.message || "提交订单失败，请稍后重试");
      if (
        err &&
        ["SKU_OUT_OF_STOCK", "PRESALE_ENDED", "PRODUCT_NOT_ON_SALE", "SKU_NOT_FOUND"].includes(err.code)
      ) {
        void previewQuery.refetch();
        void queryClient.invalidateQueries({ queryKey: ["cart"] });
      }
      if (err?.code === "ADDRESS_NOT_FOUND") {
        setSelectedAddrId(null);
        void addressesQuery.refetch();
      }
      if (err?.code === "VALIDATION_ERROR" && variables) {
        // 参数校验错误（如购物车勾选为空）：刷新试算以同步最新状态
        void previewQuery.refetch();
      }
    },
  });

  const submitOrder = () => {
    if (!selectedAddrId) {
      toast.error("请先选择收货地址");
      return;
    }
    if (!preview || preview.items.length === 0) {
      toast.error("没有可结算的商品");
      return;
    }
    if (createMutation.isPending) return;
    const payload: OrderCreatePayload = {
      address_id: selectedAddrId,
      client_token: clientTokenRef.current,
      buyer_note: note.trim() || null,
      ...(isBuy ? { buy_now_items: [{ sku_id: buySkuId, quantity: buyQty }] } : {}),
    };
    createMutation.mutate(payload);
  };

  const sheet = (
    <AddressFormSheet
      open={addressSheetOpen}
      initial={null}
      onClose={() => setAddressSheetOpen(false)}
      onSaved={(saved) => {
        setAddressSheetOpen(false);
        setSelectedAddrId(saved.id);
        void queryClient.invalidateQueries({ queryKey: ["addresses"] });
      }}
    />
  );

  const emptyBlock = (icon: React.ReactNode, title: string, desc: string, actions?: React.ReactNode) => (
    <div className="container">
      <div className="page-head">
        <h1>确认订单</h1>
      </div>
      <div className="empty">
        <div className="e-ico">{icon}</div>
        <b>{title}</b>
        <p>{desc}</p>
        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
          {actions}
        </div>
      </div>
    </div>
  );

  if (!buyValid) {
    return (
      <>
        {emptyBlock(
          <ShoppingCart size={34} />,
          "没有可结算的商品",
          "请选择商品规格与数量后再来结算",
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/cart")}>
              返回购物车
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/products")}>
              去逛逛
            </button>
          </>,
        )}
        {sheet}
      </>
    );
  }

  if (previewQuery.isError) {
    const err = previewQuery.error instanceof ApiError ? previewQuery.error : null;
    const detailList =
      err && Array.isArray(err.details) ? (err.details as { field?: string; msg?: string }[]) : [];
    const detailMsg = detailList.find((d) => typeof d.msg === "string" && d.msg)?.msg;
    const isCartEmpty = err?.code === "VALIDATION_ERROR";
    const errTitle = isCartEmpty ? "没有可结算的商品" : "无法结算当前商品";
    const errDesc = isCartEmpty
      ? detailMsg || "请返回购物车勾选可结算的商品后再来结算"
      : err?.message || "结算信息加载失败，请稍后重试";
    return (
      <>
        {emptyBlock(
          <AlertCircle size={34} />,
          errTitle,
          errDesc,
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/cart")}>
              返回购物车
            </button>
            {isCartEmpty ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/products")}>
                去逛逛
              </button>
            ) : (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => void previewQuery.refetch()}>
                重新试算
              </button>
            )}
          </>,
        )}
        {sheet}
      </>
    );
  }

  if (previewQuery.isLoading || !preview) {
    return (
      <div className="container">
        <div className="page-head">
          <h1>确认订单</h1>
        </div>
        <div className="checkout-grid">
          <div>
            <Skeleton className="mb-4 h-[200px] w-full rounded-[18px]" />
            <Skeleton className="mb-4 h-[240px] w-full rounded-[18px]" />
          </div>
          <Skeleton className="h-[260px] w-full rounded-[18px]" />
        </div>
      </div>
    );
  }

  if (addressesQuery.isLoading) {
    return (
      <div className="container">
        <div className="page-head">
          <h1>确认订单</h1>
        </div>
        <div className="checkout-grid">
          <Skeleton className="h-[320px] w-full rounded-[18px]" />
          <Skeleton className="h-[260px] w-full rounded-[18px]" />
        </div>
      </div>
    );
  }

  if (addressesQuery.isError) {
    return (
      <div className="container" style={{ padding: "28px 0" }}>
        <ErrorBlock
          message="收货地址加载失败，请稍后重试"
          onRetry={() => void addressesQuery.refetch()}
        />
      </div>
    );
  }

  if (addresses.length === 0) {
    return (
      <>
        {emptyBlock(
          <MapPin size={34} />,
          "还没有收货地址",
          "请先新增收货地址后再提交订单",
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setAddressSheetOpen(true)}
          >
            新增收货地址
          </button>,
        )}
        {sheet}
      </>
    );
  }

  const items = preview.items;
  if (items.length === 0) {
    return (
      <>
        {emptyBlock(
          <ShoppingCart size={34} />,
          "没有可结算的商品",
          "返回购物车勾选商品后再来结算",
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/cart")}>
              返回购物车
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/products")}>
              去逛逛
            </button>
          </>,
        )}
        {sheet}
      </>
    );
  }

  const totalQty = items.reduce((s, it) => s + it.quantity, 0);
  const hasPresale = items.some((it) => it.sale_mode === "presale");

  return (
    <div className="container">
      <div className="steps" aria-label="下单步骤">
        <span className="step">
          <i>1</i>购物车
        </span>
        <span className="sep" />
        <span className="step active">
          <i>2</i>确认订单
        </span>
        <span className="sep" />
        <span className="step">
          <i>3</i>模拟支付
        </span>
      </div>

      <div className="checkout-grid">
        <div>
          <div className="ck-card">
            <h3>
              收货地址{" "}
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setAddressSheetOpen(true)}
              >
                <Plus size={14} /> 新增地址
              </button>
            </h3>
            {addresses.map((a) => (
              <label
                key={a.id}
                className={clsx("addr-option", selectedAddrId === a.id && "active")}
              >
                <input
                  type="radio"
                  name="ckAddr"
                  checked={selectedAddrId === a.id}
                  onChange={() => setSelectedAddrId(a.id)}
                />
                <div className="a-main">
                  <div className="a-line1">
                    {a.receiver_name} <span className="ac-phone">{a.phone}</span>{" "}
                    {a.is_default && <span className="tag tag-purple">默认</span>}
                  </div>
                  <div className="a-line2">
                    {a.province} {a.city} {a.district} {a.detail}
                  </div>
                </div>
              </label>
            ))}
          </div>

          <div className="ck-card">
            <h3>
              商品清单{" "}
              <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 500 }}>共 {totalQty} 件</span>
            </h3>
            {items.map((it) => (
              <div className="ck-item" key={it.sku_id}>
                <ImageWithFallback src={it.image_url} alt={`${it.title} 占位图`} className="h-full w-full" />
                <div className="ci-main">
                  <div className="ci-title">{it.title}</div>
                  <div className="ci-spec">
                    {it.specs_text}
                    {it.sale_mode === "presale" && it.estimated_ship_at
                      ? ` · 预计 ${formatDate(it.estimated_ship_at)} 发货`
                      : ""}
                  </div>
                </div>
                <div className="ci-right">
                  {formatYuan(it.unit_price)} × {it.quantity}
                  <b>{formatYuan(it.subtotal)}</b>
                </div>
              </div>
            ))}
            {hasPresale && (
              <div className="presale-hint">
                <Clock size={14} /> 订单包含预售商品，将在各商品预计发货时间发出；截单后订单仍正常履约。
              </div>
            )}
          </div>

          <div className="ck-card">
            <h3>
              买家备注{" "}
              <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 500 }}>选填，最多 200 字</span>
            </h3>
            <textarea
              className="ck-note"
              maxLength={200}
              placeholder="如包装要求、发货提醒等（演示内容不影响真实流程）"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="char-count">
              <span>{note.length}</span>/200
            </div>
          </div>
        </div>

        <aside className="cart-summary">
          <h3>金额明细</h3>
          <div className="sum-row">
            <span>商品小计</span>
            <b>{formatYuan(preview.goods_amount)}</b>
          </div>
          <div className="sum-row">
            <span>
              运费{preview.shipping_fee === 0 && preview.goods_amount > 0
                ? `（满 ¥${formatYuanNumber(preview.free_shipping_threshold)} 已免）`
                : ""}
            </span>
            <b>{formatYuan(preview.shipping_fee)}</b>
          </div>
          <div className="sum-row total">
            <span>应付合计</span>
            <b>{formatYuan(preview.payable_amount)}</b>
          </div>
          <div className="summary-btns">
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              onClick={submitOrder}
              disabled={createMutation.isPending || !selectedAddrId}
            >
              {createMutation.isPending ? <Spinner className="h-4 w-4" /> : null}
              {createMutation.isPending ? "提交中…" : "提交订单（模拟）"}
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => navigate("/cart")}>
              返回购物车
            </button>
          </div>
          <p style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.7, marginTop: 12 }}>
            提交即视为确认收货信息与商品清单无误。提交后库存立即占用，未支付超时（15
            分钟）自动关闭并回补。
          </p>
        </aside>
      </div>

      {sheet}
    </div>
  );
}
