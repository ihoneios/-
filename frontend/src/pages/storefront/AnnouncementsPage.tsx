import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Pin } from "lucide-react";
import { ApiError } from "@/api/http";
import { catalogApi } from "@/api/catalog";
import { EmptyState, ErrorBlock, MarkdownView, Pagination, Skeleton } from "@/components/ui";
import { formatDateTime } from "@/lib/time";

const PAGE_SIZE = 10;

export function AnnouncementsPage() {
  const [sp, setSp] = useSearchParams();
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["announcements", page],
    queryFn: () => catalogApi.announcements({ page, page_size: PAGE_SIZE }),
  });

  const setPage = (p: number) => {
    const next = new URLSearchParams();
    if (p > 1) next.set("page", String(p));
    setSp(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-4 sm:px-6 sm:py-6">
      <h1 className="mb-4 text-xl font-bold">店铺公告</h1>
      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : isError ? (
        <ErrorBlock message="公告加载失败" onRetry={() => void refetch()} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState title="暂无公告" description="店铺有上新或发货安排时会在这里通知大家" />
      ) : (
        <>
          <div className="space-y-3">
            {data.items.map((a) => (
              <Link key={a.id} to={`/announcements/${a.id}`} className="card flex items-center gap-3 px-4 py-3.5 hover:shadow-md">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {a.is_pinned && (
                      <span className="chip bg-brand-soft px-2 py-0.5 text-[11px] text-brand">
                        <Pin className="h-3 w-3" />
                        置顶
                      </span>
                    )}
                    <span className="line-clamp-2 text-sm font-medium leading-5">{a.title}</span>
                  </div>
                  <div className="mt-1 text-xs text-ink-muted">{formatDateTime(a.published_at)}</div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" />
              </Link>
            ))}
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />
        </>
      )}
    </div>
  );
}

export function AnnouncementDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["announcement", id],
    queryFn: () => catalogApi.announcement(id),
    enabled: !!id,
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 px-4 py-5 sm:px-6">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (isError || !data) {
    const e = error instanceof ApiError ? error : null;
    if (e?.status === 404) {
      return (
        <EmptyState
          title="公告不存在或已下线"
          description="这篇公告可能已下线，看看其他公告吧"
          action={
            <Link to="/announcements" className="btn-primary">
              全部公告
            </Link>
          }
        />
      );
    }
    return <ErrorBlock message="公告加载失败" onRetry={() => void refetch()} />;
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-4 sm:px-6 sm:py-6">
      <Link to="/announcements" className="text-sm text-ink-muted hover:text-brand">
        ← 全部公告
      </Link>
      <article className="card mt-3 p-5 sm:p-7">
        <h1 className="text-xl font-bold leading-8 sm:text-2xl">{data.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
          <span>发布于 {formatDateTime(data.published_at)}</span>
          {data.is_pinned && <span className="chip bg-brand-soft px-2 py-0.5 text-[11px] text-brand">置顶</span>}
        </div>
        <div className="mt-4 border-t border-line pt-4">
          <MarkdownView content={data.content} />
        </div>
      </article>
    </div>
  );
}
