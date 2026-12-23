import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { adminOpsApi } from "@/api/adminOps";
import { ErrorBlock, Pagination, Skeleton } from "@/components/ui";
import { PageHeader, TableEmpty, TableWrap, Td, Th } from "@/components/admin/AdminUI";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import { formatDateTime, localDateEndIso, localDateStartIso } from "@/lib/time";

interface Filters {
  adminId: string;
  action: string;
  dateFrom: string;
  dateTo: string;
}
const EMPTY: Filters = { adminId: "", action: "", dateFrom: "", dateTo: "" };

export function AuditLogsPage() {
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const { data: actions } = useQuery({
    queryKey: ["audit-actions"],
    queryFn: adminOpsApi.auditActions,
    staleTime: 60_000,
  });
  const { data: accounts } = useQuery({
    queryKey: ["admin-accounts"],
    queryFn: adminOpsApi.accounts,
  });

  const adminIdNum = Number(applied.adminId);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["audit-logs", applied, page],
    queryFn: () =>
      adminOpsApi.auditLogs({
        admin_id: Number.isInteger(adminIdNum) && adminIdNum > 0 ? adminIdNum : undefined,
        action: applied.action || undefined,
        date_from: localDateStartIso(applied.dateFrom) ?? undefined,
        date_to: localDateEndIso(applied.dateTo) ?? undefined,
        page,
        page_size: ADMIN_PAGE_SIZE,
      }),
  });

  const labelOf = (action: string): string => actions?.find((a) => a.action === action)?.label ?? action;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setApplied({ ...draft });
    setPage(1);
    setExpandedId(null);
  };
  const reset = () => {
    setDraft(EMPTY);
    setApplied(EMPTY);
    setPage(1);
  };
  const set = (key: keyof Filters, value: string) => setDraft((f) => ({ ...f, [key]: value }));
  const activeFilter = Object.values(applied).some((v) => v !== "");

  return (
    <div>
      <PageHeader title="操作日志" subtitle="只读记录管理员的后台操作，点击行可展开完整 detail JSON，不可修改或删除" />

      <form onSubmit={submit} className="mb-4 flex flex-wrap items-end gap-3 rounded-card bg-white p-4 shadow-soft">
        <div>
          <label className="label mb-1 text-xs">操作人</label>
          <select className="input h-10 w-44" value={draft.adminId} onChange={(e) => set("adminId", e.target.value)}>
            <option value="">全部操作人</option>
            {(accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.display_name}（{a.username}）
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label mb-1 text-xs">动作</label>
          <select className="input h-10 w-48" value={draft.action} onChange={(e) => set("action", e.target.value)}>
            <option value="">全部动作</option>
            {(actions ?? []).map((a) => (
              <option key={a.action} value={a.action}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label mb-1 text-xs">开始日期</label>
          <input className="input h-10 w-40" type="date" value={draft.dateFrom} onChange={(e) => set("dateFrom", e.target.value)} />
        </div>
        <div>
          <label className="label mb-1 text-xs">结束日期</label>
          <input className="input h-10 w-40" type="date" value={draft.dateTo} onChange={(e) => set("dateTo", e.target.value)} />
        </div>
        <button type="submit" className="btn-primary min-h-[40px]">
          查询
        </button>
        {(activeFilter || Object.values(draft).some((v) => v !== "")) && (
          <button type="button" className="btn-ghost min-h-[40px] px-3 text-xs text-ink-muted" onClick={reset}>
            重置
          </button>
        )}
      </form>

      {isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : isError ? (
        <ErrorBlock message="操作日志加载失败" onRetry={() => void refetch()} />
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th className="w-10" />
                <Th className="w-40">时间</Th>
                <Th className="w-32">操作人</Th>
                <Th className="w-36">动作</Th>
                <Th className="w-40">对象类型 / ID</Th>
                <Th>摘要</Th>
                <Th className="w-32">IP</Th>
              </tr>
            </thead>
            <tbody>
              {!data || data.items.length === 0 ? (
                <TableEmpty colSpan={7}>{activeFilter ? "没有符合条件的操作日志" : "暂无操作日志"}</TableEmpty>
              ) : (
                data.items.map((log) => {
                  const expanded = expandedId === log.id;
                  const summary = JSON.stringify(log.detail);
                  return (
                    <Fragment key={log.id}>
                      <tr
                        className="cursor-pointer hover:bg-page/60"
                        onClick={() => setExpandedId(expanded ? null : log.id)}
                      >
                        <Td className="text-ink-muted">
                          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </Td>
                        <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(log.created_at)}</Td>
                        <Td className="text-sm">{log.admin_username || "-"}</Td>
                        <Td>
                          <span className="chip bg-brand-soft text-brand">{labelOf(log.action)}</span>
                          <div className="mt-0.5 font-mono text-[10px] text-ink-muted">{log.action}</div>
                        </Td>
                        <Td className="text-xs">
                          <span className="text-ink-muted">{log.target_type}</span>
                          <span className="mx-1 text-ink-muted">/</span>
                          <span className="font-medium">{log.target_id}</span>
                        </Td>
                        <Td className="max-w-[300px]">
                          <div className="truncate font-mono text-xs text-ink-muted">{summary === "{}" ? "-" : summary}</div>
                        </Td>
                        <Td className="whitespace-nowrap text-xs text-ink-muted">{log.ip || "-"}</Td>
                      </tr>
                      {expanded && (
                        <tr className="bg-page/50">
                          <td colSpan={7} className="border-b border-line px-6 py-4">
                            <div className="mb-1.5 text-xs font-semibold text-ink-muted">detail（完整 JSON）</div>
                            <pre className="max-h-72 overflow-auto rounded-xl bg-ink p-3.5 text-xs leading-5 text-white">
                              {JSON.stringify(log.detail, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </TableWrap>
          {data && <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={data.total} onChange={setPage} />}
        </>
      )}
    </div>
  );
}
