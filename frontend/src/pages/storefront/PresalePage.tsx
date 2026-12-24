import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { AlertCircle, Check, Clock, Info } from "lucide-react";
import clsx from "clsx";
import { catalogApi } from "@/api/catalog";
import { ProductCard } from "@/components/storefront/ProductCard";
import { ErrorBlock, Skeleton } from "@/components/ui";
import { useFavoriteIds } from "@/hooks/useFavorite";

type PresaleTab = "presale" | "new" | "notice";

const RULES = [
  "截单后无法加入购物车、修改数量或提交订单，购物车中已截单商品会标记失效并禁止勾选结算。",
  "截单前提交但未支付的订单不受影响，在支付时限内可正常支付。",
  "未发货订单可申请退款，由运营审核；通过后订单变为「已退款」，库存按规则回补。",
  "预计发货时间为计划时间，可能因制作进度顺延，顺延情况会在商城公告中说明。",
  "演示站不涉及真实资金与物流，全部支付与发货均为模拟流程。",
];

function GridSkeleton() {
  return (
    <div className="product-grid">
      {Array.from({ length: 4 }).map((_, i) => (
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

export function PresalePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const favIds = useFavoriteIds();
  const tabParam = searchParams.get("tab");
  const tab: PresaleTab = tabParam === "new" || tabParam === "notice" ? tabParam : "presale";

  const presaleQuery = useQuery({
    queryKey: ["presale", "presale"],
    queryFn: () => catalogApi.presale({ tab: "presale", page: 1, page_size: 50 }),
    staleTime: 30_000,
  });
  const newQuery = useQuery({
    queryKey: ["presale", "new"],
    queryFn: () => catalogApi.presale({ tab: "new", page: 1, page_size: 50 }),
    staleTime: 30_000,
  });

  const setTab = (next: PresaleTab) => {
    const params = new URLSearchParams(searchParams);
    if (next === "presale") params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const presaleCount = presaleQuery.data?.total ?? 0;
  const newCount = newQuery.data?.total ?? 0;
  const activeQuery = tab === "new" ? newQuery : presaleQuery;
  const items = activeQuery.data?.items ?? [];
  const noticeText = presaleQuery.data?.notice;

  return (
    <div className="container">
      <section className="presale-hero">
        <div className="deco" />
        <div className="deco two" />
        <div style={{ position: "relative", zIndex: 1 }}>
          <span className="tag tag-purple" style={{ marginBottom: 10 }}>
            <Clock size={12} /> 全款预售 · 截单发货透明
          </span>
          <h1>预售专区</h1>
          <p>
            这里汇集正在预售的周边与新鲜上架的现货。每件预售商品都会标明截单时间与预计发货时间，下单前请先确认时间安排。
          </p>
        </div>
      </section>

      <div className="tabs-line" role="tablist" aria-label="预售专区标签">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "presale"}
          className={clsx(tab === "presale" && "active")}
          onClick={() => setTab("presale")}
        >
          预售中<span className="cnt">{presaleCount}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "new"}
          className={clsx(tab === "new" && "active")}
          onClick={() => setTab("new")}
        >
          新品现货<span className="cnt">{newCount}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "notice"}
          className={clsx(tab === "notice" && "active")}
          onClick={() => setTab("notice")}
        >
          预售说明
        </button>
      </div>

      {tab === "notice" ? (
        <div className="presale-note-card">
          <h3 style={{ fontSize: 18, marginBottom: 8 }}>预售规则说明</h3>
          <p style={{ color: "var(--ink2)", fontSize: 13.5, lineHeight: 1.9 }}>
            本站预售为「全款预售」：买家在截单前支付商品全款，截单后由虚构社团统一制作并按预计发货时间发出。以下说明供演示参考：
          </p>
          <div className="presale-steps">
            <div className="pstep">
              <div className="n">1</div>
              <b>截单前选款下单</b>
              <p>商品详情页会展示截单时间与剩余时间；截单前可加购、修改数量并提交订单。</p>
            </div>
            <div className="pstep">
              <div className="n">2</div>
              <b>下单并模拟支付</b>
              <p>提交订单后 15 分钟内完成模拟支付，超时订单自动关闭并回补库存；截单前已下单未支付的订单仍可在时限内支付。</p>
            </div>
            <div className="pstep">
              <div className="n">3</div>
              <b>按预计时间发货</b>
              <p>截单后按预计发货日期安排制作与发货，实际发货以订单详情中的物流信息为准。</p>
            </div>
          </div>
          <h4 style={{ fontSize: 14, margin: "18px 0 8px" }}>截单与退款</h4>
          <ul className="notice-list">
            {RULES.map((t) => (
              <li key={t}>
                <Check size={14} />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <div className="presale-band" style={{ marginTop: 16 }}>
            <AlertCircle size={16} /> {noticeText || "本页说明为虚构演示文案，不包含拼团、众筹档位、定金尾款等机制。"}
          </div>
        </div>
      ) : activeQuery.isLoading ? (
        <GridSkeleton />
      ) : activeQuery.isError ? (
        <ErrorBlock message="预售专区加载失败，请稍后重试" onRetry={() => void activeQuery.refetch()} />
      ) : items.length > 0 ? (
        <>
          <div className="product-grid">
            {items.map((p) => (
              <ProductCard key={p.id} product={p} favorited={favIds.has(p.id)} />
            ))}
          </div>
          {tab === "presale" ? (
            <div className="presale-band">
              <Info size={16} /> 预售商品均为全款预售，截单后不再接受新订单；已截单商品会显示「已截单」且不可购买，不会出现在本列表。
            </div>
          ) : (
            <div className="presale-band">
              <Info size={16} /> 以上为新品现货，下单后 48 小时内安排发货；满 ¥99 包邮。
            </div>
          )}
        </>
      ) : (
        <div className="empty">
          <div className="e-ico">
            <Clock size={34} />
          </div>
          <b>{tab === "presale" ? "暂无正在预售的商品" : "暂无新品现货"}</b>
          <p>可以先看看其他在售周边</p>
        </div>
      )}
    </div>
  );
}
