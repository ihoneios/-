import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Filter, Search, SortAsc, X } from "lucide-react";
import clsx from "clsx";
import { catalogApi } from "@/api/catalog";
import { EmptyState, ErrorBlock, Modal, Pagination, Skeleton } from "@/components/ui";
import { ProductCard } from "@/components/storefront/ProductCard";
import { PRODUCT_PAGE_SIZE, PRODUCT_TYPE_LABEL, SALE_MODE_LABEL } from "@/lib/constants";
import type { ProductCard as ProductCardType } from "@/types";

const SORTS = [
  { value: "default", label: "综合" },
  { value: "latest", label: "最新" },
  { value: "price_asc", label: "价格升序" },
  { value: "price_desc", label: "价格降序" },
  { value: "sales", label: "销量" },
] as const;

function intOrNull(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function ProductListPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const sp = searchParams;

  const keyword = sp.get("keyword") ?? "";
  const categoryId = intOrNull(sp.get("category_id"));
  const ipId = intOrNull(sp.get("ip_id"));
  const characterId = intOrNull(sp.get("character_id"));
  const tagId = intOrNull(sp.get("tag_id"));
  const productType = sp.get("product_type") ?? "";
  const saleMode = sp.get("sale_mode") ?? "";
  const sort = SORTS.some((s) => s.value === sp.get("sort")) ? (sp.get("sort") as string) : "default";
  const page = Math.max(1, intOrNull(sp.get("page")) ?? 1);
  const pageSize = PRODUCT_PAGE_SIZE;

  const [kwInput, setKwInput] = useState(keyword);
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setKwInput(keyword);
  }, [keyword]);

  useEffect(() => {
    if (sp.get("focus") === "search") {
      searchRef.current?.focus();
    }
  }, [sp]);

  const updateParams = (patch: Record<string, string | number | null | undefined>, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === undefined || value === "") next.delete(key);
      else next.set(key, String(value));
    }
    next.delete("focus");
    if (resetPage) next.delete("page");
    setSearchParams(next);
  };

  // 关键词 300ms 防抖
  useEffect(() => {
    const trimmed = kwInput.trim();
    if (trimmed === keyword) return;
    const timer = window.setTimeout(() => {
      updateParams({ keyword: trimmed || null });
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kwInput]);

  const filterKey = useMemo(
    () =>
      JSON.stringify({
        keyword,
        categoryId,
        ipId,
        characterId,
        tagId,
        productType,
        saleMode,
        sort,
        pageSize,
      }),
    [keyword, categoryId, ipId, characterId, tagId, productType, saleMode, sort, pageSize],
  );

  const { data: categories = [] } = useQuery({
    queryKey: ["categories"],
    queryFn: catalogApi.categories,
    staleTime: 5 * 60 * 1000,
  });
  const { data: ips = [] } = useQuery({
    queryKey: ["ips"],
    queryFn: catalogApi.ips,
    staleTime: 5 * 60 * 1000,
  });
  const { data: tags = [] } = useQuery({
    queryKey: ["tags"],
    queryFn: catalogApi.tags,
    staleTime: 5 * 60 * 1000,
  });

  const productParams = useMemo(
    () => ({
      keyword: keyword || undefined,
      category_id: categoryId ?? undefined,
      ip_id: ipId ?? undefined,
      character_id: characterId ?? undefined,
      tag_id: tagId ?? undefined,
      product_type: productType || undefined,
      sale_mode: saleMode || undefined,
      sort,
      page,
      page_size: pageSize,
    }),
    [keyword, categoryId, ipId, characterId, tagId, productType, saleMode, sort, page, pageSize],
  );

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["products", productParams],
    queryFn: () => catalogApi.products(productParams),
  });

  // ------- 移动端触底加载：累积各页数据 -------
  const [mobileItems, setMobileItems] = useState<ProductCardType[]>([]);
  const lastFilterKey = useRef(filterKey);
  useEffect(() => {
    if (lastFilterKey.current !== filterKey) {
      lastFilterKey.current = filterKey;
      setMobileItems([]);
    }
  }, [filterKey]);
  useEffect(() => {
    if (!data) return;
    setMobileItems((prev) => {
      if (page === 1) return data.items;
      const seen = new Set(prev.map((p) => p.id));
      return [...prev, ...data.items.filter((p) => !seen.has(p.id))];
    });
  }, [data, page]);

  // ------- 滚动位置保留（按完整 query 区分） -------
  const scrollKey = `products-scroll:${location.search}`;
  const restoredKey = useRef<string | null>(null);
  useEffect(() => {
    const onScroll = () => {
      try {
        sessionStorage.setItem(scrollKey, String(window.scrollY));
      } catch {
        // 忽略
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [scrollKey]);
  useEffect(() => {
    if (!data || restoredKey.current === scrollKey) return;
    restoredKey.current = scrollKey;
    try {
      const saved = sessionStorage.getItem(scrollKey);
      if (saved) {
        const y = Number(saved);
        if (Number.isFinite(y) && y > 0) window.requestAnimationFrame(() => window.scrollTo(0, y));
      }
    } catch {
      // 忽略
    }
  }, [data, scrollKey]);

  const findCategoryName = (id: number): string => {
    for (const top of categories) {
      if (top.id === id) return top.name;
      for (const child of top.children) {
        if (child.id === id) return child.name;
      }
    }
    return "分类";
  };

  const selectedIp = ips.find((i) => i.id === ipId) ?? null;
  const characterName = selectedIp?.characters.find((c) => c.id === characterId)?.name ?? "";
  const ipName = selectedIp?.name ?? "";
  const tagName = tags.find((t) => t.id === tagId)?.name ?? "";

  const chips: { key: string; label: string; onRemove: () => void }[] = [];
  if (keyword) chips.push({ key: "keyword", label: `搜索：${keyword}`, onRemove: () => updateParams({ keyword: null }) });
  if (categoryId) chips.push({ key: "category", label: findCategoryName(categoryId), onRemove: () => updateParams({ category_id: null }) });
  if (ipId) chips.push({ key: "ip", label: `IP：${ipName}`, onRemove: () => updateParams({ ip_id: null, character_id: null }) });
  if (characterId) chips.push({ key: "character", label: `角色：${characterName || characterId}`, onRemove: () => updateParams({ character_id: null }) });
  if (tagId) chips.push({ key: "tag", label: `标签：${tagName || tagId}`, onRemove: () => updateParams({ tag_id: null }) });
  if (productType) chips.push({ key: "type", label: PRODUCT_TYPE_LABEL[productType as "doujin" | "official"] ?? productType, onRemove: () => updateParams({ product_type: null }) });
  if (saleMode) chips.push({ key: "sale", label: SALE_MODE_LABEL[saleMode as "in_stock" | "presale"] ?? saleMode, onRemove: () => updateParams({ sale_mode: null }) });

  const activeFilterCount = [categoryId, ipId, characterId, tagId, productType, saleMode].filter(Boolean).length;

  const clearFilters = () => {
    setSearchParams(new URLSearchParams());
    setKwInput("");
    setFilterOpen(false);
  };

  const sortLabel = SORTS.find((s) => s.value === sort)?.label ?? "综合";

  const renderFilters = () => (
    <div className="space-y-5">
      <div>
        <div className="mb-2 text-sm font-semibold">分类</div>
        <div className="flex flex-wrap gap-1.5 lg:flex-col lg:items-start lg:gap-0.5">
          <button
            type="button"
            className={clsx(
              "rounded-full px-2.5 py-1.5 text-left text-sm lg:w-full",
              !categoryId ? "bg-brand-soft font-medium text-brand" : "text-ink hover:text-brand",
            )}
            onClick={() => updateParams({ category_id: null })}
          >
            全部分类
          </button>
          {categories.map((top) => (
            <div key={top.id} className="contents lg:block lg:w-full">
              <button
                type="button"
                className={clsx(
                  "rounded-full px-2.5 py-1.5 text-left text-sm lg:w-full",
                  categoryId === top.id ? "bg-brand-soft font-medium text-brand" : "text-ink hover:text-brand",
                )}
                onClick={() => updateParams({ category_id: categoryId === top.id ? null : top.id })}
              >
                {top.name}
              </button>
              {top.children.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pl-1 lg:mb-1 lg:flex-col lg:gap-0.5">
                  {top.children.map((child) => (
                    <button
                      key={child.id}
                      type="button"
                      className={clsx(
                        "rounded-full px-3 py-1 text-left text-[13px] lg:w-full lg:py-1.5",
                        categoryId === child.id ? "bg-brand-soft font-medium text-brand" : "text-ink-muted hover:text-brand",
                      )}
                      onClick={() => updateParams({ category_id: categoryId === child.id ? null : child.id })}
                    >
                      {child.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {ips.length > 0 && (
        <div>
          <div className="mb-2 text-sm font-semibold">IP</div>
          <div className="flex flex-wrap gap-1.5">
            <FilterChip active={!ipId} onClick={() => updateParams({ ip_id: null, character_id: null })}>
              全部
            </FilterChip>
            {ips.map((ip) => (
              <FilterChip
                key={ip.id}
                active={ipId === ip.id}
                onClick={() =>
                  updateParams({
                    ip_id: ipId === ip.id ? null : ip.id,
                    character_id: ipId === ip.id ? null : undefined,
                  })
                }
              >
                {ip.name}
              </FilterChip>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-2 text-sm font-semibold">角色</div>
        {selectedIp ? (
          selectedIp.characters.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              <FilterChip active={!characterId} onClick={() => updateParams({ character_id: null })}>
                全部
              </FilterChip>
              {selectedIp.characters.map((ch) => (
                <FilterChip
                  key={ch.id}
                  active={characterId === ch.id}
                  onClick={() => updateParams({ character_id: characterId === ch.id ? null : ch.id })}
                >
                  {ch.name}
                </FilterChip>
              ))}
            </div>
          ) : (
            <p className="text-xs text-ink-muted">该 IP 暂无角色</p>
          )
        ) : (
          <p className="text-xs text-ink-muted">选择 IP 后可筛选角色</p>
        )}
      </div>

      {tags.length > 0 && (
        <div>
          <div className="mb-2 text-sm font-semibold">标签</div>
          <div className="flex flex-wrap gap-1.5">
            <FilterChip active={!tagId} onClick={() => updateParams({ tag_id: null })}>
              全部
            </FilterChip>
            {tags.map((tag) => (
              <FilterChip
                key={tag.id}
                active={tagId === tag.id}
                onClick={() => updateParams({ tag_id: tagId === tag.id ? null : tag.id })}
              >
                {tag.name}
              </FilterChip>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-2 text-sm font-semibold">商品类型</div>
        <div className="flex flex-wrap gap-1.5">
          <FilterChip active={!productType} onClick={() => updateParams({ product_type: null })}>
            全部
          </FilterChip>
          {(["doujin", "official"] as const).map((t) => (
            <FilterChip
              key={t}
              active={productType === t}
              onClick={() => updateParams({ product_type: productType === t ? null : t })}
            >
              {PRODUCT_TYPE_LABEL[t]}
            </FilterChip>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-2 text-sm font-semibold">售卖方式</div>
        <div className="flex flex-wrap gap-1.5">
          <FilterChip active={!saleMode} onClick={() => updateParams({ sale_mode: null })}>
            全部
          </FilterChip>
          {(["in_stock", "presale"] as const).map((m) => (
            <FilterChip
              key={m}
              active={saleMode === m}
              onClick={() => updateParams({ sale_mode: saleMode === m ? null : m })}
            >
              {SALE_MODE_LABEL[m]}
            </FilterChip>
          ))}
        </div>
      </div>
    </div>
  );

  const showSkeleton = isLoading && !data;

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-3 sm:px-6 sm:py-6">
      {/* 搜索与筛选工具栏 */}
      <div className="sticky top-14 z-20 -mx-4 mb-4 border-b border-line/70 bg-page/95 px-4 py-2.5 backdrop-blur md:top-16 sm:mx-0 sm:rounded-2xl sm:border sm:px-4 sm:shadow-soft">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              ref={searchRef}
              className="input h-10 rounded-full pl-9 pr-9"
              placeholder="搜索标题、社团、IP、角色…"
              value={kwInput}
              onChange={(e) => setKwInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const trimmed = kwInput.trim();
                  updateParams({ keyword: trimmed || null });
                }
              }}
            />
            {kwInput && (
              <button
                type="button"
                aria-label="清空搜索"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-muted hover:bg-brand-soft"
                onClick={() => {
                  setKwInput("");
                  updateParams({ keyword: null });
                }}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            className="relative flex h-10 items-center gap-1 rounded-full border border-line bg-white px-3 text-sm font-medium lg:hidden"
            onClick={() => setFilterOpen(true)}
          >
            <Filter className="h-4 w-4" />
            筛选
            {activeFilterCount > 0 && (
              <span className="ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-[11px] text-white">
                {activeFilterCount}
              </span>
            )}
          </button>
          <button
            type="button"
            className="flex h-10 items-center gap-1 rounded-full border border-line bg-white px-3 text-sm font-medium lg:hidden"
            onClick={() => setSortOpen(true)}
          >
            <SortAsc className="h-4 w-4" />
            {sortLabel}
          </button>
        </div>
        {/* 桌面端排序 */}
        <div className="mt-2.5 hidden items-center gap-1.5 lg:flex">
          <span className="mr-1 text-xs text-ink-muted">排序</span>
          {SORTS.map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => updateParams({ sort: s.value === "default" ? null : s.value })}
              className={clsx(
                "rounded-full px-3 py-1 text-sm transition",
                sort === s.value ? "bg-brand text-white" : "bg-white text-ink hover:text-brand",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-5">
        {/* 桌面端筛选栏 */}
        <aside className="hidden w-56 shrink-0 lg:block">
          <div className="card sticky top-[146px] max-h-[calc(100vh-170px)] overflow-y-auto p-4">
            {renderFilters()}
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink-muted">
              共 <span className="font-semibold text-ink">{data?.total ?? 0}</span> 件商品
            </span>
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onRemove}
                className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 text-xs text-brand hover:bg-[#ffe3ee]"
              >
                {chip.label}
                <X className="h-3 w-3" />
              </button>
            ))}
            {chips.length > 0 && (
              <button type="button" onClick={clearFilters} className="text-xs text-accent hover:underline">
                清空筛选
              </button>
            )}
          </div>

          {showSkeleton ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="aspect-square w-full" />
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-4 w-2/5" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <ErrorBlock message="商品加载失败，请稍后重试" onRetry={() => void refetch()} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              title="没有找到相关商品"
              description="换个关键词，或减少筛选条件试试看"
              action={
                <button type="button" className="btn-primary" onClick={clearFilters}>
                  清空筛选
                </button>
              }
            />
          ) : (
            <>
              {/* 桌面端网格 */}
              <div className="hidden grid-cols-2 gap-3 sm:grid sm:grid-cols-3 xl:grid-cols-4">
                {data.items.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
              {/* 移动端累积网格 */}
              <div className="grid grid-cols-2 gap-3 sm:hidden">
                {mobileItems.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>

              <div className="hidden sm:block">
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={data.total}
                  onChange={(p) => {
                    updateParams({ page: p === 1 ? null : p }, false);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              </div>
              <div className="mt-5 flex flex-col items-center gap-2 sm:hidden">
                {mobileItems.length < data.total ? (
                  <button
                    type="button"
                    className="btn-outline w-40"
                    disabled={isFetching}
                    onClick={() => updateParams({ page: page + 1 }, false)}
                  >
                    {isFetching ? "加载中…" : "加载更多"}
                  </button>
                ) : (
                  <span className="text-xs text-ink-muted">已经到底啦</span>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* 移动端筛选弹层 */}
      <Modal open={filterOpen} onClose={() => setFilterOpen(false)} title="筛选" variant="sheet">
        {renderFilters()}
        <div className="mt-5 flex gap-2">
          <button type="button" className="btn-ghost flex-1 border border-line" onClick={clearFilters}>
            重置
          </button>
          <button type="button" className="btn-primary flex-1" onClick={() => setFilterOpen(false)}>
            查看 {data?.total ?? 0} 件商品
          </button>
        </div>
      </Modal>

      {/* 移动端排序弹层 */}
      <Modal open={sortOpen} onClose={() => setSortOpen(false)} title="排序方式" variant="sheet" size="sm">
        <div className="space-y-1">
          {SORTS.map((s) => (
            <button
              key={s.value}
              type="button"
              className={clsx(
                "flex w-full items-center justify-between rounded-xl px-3.5 py-3 text-sm",
                sort === s.value ? "bg-brand-soft font-semibold text-brand" : "hover:bg-page",
              )}
              onClick={() => {
                updateParams({ sort: s.value === "default" ? null : s.value });
                setSortOpen(false);
              }}
            >
              {s.label}
              {sort === s.value && <span>✓</span>}
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "rounded-full border px-3 py-1 text-[13px] transition",
        active
          ? "border-brand bg-brand-soft font-medium text-brand"
          : "border-line bg-white text-ink hover:border-brand/50",
      )}
    >
      {children}
    </button>
  );
}
