import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Search, Star } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminCatalogApi } from "@/api/adminCatalog";
import { adminProductApi, type AdminProductQuery } from "@/api/adminProducts";
import {
  ConfirmDialog,
  ErrorBlock,
  ImageWithFallback,
  Pagination,
  Skeleton,
} from "@/components/ui";
import { FilterBar, PageHeader, TableEmpty, TableWrap, Td, Th } from "@/components/admin/AdminUI";
import {
  ADMIN_PAGE_SIZE,
  PRODUCT_STATUS_LABEL,
  PRODUCT_STATUS_STYLE,
  PRODUCT_TYPE_LABEL,
  SALE_MODE_LABEL,
} from "@/lib/constants";
import { formatPriceRange } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { toast, useToastStore } from "@/stores/toast";
import type { AdminProductListItem } from "@/types/admin";

type PendingAction = { product: AdminProductListItem; action: "on_sale" | "off_sale" | "delete" };

export function ProductsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const keyword = searchParams.get("keyword") ?? "";
  const status = searchParams.get("status") ?? "";
  const categoryId = searchParams.get("category_id") ?? "";
  const ipId = searchParams.get("ip_id") ?? "";
  const productType = searchParams.get("product_type") ?? "";
  const saleMode = searchParams.get("sale_mode") ?? "";
  const stockWarning = searchParams.get("stock_warning") === "true";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);

  const [kwInput, setKwInput] = useState(keyword);
  useEffect(() => {
    setKwInput(keyword);
  }, [keyword]);

  const updateParams = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (resetPage) next.delete("page");
    setSearchParams(next);
  };

  const queryParams = useMemo<AdminProductQuery>(() => {
    const p: AdminProductQuery = { page, page_size: ADMIN_PAGE_SIZE };
    if (keyword) p.keyword = keyword;
    if (status) p.status = status;
    if (categoryId) p.category_id = Number(categoryId);
    if (ipId) p.ip_id = Number(ipId);
    if (productType) p.product_type = productType;
    if (saleMode) p.sale_mode = saleMode;
    if (stockWarning) p.stock_warning = true;
    return p;
  }, [page, keyword, status, categoryId, ipId, productType, saleMode, stockWarning]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["admin-products", JSON.stringify(queryParams)],
    queryFn: () => adminProductApi.list(queryParams),
  });

  const { data: categories } = useQuery({
    queryKey: ["admin-categories"],
    queryFn: adminCatalogApi.categories,
  });
  const { data: ips } = useQuery({
    queryKey: ["admin-ips"],
    queryFn: () => adminCatalogApi.ips(),
  });

  const categoryOptions = useMemo(() => {
    const list = categories ?? [];
    const tops = list.filter((c) => c.parent_id === null).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const opts: { id: number; label: string }[] = [];
    const used = new Set<number>();
    for (const t of tops) {
      opts.push({ id: t.id, label: t.name });
      used.add(t.id);
      const children = list
        .filter((c) => c.parent_id === t.id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
      for (const ch of children) {
        opts.push({ id: ch.id, label: `　└ ${ch.name}` });
        used.add(ch.id);
      }
    }
    for (const c of list) {
      if (!used.has(c.id)) opts.push({ id: c.id, label: c.name });
    }
    return opts;
  }, [categories]);

  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);

  const hasFilter =
    !!keyword || !!status || !!categoryId || !!ipId || !!productType || !!saleMode || stockWarning;

  const resetFilters = () => {
    setKwInput("");
    setSearchParams({});
  };

  const confirmAction = async () => {
    if (!pending) return;
    const { product, action } = pending;
    setBusy(true);
    try {
      if (action === "delete") {
        await adminProductApi.remove(product.id);
        toast.success("商品已删除");
      } else {
        await adminProductApi.updateStatus(product.id, action);
        toast.success(action === "on_sale" ? "商品已上架" : "商品已下架");
      }
      setPending(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-products"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["home"] }),
      ]);
    } catch (e) {
      setPending(null);
      if (e instanceof ApiError) {
        if (action === "on_sale") {
          useToastStore.getState().show(e.message, "error", {
            actionLabel: "去编辑",
            onAction: () => navigate(`/admin/products/${product.id}/edit`),
            duration: 6000,
          });
        } else {
          toast.error(e.message);
        }
      } else {
        toast.error("操作失败，请稍后重试");
      }
    } finally {
      setBusy(false);
    }
  };

  const dialogConfig = (() => {
    if (!pending) return { title: "", description: "", confirmText: "确认", danger: false };
    const { product, action } = pending;
    if (action === "delete") {
      return {
        title: "删除商品",
        description: `确定删除草稿商品「${product.title}」吗？删除后不可恢复；若商品已被订单引用则无法删除。`,
        confirmText: "确认删除",
        danger: true,
      };
    }
    if (action === "on_sale") {
      return {
        title: "上架商品",
        description: `确定上架「${product.title}」吗？上架后前台可见并可购买（需至少 1 张商品图、1 个启用的 SKU，分类处于启用状态）。`,
        confirmText: "确认上架",
        danger: false,
      };
    }
    return {
      title: "下架商品",
      description: `确定下架「${product.title}」吗？下架后前台将不可见，购物车中对应商品会失效。`,
      confirmText: "确认下架",
      danger: true,
    };
  })();

  return (
    <div>
      <PageHeader
        title="商品列表"
        subtitle="管理商品的上架状态、价格与库存"
        actions={
          <Link to="/admin/products/new" className="btn-primary">
            <Plus className="h-4 w-4" />
            新建商品
          </Link>
        }
      />

      <FilterBar>
        <div className="min-w-[200px] flex-1">
          <label className="label">关键词</label>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              updateParams({ keyword: kwInput.trim() || null });
            }}
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                className="input pl-9"
                placeholder="商品标题 / 副标题"
                maxLength={60}
                value={kwInput}
                onChange={(e) => setKwInput(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-outline px-3">
              查询
            </button>
          </form>
        </div>
        <div className="w-32">
          <label className="label">状态</label>
          <select className="input" value={status} onChange={(e) => updateParams({ status: e.target.value || null })}>
            <option value="">全部</option>
            <option value="draft">草稿</option>
            <option value="on_sale">在售</option>
            <option value="off_sale">已下架</option>
          </select>
        </div>
        <div className="w-40">
          <label className="label">分类</label>
          <select
            className="input"
            value={categoryId}
            onChange={(e) => updateParams({ category_id: e.target.value || null })}
          >
            <option value="">全部分类</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="w-36">
          <label className="label">IP</label>
          <select className="input" value={ipId} onChange={(e) => updateParams({ ip_id: e.target.value || null })}>
            <option value="">全部 IP</option>
            {(ips ?? []).map((ip) => (
              <option key={ip.id} value={ip.id}>
                {ip.name}
                {ip.is_active ? "" : "（已停用）"}
              </option>
            ))}
          </select>
        </div>
        <div className="w-32">
          <label className="label">类型</label>
          <select
            className="input"
            value={productType}
            onChange={(e) => updateParams({ product_type: e.target.value || null })}
          >
            <option value="">全部</option>
            <option value="doujin">同人制品</option>
            <option value="official">正版周边</option>
          </select>
        </div>
        <div className="w-28">
          <label className="label">售卖方式</label>
          <select
            className="input"
            value={saleMode}
            onChange={(e) => updateParams({ sale_mode: e.target.value || null })}
          >
            <option value="">全部</option>
            <option value="in_stock">现货</option>
            <option value="presale">预售</option>
          </select>
        </div>
        <label className="flex h-[42px] cursor-pointer items-center gap-1.5 text-sm text-ink">
          <input
            type="checkbox"
            className="h-4 w-4 accent-brand"
            checked={stockWarning}
            onChange={(e) => updateParams({ stock_warning: e.target.checked ? "true" : null })}
          />
          仅看低库存 / 售罄
        </label>
        <button type="button" className="btn-ghost min-h-[42px] border border-line px-3 text-sm" onClick={resetFilters} disabled={!hasFilter}>
          重置
        </button>
      </FilterBar>

      {isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : isError ? (
        <ErrorBlock
          message={error instanceof Error ? error.message : "商品加载失败"}
          onRetry={() => void refetch()}
        />
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th className="w-20">封面</Th>
                <Th>商品</Th>
                <Th>分类 / IP</Th>
                <Th>价格区间</Th>
                <Th>库存</Th>
                <Th className="w-16">销量</Th>
                <Th>状态</Th>
                <Th>更新时间</Th>
                <Th className="w-44">操作</Th>
              </tr>
            </thead>
            <tbody>
              {!data || data.items.length === 0 ? (
                <TableEmpty colSpan={9}>
                  {hasFilter ? "没有符合筛选条件的商品" : "还没有商品，点击右上角新建"}
                </TableEmpty>
              ) : (
                data.items.map((p) => (
                  <tr key={p.id} className="hover:bg-page/60">
                    <Td>
                      <Link to={`/admin/products/${p.id}/edit`} className="block h-14 w-14 overflow-hidden rounded-lg bg-brand-soft">
                        <ImageWithFallback src={p.cover_url} alt={p.title} className="h-full w-full" />
                      </Link>
                    </Td>
                    <Td className="max-w-[260px]">
                      <Link
                        to={`/admin/products/${p.id}/edit`}
                        className="line-clamp-1 font-medium text-ink hover:text-brand"
                        title={p.title}
                      >
                        {p.title}
                      </Link>
                      {p.subtitle && <div className="line-clamp-1 text-xs text-ink-muted">{p.subtitle}</div>}
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="chip bg-page text-[11px] text-ink-muted">{PRODUCT_TYPE_LABEL[p.product_type]}</span>
                        <span className="chip bg-page text-[11px] text-ink-muted">{SALE_MODE_LABEL[p.sale_mode]}</span>
                        {p.is_featured && (
                          <span className="chip bg-amber-50 text-[11px] text-amber-600">
                            <Star className="mr-0.5 h-3 w-3 fill-amber-400 text-amber-400" />
                            推荐
                          </span>
                        )}
                      </div>
                    </Td>
                    <Td className="text-xs text-ink-muted">
                      <div>{p.category?.name ?? "-"}</div>
                      <div>{p.ip?.name ?? "—"}</div>
                    </Td>
                    <Td className="whitespace-nowrap font-medium tabular-nums">
                      {formatPriceRange(p.price_min, p.price_max)}
                    </Td>
                    <Td className="whitespace-nowrap text-xs">
                      {p.sold_out ? (
                        <span className="chip bg-red-50 text-red-600">售罄</span>
                      ) : (
                        <span className={p.low_stock ? "font-medium text-amber-600" : "text-ink"}>
                          {p.has_unlimited ? "不限量" : p.total_stock}
                          {p.low_stock ? "（低库存）" : ""}
                        </span>
                      )}
                      {p.has_unlimited && !p.sold_out && (
                        <span className="chip ml-1 bg-emerald-50 text-[11px] text-emerald-700">不限</span>
                      )}
                    </Td>
                    <Td className="tabular-nums text-ink-muted">{p.sales_count}</Td>
                    <Td>
                      <span className={`chip ${PRODUCT_STATUS_STYLE[p.status]}`}>{PRODUCT_STATUS_LABEL[p.status]}</span>
                    </Td>
                    <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(p.updated_at)}</Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1 text-xs">
                        <Link
                          to={`/admin/products/${p.id}/edit`}
                          className="rounded-full px-2.5 py-1.5 text-accent hover:bg-accent/10"
                        >
                          编辑
                        </Link>
                        {p.status === "on_sale" ? (
                          <button
                            type="button"
                            className="rounded-full px-2.5 py-1.5 text-amber-600 hover:bg-amber-50"
                            onClick={() => setPending({ product: p, action: "off_sale" })}
                          >
                            下架
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="rounded-full px-2.5 py-1.5 text-emerald-600 hover:bg-emerald-50"
                            onClick={() => setPending({ product: p, action: "on_sale" })}
                          >
                            上架
                          </button>
                        )}
                        {p.status === "draft" && (
                          <button
                            type="button"
                            className="rounded-full px-2.5 py-1.5 text-danger hover:bg-red-50"
                            onClick={() => setPending({ product: p, action: "delete" })}
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </Td>
                  </tr>
                ))
              )}
            </tbody>
          </TableWrap>
          {data && data.total > 0 && (
            <div className={isFetching ? "opacity-60 transition" : ""}>
              <Pagination
                page={page}
                pageSize={ADMIN_PAGE_SIZE}
                total={data.total}
                onChange={(next) => updateParams({ page: next > 1 ? String(next) : null }, false)}
              />
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={!!pending}
        title={dialogConfig.title}
        description={dialogConfig.description}
        confirmText={dialogConfig.confirmText}
        danger={dialogConfig.danger}
        loading={busy}
        onCancel={() => {
          if (!busy) setPending(null);
        }}
        onConfirm={() => void confirmAction()}
      />
    </div>
  );
}
