import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, UserCheck, UserX } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminOpsApi } from "@/api/adminOps";
import { adminOrderApi } from "@/api/adminOrders";
import { ConfirmDialog, ErrorBlock, Modal, Pagination, Skeleton } from "@/components/ui";
import { PageHeader, TableEmpty, TableWrap, Td, Th } from "@/components/admin/AdminUI";
import { OrderStatusBadge } from "@/components/storefront/Badges";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import { formatDateTime } from "@/lib/time";
import { formatYuan } from "@/lib/money";
import { toast } from "@/stores/toast";
import type { Customer } from "@/types/admin";

export function CustomersPage() {
  const queryClient = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const keywordFromUrl = sp.get("keyword") ?? "";
  const userIdFromUrl = sp.get("user_id") ? Number(sp.get("user_id")) : null;
  const [keywordInput, setKeywordInput] = useState(keywordFromUrl);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<number | null>(userIdFromUrl);
  const [confirmTarget, setConfirmTarget] = useState<Customer | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-customers", keywordFromUrl, status, page],
    queryFn: () =>
      adminOpsApi.customers({
        keyword: keywordFromUrl || undefined,
        status: status || undefined,
        page,
        page_size: ADMIN_PAGE_SIZE,
      }),
  });

  const { data: detail, isLoading: detailLoading } = useQuery({
    queryKey: ["admin-customer", detailId],
    queryFn: () => adminOpsApi.customer(detailId as number),
    enabled: detailId !== null,
  });

  const { data: recentOrders, isLoading: ordersLoading } = useQuery({
    queryKey: ["admin-customer-orders", detailId],
    queryFn: () => adminOrderApi.list({ user_id: detailId as number, page: 1, page_size: 5 }),
    enabled: detailId !== null,
  });

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    if (keywordInput.trim()) next.set("keyword", keywordInput.trim());
    setSp(next);
    setPage(1);
  };

  const resetFilters = () => {
    setKeywordInput("");
    setStatus("");
    setPage(1);
    setSp(new URLSearchParams());
  };

  const confirmToggle = async () => {
    if (!confirmTarget) return;
    const nextStatus = confirmTarget.status === "active" ? "disabled" : "active";
    setBusy(true);
    try {
      await adminOpsApi.updateCustomerStatus(confirmTarget.id, nextStatus);
      toast.success(nextStatus === "disabled" ? "用户已禁用" : "用户已启用");
      setConfirmTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-customer", confirmTarget.id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-customer-orders", confirmTarget.id] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "操作失败，请稍后重试");
      setConfirmTarget(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="用户管理" subtitle="查看买家资料与消费统计，禁用后该用户将无法登录和下单" />

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-card bg-white p-4 shadow-soft">
        <form onSubmit={submitSearch} className="flex items-end gap-2">
          <div>
            <label className="label mb-1 text-xs">关键词</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                className="input h-10 w-60 pl-8"
                placeholder="邮箱 / 昵称"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="btn-soft">
            查询
          </button>
        </form>
        <div>
          <label className="label mb-1 text-xs">状态</label>
          <select
            className="input h-10 w-36"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">全部</option>
            <option value="active">正常</option>
            <option value="disabled">已禁用</option>
          </select>
        </div>
        {(keywordFromUrl || keywordInput || status) && (
          <button type="button" className="btn-ghost min-h-[40px] px-3 text-xs text-ink-muted" onClick={resetFilters}>
            重置筛选
          </button>
        )}
      </div>

      {isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : isError ? (
        <ErrorBlock message="用户加载失败" onRetry={() => void refetch()} />
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>邮箱</Th>
                <Th>昵称</Th>
                <Th className="w-24">状态</Th>
                <Th className="w-20">订单数</Th>
                <Th className="w-32">累计实付</Th>
                <Th className="w-40">注册时间</Th>
                <Th className="w-40">最近登录</Th>
                <Th className="w-40">操作</Th>
              </tr>
            </thead>
            <tbody>
              {!data || data.items.length === 0 ? (
                <TableEmpty colSpan={8}>没有符合条件的用户</TableEmpty>
              ) : (
                data.items.map((c) => (
                  <tr key={c.id} className="hover:bg-page/60">
                    <Td className="font-medium">{c.email}</Td>
                    <Td>{c.nickname}</Td>
                    <Td>
                      {c.status === "active" ? (
                        <span className="chip bg-green-50 text-green-700">正常</span>
                      ) : (
                        <span className="chip bg-red-50 text-red-600">已禁用</span>
                      )}
                    </Td>
                    <Td className="text-ink-muted">{c.order_count}</Td>
                    <Td className="font-medium">{formatYuan(c.total_paid_amount)}</Td>
                    <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(c.created_at)}</Td>
                    <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(c.last_login_at)}</Td>
                    <Td>
                      <div className="flex items-center gap-1 text-xs">
                        <button
                          type="button"
                          className="rounded-full px-2.5 py-1.5 text-accent hover:bg-accent/10"
                          onClick={() => setDetailId(c.id)}
                        >
                          详情
                        </button>
                        <button
                          type="button"
                          className={`rounded-full px-2.5 py-1.5 ${c.status === "active" ? "text-danger hover:bg-red-50" : "text-success hover:bg-green-50"}`}
                          onClick={() => setConfirmTarget(c)}
                        >
                          {c.status === "active" ? "禁用" : "启用"}
                        </button>
                      </div>
                    </Td>
                  </tr>
                ))
              )}
            </tbody>
          </TableWrap>
          {data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={data.total} onChange={setPage} />}
        </>
      )}

      {/* 详情抽屉（居中弹层） */}
      <Modal
        open={detailId !== null}
        onClose={() => setDetailId(null)}
        title="用户详情"
        size="lg"
        footer={
          detail && (
            <>
              <button
                type="button"
                className={`btn min-h-[40px] ${detail.status === "active" ? "border border-line text-danger hover:bg-red-50" : "btn-soft"}`}
                onClick={() => setConfirmTarget(detail)}
              >
                {detail.status === "active" ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                {detail.status === "active" ? "禁用该用户" : "启用该用户"}
              </button>
              <Link to={`/admin/orders?user_id=${detail.id}`} className="btn-primary" onClick={() => setDetailId(null)}>
                查看该用户订单
              </Link>
            </>
          )
        }
      >
        {detailLoading || !detail ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-lg font-bold text-brand">
                {(detail.nickname || detail.email).slice(0, 1).toUpperCase()}
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold">{detail.nickname}</span>
                  {detail.status === "active" ? (
                    <span className="chip bg-green-50 text-green-700">正常</span>
                  ) : (
                    <span className="chip bg-red-50 text-red-600">已禁用</span>
                  )}
                </div>
                <div className="text-sm text-ink-muted">{detail.email}</div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 rounded-xl bg-page p-3.5 text-sm">
              <div>
                <div className="text-xs text-ink-muted">订单数（不含已取消）</div>
                <div className="mt-1 text-lg font-bold">{detail.order_count}</div>
              </div>
              <div>
                <div className="text-xs text-ink-muted">累计实付</div>
                <div className="mt-1 text-lg font-bold text-brand">{formatYuan(detail.total_paid_amount)}</div>
              </div>
              <div>
                <div className="text-xs text-ink-muted">用户 ID</div>
                <div className="mt-1 text-lg font-bold">#{detail.id}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-ink-muted">注册时间</span>
                <span>{formatDateTime(detail.created_at)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-ink-muted">最近登录</span>
                <span>{formatDateTime(detail.last_login_at)}</span>
              </div>
            </div>

            <div>
              <div className="mb-2 text-sm font-semibold">最近 5 笔订单</div>
              {ordersLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : !recentOrders || recentOrders.items.length === 0 ? (
                <div className="rounded-xl bg-page px-4 py-6 text-center text-sm text-ink-muted">该用户还没有订单</div>
              ) : (
                <div className="divide-y divide-line rounded-xl border border-line">
                  {recentOrders.items.map((o) => (
                    <Link
                      key={o.order_no}
                      to={`/admin/orders/${o.order_no}`}
                      className="flex items-center gap-3 px-3.5 py-2.5 text-sm hover:bg-page"
                      onClick={() => setDetailId(null)}
                    >
                      <span className="min-w-0 flex-1 truncate font-medium">{o.order_no}</span>
                      <OrderStatusBadge status={o.status} />
                      <span className="w-20 text-right text-xs text-ink-muted">
                        {formatYuan(o.paid_amount > 0 ? o.paid_amount : o.payable_amount)}
                      </span>
                      <span className="w-32 text-right text-xs text-ink-muted">{formatDateTime(o.created_at)}</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!confirmTarget}
        title={confirmTarget?.status === "active" ? "禁用用户" : "启用用户"}
        description={
          confirmTarget?.status === "active"
            ? `禁用后「${confirmTarget.nickname}（${confirmTarget.email}）」将无法登录和下单，已登录的会话会立即失效。确定禁用吗？`
            : `启用后「${confirmTarget?.nickname ?? ""}」可以重新登录和下单。确定启用吗？`
        }
        confirmText={confirmTarget?.status === "active" ? "确认禁用" : "确认启用"}
        danger={confirmTarget?.status === "active"}
        loading={busy}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => void confirmToggle()}
      />
    </div>
  );
}
