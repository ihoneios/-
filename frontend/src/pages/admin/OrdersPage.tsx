import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { Search, X } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminOrderApi, type AdminOrderQuery } from "@/api/adminOrders";
import {
  ConfirmDialog,
  CopyButton,
  ErrorBlock,
  Field,
  ImageWithFallback,
  Modal,
  Pagination,
  Skeleton,
  Spinner,
} from "@/components/ui";
import { AdminCard, FilterBar, PageHeader, TableEmpty, TableWrap, Td, Th } from "@/components/admin/AdminUI";
import {
  ADMIN_PAGE_SIZE,
  ORDER_STATUS_LABEL,
  ORDER_STATUS_STYLE,
  REFUND_STATUS_LABEL,
  REFUND_STATUS_STYLE,
} from "@/lib/constants";
import { formatYuan } from "@/lib/money";
import { formatDateTime, localDateEndIso, localDateStartIso } from "@/lib/time";
import { TRACKING_NO_RE } from "@/lib/validation";
import { toast } from "@/stores/toast";
import type { AdminOrderAction, AdminOrderListItem } from "@/types/admin";

type TabKey = "all" | "paid" | "refund" | "shipped";

const TABS: { key: TabKey; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "paid", label: "待发货" },
  { key: "refund", label: "退款申请中" },
  { key: "shipped", label: "已发货" },
];

interface FilterDraft {
  keyword: string;
  status: string;
  refundStatus: string;
  productKeyword: string;
  createdFrom: string;
  createdTo: string;
}

export function OrdersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const keyword = searchParams.get("keyword") ?? "";
  const status = searchParams.get("status") ?? "";
  const refundStatus = searchParams.get("refund_status") ?? "";
  const userId = searchParams.get("user_id") ?? "";
  const productKeyword = searchParams.get("product_keyword") ?? "";
  const createdFrom = searchParams.get("created_from") ?? "";
  const createdTo = searchParams.get("created_to") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);

  const activeTab: TabKey =
    refundStatus === "requested" && status !== "paid"
      ? "refund"
      : status === "paid" && refundStatus !== "requested"
        ? "paid"
        : status === "shipped" && refundStatus !== "requested"
          ? "shipped"
          : "all";

  const [draft, setDraft] = useState<FilterDraft>({
    keyword,
    status,
    refundStatus,
    productKeyword,
    createdFrom,
    createdTo,
  });

  useEffect(() => {
    setDraft({ keyword, status, refundStatus, productKeyword, createdFrom, createdTo });
  }, [keyword, status, refundStatus, productKeyword, createdFrom, createdTo]);

  const queryParams = useMemo<AdminOrderQuery>(() => {
    const p: AdminOrderQuery = { page, page_size: ADMIN_PAGE_SIZE };
    if (keyword) p.keyword = keyword;
    if (status) p.status = status;
    if (refundStatus) p.refund_status = refundStatus;
    if (userId) p.user_id = Number(userId);
    if (productKeyword) p.product_keyword = productKeyword;
    const fromIso = createdFrom ? localDateStartIso(createdFrom) : null;
    const toIso = createdTo ? localDateEndIso(createdTo) : null;
    if (fromIso) p.created_from = fromIso;
    if (toIso) p.created_to = toIso;
    return p;
  }, [page, keyword, status, refundStatus, userId, productKeyword, createdFrom, createdTo]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["admin-orders", JSON.stringify(queryParams)],
    queryFn: () => adminOrderApi.list(queryParams),
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-order"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-inventory"] }),
    ]);
  };

  const buildParams = (next: Record<string, string | null>, base: URLSearchParams = searchParams) => {
    const sp = new URLSearchParams(base);
    for (const [k, v] of Object.entries(next)) {
      if (v === null || v === "") sp.delete(k);
      else sp.set(k, v);
    }
    return sp;
  };

  const switchTab = (tab: TabKey) => {
    const next = buildParams({ status: null, refund_status: null, page: null });
    if (tab === "paid") next.set("status", "paid");
    else if (tab === "refund") next.set("refund_status", "requested");
    else if (tab === "shipped") next.set("status", "shipped");
    setSearchParams(next);
  };

  const submitFilters = () => {
    if (draft.createdFrom && draft.createdTo && draft.createdFrom > draft.createdTo) {
      toast.error("下单开始日期不能晚于结束日期");
      return;
    }
    const next = buildParams({
      keyword: draft.keyword.trim() || null,
      status: draft.status || null,
      refund_status: draft.refundStatus || null,
      product_keyword: draft.productKeyword.trim() || null,
      created_from: draft.createdFrom || null,
      created_to: draft.createdTo || null,
      page: null,
    });
    setSearchParams(next);
  };

  const resetAll = () => {
    setSearchParams({});
  };

  const removeUserFilter = () => {
    setSearchParams(buildParams({ user_id: null, page: null }));
  };

  const hasFilter =
    !!keyword ||
    !!status ||
    !!refundStatus ||
    !!userId ||
    !!productKeyword ||
    !!createdFrom ||
    !!createdTo;

  // ------------------------------ 行内快捷操作 ------------------------------
  const [shipTarget, setShipTarget] = useState<AdminOrderListItem | null>(null);
  const [shipCompany, setShipCompany] = useState("");
  const [shipNo, setShipNo] = useState("");
  const [shipErrors, setShipErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const [closeTarget, setCloseTarget] = useState<AdminOrderListItem | null>(null);
  const [closeReason, setCloseReason] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);

  const [completeTarget, setCompleteTarget] = useState<AdminOrderListItem | null>(null);

  const openShip = (item: AdminOrderListItem) => {
    setShipTarget(item);
    setShipCompany("");
    setShipNo("");
    setShipErrors({});
  };

  const submitShip = async () => {
    if (!shipTarget) return;
    const fe: Record<string, string> = {};
    const company = shipCompany.trim();
    const no = shipNo.trim();
    if (!company) fe.company = "请填写快递公司";
    else if (company.length > 30) fe.company = "快递公司最多 30 个字";
    if (!no) fe.no = "请填写运单号";
    else if (!TRACKING_NO_RE.test(no)) fe.no = "运单号仅支持字母、数字和连字符（-）";
    else if (no.length > 40) fe.no = "运单号最多 40 位";
    setShipErrors(fe);
    if (Object.keys(fe).length > 0) return;
    setBusy(true);
    try {
      await adminOrderApi.ship(shipTarget.order_no, { tracking_company: company, tracking_no: no });
      setShipTarget(null);
      toast.success("已发货");
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "发货失败，请稍后重试");
      void refresh();
    } finally {
      setBusy(false);
    }
  };

  const openClose = (item: AdminOrderListItem) => {
    setCloseTarget(item);
    setCloseReason("");
    setCloseError(null);
  };

  const submitClose = async () => {
    if (!closeTarget) return;
    const reason = closeReason.trim();
    if (!reason) {
      setCloseError("请填写关闭原因");
      return;
    }
    if (reason.length > 200) {
      setCloseError("关闭原因最多 200 个字");
      return;
    }
    setBusy(true);
    try {
      await adminOrderApi.close(closeTarget.order_no, reason);
      setCloseTarget(null);
      toast.success("订单已关闭");
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "关闭订单失败，请稍后重试");
      void refresh();
    } finally {
      setBusy(false);
    }
  };

  const submitComplete = async () => {
    if (!completeTarget) return;
    setBusy(true);
    try {
      await adminOrderApi.complete(completeTarget.order_no);
      setCompleteTarget(null);
      toast.success("订单已完成");
      await refresh();
    } catch (e) {
      setCompleteTarget(null);
      toast.error(e instanceof ApiError ? e.message : "操作失败，请稍后重试");
      void refresh();
    } finally {
      setBusy(false);
    }
  };

  // 行内操作按钮配置
  const quickActions = (item: AdminOrderListItem): { key: string; label: string; className: string; onClick: () => void }[] => {
    const actions: AdminOrderAction[] = item.allowed_actions ?? [];
    const list: { key: string; label: string; className: string; onClick: () => void }[] = [];
    if (actions.includes("ship")) {
      list.push({
        key: "ship",
        label: "发货",
        className: "bg-brand text-white hover:bg-brand-hover",
        onClick: () => openShip(item),
      });
    }
    if (actions.includes("approve_refund") || actions.includes("reject_refund")) {
      list.push({
        key: "refund",
        label: "审核退款",
        className: "bg-amber-500 text-white hover:bg-amber-600",
        onClick: () => navigate(`/admin/orders/${item.order_no}`),
      });
    }
    if (actions.includes("complete")) {
      list.push({
        key: "complete",
        label: "完成",
        className: "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
        onClick: () => setCompleteTarget(item),
      });
    }
    if (actions.includes("close")) {
      list.push({
        key: "close",
        label: "关闭",
        className: "border border-line bg-white text-danger hover:bg-red-50",
        onClick: () => openClose(item),
      });
    }
    return list;
  };

  return (
    <div>
      <PageHeader title="订单列表" subtitle="处理发货、退款审核、关闭与完成" />

      {/* 聚合 Tabs */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {TABS.map((tab) => {
          const count =
            tab.key === "paid"
              ? data?.summary.pending_ship
              : tab.key === "refund"
                ? data?.summary.refund_requested
                : undefined;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => switchTab(tab.key)}
              className={clsx(
                "inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm transition",
                activeTab === tab.key
                  ? "border-brand bg-brand text-white shadow-sm"
                  : "border-line bg-white text-ink-muted hover:border-brand/50 hover:text-ink",
              )}
            >
              {tab.label}
              {count !== undefined && (
                <span
                  className={clsx(
                    "rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                    activeTab === tab.key ? "bg-white/25 text-white" : "bg-brand-soft text-brand",
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <FilterBar>
        <div className="w-56">
          <label className="label">关键词</label>
          <input
            className="input"
            placeholder="订单号 / 收货人 / 手机号"
            maxLength={60}
            value={draft.keyword}
            onChange={(e) => setDraft((d) => ({ ...d, keyword: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitFilters();
            }}
          />
        </div>
        <div className="w-32">
          <label className="label">订单状态</label>
          <select
            className="input"
            value={draft.status}
            onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))}
          >
            <option value="">全部</option>
            {(["pending_payment", "paid", "shipped", "completed", "cancelled", "refunded"] as const).map((s) => (
              <option key={s} value={s}>
                {ORDER_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="w-36">
          <label className="label">退款状态</label>
          <select
            className="input"
            value={draft.refundStatus}
            onChange={(e) => setDraft((d) => ({ ...d, refundStatus: e.target.value }))}
          >
            <option value="">全部</option>
            <option value="requested">退款审核中</option>
            <option value="rejected">退款被拒</option>
            <option value="completed">已退款</option>
          </select>
        </div>
        <div className="w-44">
          <label className="label">商品名称</label>
          <input
            className="input"
            placeholder="订单内商品关键词"
            maxLength={60}
            value={draft.productKeyword}
            onChange={(e) => setDraft((d) => ({ ...d, productKeyword: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitFilters();
            }}
          />
        </div>
        <div className="w-40">
          <label className="label">下单开始日期</label>
          <input
            type="date"
            className="input"
            value={draft.createdFrom}
            onChange={(e) => setDraft((d) => ({ ...d, createdFrom: e.target.value }))}
          />
        </div>
        <div className="w-40">
          <label className="label">下单结束日期</label>
          <input
            type="date"
            className="input"
            value={draft.createdTo}
            onChange={(e) => setDraft((d) => ({ ...d, createdTo: e.target.value }))}
          />
        </div>
        <button type="button" className="btn-primary min-h-[42px] px-4" onClick={submitFilters}>
          <Search className="h-4 w-4" />
          查询
        </button>
        <button
          type="button"
          className="btn-ghost min-h-[42px] border border-line px-3 text-sm"
          onClick={resetAll}
          disabled={!hasFilter}
        >
          重置
        </button>
      </FilterBar>

      {userId && (
        <div className="mb-3 flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-3 py-1.5 font-medium text-accent">
            仅看用户 #{userId} 的订单
            <button type="button" className="rounded-full hover:bg-white/60" aria-label="移除用户筛选" onClick={removeUserFilter}>
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : isError ? (
        <ErrorBlock message={error instanceof Error ? error.message : "订单加载失败"} onRetry={() => void refetch()} />
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>订单号</Th>
                <Th>买家</Th>
                <Th>商品摘要</Th>
                <Th>应付 / 实付</Th>
                <Th>状态</Th>
                <Th>退款</Th>
                <Th>下单时间</Th>
                <Th className="w-56">操作</Th>
              </tr>
            </thead>
            <tbody>
              {!data || data.items.length === 0 ? (
                <TableEmpty colSpan={8}>{hasFilter ? "没有符合筛选条件的订单" : "还没有订单"}</TableEmpty>
              ) : (
                data.items.map((item) => {
                  const first = item.items_summary[0];
                  const actions = quickActions(item);
                  return (
                    <tr key={item.order_no} className="hover:bg-page/60">
                      <Td className="whitespace-nowrap">
                        <Link
                          to={`/admin/orders/${item.order_no}`}
                          className="font-mono text-xs font-medium text-ink hover:text-brand"
                        >
                          {item.order_no}
                        </Link>
                        <div className="mt-0.5">
                          <CopyButton text={item.order_no} label="复制" />
                        </div>
                      </Td>
                      <Td className="max-w-[160px]">
                        <div className="truncate text-sm font-medium text-ink">{item.user.nickname || "未设置昵称"}</div>
                        <div className="truncate text-xs text-ink-muted">{item.user.email}</div>
                      </Td>
                      <Td className="max-w-[260px]">
                        {first ? (
                          <div className="flex items-center gap-2">
                            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-brand-soft">
                              <ImageWithFallback src={first.image_url} alt={first.title} className="h-full w-full" />
                            </div>
                            <div className="min-w-0">
                              <div className="line-clamp-1 text-xs font-medium text-ink" title={first.title}>
                                {first.title}
                              </div>
                              <div className="line-clamp-1 text-[11px] text-ink-muted">
                                {first.specs_text}
                                {item.item_count > 1 ? ` · 共 ${item.item_count} 件` : ""}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-ink-muted">共 {item.item_count} 件</span>
                        )}
                      </Td>
                      <Td className="whitespace-nowrap text-xs">
                        <div className="font-medium tabular-nums text-ink">{formatYuan(item.payable_amount)}</div>
                        <div className="tabular-nums text-ink-muted">实付 {formatYuan(item.paid_amount)}</div>
                      </Td>
                      <Td>
                        <span className={`chip ${ORDER_STATUS_STYLE[item.status]}`}>{ORDER_STATUS_LABEL[item.status]}</span>
                      </Td>
                      <Td>
                        {item.refund_status === "none" ? (
                          <span className="text-xs text-ink-muted">—</span>
                        ) : (
                          <span className={`chip ${REFUND_STATUS_STYLE[item.refund_status]}`}>
                            {REFUND_STATUS_LABEL[item.refund_status]}
                          </span>
                        )}
                      </Td>
                      <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(item.created_at)}</Td>
                      <Td>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <Link
                            to={`/admin/orders/${item.order_no}`}
                            className="rounded-full border border-line px-2.5 py-1.5 text-accent hover:bg-accent/10"
                          >
                            详情
                          </Link>
                          {actions.map((a) => (
                            <button
                              key={a.key}
                              type="button"
                              className={clsx("rounded-full px-2.5 py-1.5 font-medium transition", a.className)}
                              onClick={a.onClick}
                            >
                              {a.label}
                            </button>
                          ))}
                        </div>
                      </Td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </TableWrap>
          {data && data.total > 0 && (
            <div className={isFetching ? "opacity-60 transition" : ""}>
              <Pagination
                page={page}
                pageSize={ADMIN_PAGE_SIZE}
                total={data.total}
                onChange={(next) => setSearchParams(buildParams({ page: next > 1 ? String(next) : null }))}
              />
            </div>
          )}
        </>
      )}

      {/* 发货弹层 */}
      <Modal
        open={!!shipTarget}
        onClose={() => {
          if (!busy) setShipTarget(null);
        }}
        title="订单发货"
        size="md"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setShipTarget(null)} disabled={busy}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void submitShip()} disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />}
              确认发货
            </button>
          </>
        }
      >
        {shipTarget && (
          <div className="space-y-3">
            <div className="rounded-xl bg-page px-3.5 py-3 text-xs leading-5 text-ink-muted">
              <div>
                订单号：<span className="font-mono text-ink">{shipTarget.order_no}</span>
              </div>
              <div>
                收货人：{shipTarget.user.nickname || "未设置昵称"} · 共 {shipTarget.item_count} 件
              </div>
              <div className="mt-1 text-amber-600">提交后订单将变为「已发货」，请确认收货信息与运单号无误。</div>
            </div>
            <Field label="快递公司" required error={shipErrors.company}>
              <input
                className={clsx("input", shipErrors.company && "border-danger")}
                maxLength={30}
                placeholder="如：顺丰速运 / 中通快递"
                value={shipCompany}
                onChange={(e) => setShipCompany(e.target.value)}
              />
            </Field>
            <Field label="运单号" required error={shipErrors.no} hint="仅支持字母、数字和连字符（-），最多 40 位">
              <input
                className={clsx("input", shipErrors.no && "border-danger")}
                maxLength={40}
                placeholder="如：SF1234567890"
                value={shipNo}
                onChange={(e) => setShipNo(e.target.value)}
              />
            </Field>
          </div>
        )}
      </Modal>

      {/* 关闭订单弹层 */}
      <Modal
        open={!!closeTarget}
        onClose={() => {
          if (!busy) setCloseTarget(null);
        }}
        title="关闭订单"
        size="md"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setCloseTarget(null)} disabled={busy}>
              取消
            </button>
            <button type="button" className="btn-danger" onClick={() => void submitClose()} disabled={busy}>
              {busy && <Spinner className="h-4 w-4" />}
              确认关闭
            </button>
          </>
        }
      >
        {closeTarget && (
          <div className="space-y-3">
            <div className="rounded-xl bg-page px-3.5 py-3 text-xs leading-5 text-ink-muted">
              订单号：<span className="font-mono text-ink">{closeTarget.order_no}</span>
              <div className="mt-1 text-amber-600">仅待支付订单可关闭；关闭后占用库存会回补，订单不可恢复。</div>
            </div>
            <Field label="关闭原因" required error={closeError} hint={`${closeReason.trim().length}/200`}>
              <textarea
                className={clsx("input min-h-[96px]", closeError && "border-danger")}
                maxLength={200}
                placeholder="请填写关闭原因（用户可见或不展示均按后端规则记录）"
                value={closeReason}
                onChange={(e) => {
                  setCloseReason(e.target.value);
                  if (closeError) setCloseError(null);
                }}
              />
            </Field>
          </div>
        )}
      </Modal>

      {/* 完成订单确认 */}
      <ConfirmDialog
        open={!!completeTarget}
        title="完成订单"
        description={
          completeTarget ? (
            <>
              确定将订单 <span className="font-mono text-ink">{completeTarget.order_no}</span> 标记为已完成吗？
              <br />
              仅已发货订单可完成；完成后用户不可再申请退款。
            </>
          ) : (
            ""
          )
        }
        confirmText="确认完成"
        loading={busy}
        onCancel={() => {
          if (!busy) setCompleteTarget(null);
        }}
        onConfirm={() => void submitComplete()}
      />

      {/* 提示：当前筛选无结果时给出操作建议 */}
      {data && data.items.length === 0 && hasFilter && (
        <AdminCard className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-muted">
            <span>当前条件下没有订单，可尝试清空筛选条件。</span>
            <button type="button" className="btn-outline min-h-[34px] px-3 text-xs" onClick={resetAll}>
              清空全部筛选
            </button>
          </div>
        </AdminCard>
      )}
    </div>
  );
}
