import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Search, X } from "lucide-react";
import clsx from "clsx";
import { catalogApi } from "@/api/catalog";
import { ProductCard } from "@/components/storefront/ProductCard";
import { ErrorBlock, Skeleton } from "@/components/ui";
import { useFavoriteIds } from "@/hooks/useFavorite";
import { PRODUCT_PAGE_SIZE } from "@/lib/constants";

const SORT_OPTIONS = [
  { value: "default", label: "综合排序" },
  { value: "latest", label: "新品优先" },
  { value: "sales", label: "销量优先" },
  { value: "price_asc", label: "价格从低到高" },
  { value: "price_desc", label: "价格从高到低" },
];
const SORT_VALUES = new Set(SORT_OPTIONS.map((o) => o.value));

function GridSkeleton() {
  return (
    <div className="product-grid">
      {Array.from({ length: PRODUCT_PAGE_SIZE }).map((_, i) => (
        <div className="pcard" key={i}>
          <div className="pcard-media">
            <Skeleton className="h-full w-full" />
          </div>
          <div className="pcard-body">
            <Skeleton className="mb-2 h-4 w-3/4" />
            <Skeleton className="mb-3 h-3 w-1/2" />
            <Skeleton className="h-5 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ProductListPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const favIds = useFavoriteIds();

  const categoryId = Number(searchParams.get("category")) || 0;
  const keyword = searchParams.get("q") || "";
  const sortRaw = searchParams.get("sort") || "default";
  const sort = SORT_VALUES.has(sortRaw) ? sortRaw : "default";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const [searchInput, setSearchInput] = useState(keyword);

  useEffect(() => {
    setSearchInput(keyword);
  }, [keyword]);

  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: catalogApi.categories,
    staleTime: 5 * 60_000,
  });
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const currentCategory = categories.find((c) => c.id === categoryId);
  const catName = currentCategory ? currentCategory.name : "全部周边";

  const productsQuery = useQuery({
    queryKey: ["products", { categoryId, keyword, sort, page }],
    queryFn: () =>
      catalogApi.products({
        category_id: categoryId || undefined,
        keyword: keyword || undefined,
        sort,
        page,
        page_size: PRODUCT_PAGE_SIZE,
      }),
    placeholderData: (prev) => prev,
  });

  const updateParams = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    });
    if (resetPage && !("page" in patch)) next.delete("page");
    setSearchParams(next);
  };

  const setCategory = (id: number) => updateParams({ category: id ? String(id) : null });
  const setSort = (value: string) => updateParams({ sort: value === "default" ? null : value });
  const applySearch = () => {
    const q = searchInput.trim();
    updateParams({ q: q || null });
  };
  const setPage = (n: number) => {
    updateParams({ page: n > 1 ? String(n) : null }, false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const resetFilter = () => {
    setSearchInput("");
    setSearchParams(new URLSearchParams());
  };

  const data = productsQuery.data;
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PRODUCT_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const items = data?.items ?? [];

  return (
    <div className="container">
      <div className="page-head">
        <h1>周边商城</h1>
        <p>同人本、徽章挂件、色纸立牌、毛绒玩偶与其他周边 · 共 {total} 件虚构示例</p>
      </div>

      <div className="filter-card">
        <div className="cat-pills" role="tablist" aria-label="分类筛选">
          <button
            type="button"
            role="tab"
            aria-selected={categoryId === 0}
            className={clsx("pill", categoryId === 0 && "active")}
            onClick={() => setCategory(0)}
          >
            全部
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={categoryId === c.id}
              className={clsx("pill", categoryId === c.id && "active")}
              onClick={() => setCategory(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div className="toolbar">
          <div className="search-box">
            <Search size={16} className="ico" />
            <input
              type="search"
              placeholder="搜索标题、社团、分类…"
              value={searchInput}
              aria-label="搜索商品"
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applySearch();
              }}
            />
            {searchInput && (
              <button
                type="button"
                className="ico"
                aria-label="清空关键词"
                onClick={() => {
                  setSearchInput("");
                  updateParams({ q: null });
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ height: 38 }}
            onClick={applySearch}
          >
            搜索
          </button>
          <select
            className="select"
            aria-label="排序方式"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <span className="result-count">
            「{catName}」共 <b>{total}</b> 件{keyword ? ` · 关键词「${keyword}」` : ""}
          </span>
        </div>
      </div>

      <div style={{ height: 18 }} />

      {productsQuery.isLoading ? (
        <GridSkeleton />
      ) : productsQuery.isError ? (
        <ErrorBlock
          message="商品列表加载失败，请稍后重试"
          onRetry={() => void productsQuery.refetch()}
        />
      ) : items.length > 0 ? (
        <>
          <div className="product-grid">
            {items.map((p) => (
              <ProductCard key={p.id} product={p} favorited={favIds.has(p.id)} />
            ))}
          </div>
          <div className="pagination">
            <button type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>
              上一页
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={currentPage === n ? "active" : undefined}
                aria-current={currentPage === n ? "page" : undefined}
                onClick={() => setPage(n)}
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(currentPage + 1)}
            >
              下一页
            </button>
          </div>
        </>
      ) : (
        <div className="empty">
          <div className="e-ico">
            <Search size={32} />
          </div>
          <b>没有找到相关商品</b>
          <p>换个关键词，或看看其他分类吧</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={resetFilter}>
            重置筛选
          </button>
        </div>
      )}

      {!productsQuery.isLoading && items.length === 0 && productsQuery.isError && (
        <div style={{ textAlign: "center", marginTop: 12 }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate("/products")}>
            返回全部商品
          </button>
        </div>
      )}
    </div>
  );
}
