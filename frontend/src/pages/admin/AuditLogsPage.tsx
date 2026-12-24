import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, Input, Select, Table, Tag, type TableProps } from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { adminOpsApi } from "@/api/adminOps";
import { adminMsg } from "@/app/admin";
import { AdminPageHead, emptyText, errorText } from "@/components/admin/AdminShared";
import { formatDateTimeSec, localDateEndIso, localDateStartIso } from "@/lib/time";
import type { AuditLog } from "@/types";

const PAGE_SIZE = 15;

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

  const actionsQuery = useQuery({
    queryKey: ["admin", "audit-actions"],
    queryFn: adminOpsApi.auditActions,
    staleTime: 60_000,
  });
  const accountsQuery = useQuery({
    queryKey: ["admin", "accounts"],
    queryFn: adminOpsApi.accounts,
  });

  const adminIdNum = Number(applied.adminId);
  const logsQuery = useQuery({
    queryKey: ["admin", "audit-logs", applied, page],
    queryFn: () =>
      adminOpsApi.auditLogs({
        admin_id: Number.isInteger(adminIdNum) && adminIdNum > 0 ? adminIdNum : undefined,
        action: applied.action || undefined,
        date_from: localDateStartIso(applied.dateFrom) ?? undefined,
        date_to: localDateEndIso(applied.dateTo) ?? undefined,
        page,
        page_size: PAGE_SIZE,
      }),
  });
  const data = logsQuery.data;

  const labelOf = (action: string): string =>
    actionsQuery.data?.find((a) => a.action === action)?.label ?? action;

  const set = (key: keyof Filters, value: string) => setDraft((f) => ({ ...f, [key]: value }));

  const submit = () => {
    if (draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo) {
      adminMsg.error("开始日期不能晚于结束日期");
      return;
    }
    setApplied({ ...draft });
    setPage(1);
    setExpandedId(null);
  };

  const reset = () => {
    setDraft(EMPTY);
    setApplied(EMPTY);
    setPage(1);
    setExpandedId(null);
  };

  const hasFilter = Object.values(applied).some((v) => v !== "");
  const hasDraft = Object.values(draft).some((v) => v !== "");

  const columns: TableProps<AuditLog>["columns"] = [
    {
      title: "时间",
      dataIndex: "created_at",
      width: 168,
      render: (v: string) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.55)", whiteSpace: "nowrap" }}>
          {formatDateTimeSec(v)}
        </span>
      ),
    },
    {
      title: "操作人",
      dataIndex: "admin_username",
      width: 120,
      render: (v: string) => <span>{v || "—"}</span>,
    },
    {
      title: "动作",
      dataIndex: "action",
      width: 168,
      render: (v: string) => (
        <div>
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
            {labelOf(v)}
          </Tag>
          <div className="adm-cell-sub adm-mono">{v}</div>
        </div>
      ),
    },
    {
      title: "对象类型 / ID",
      key: "target",
      width: 178,
      render: (_: unknown, log) => (
        <span style={{ fontSize: 12.5 }}>
          <span style={{ color: "rgba(0,0,0,.45)" }}>{log.target_type}</span>
          <span style={{ color: "rgba(0,0,0,.35)", margin: "0 5px" }}>/</span>
          <span className="adm-mono" style={{ fontWeight: 500 }}>
            {log.target_id}
          </span>
        </span>
      ),
    },
    {
      title: "摘要",
      key: "summary",
      render: (_: unknown, log) => {
        const summary = JSON.stringify(log.detail ?? {});
        const text = !summary || summary === "{}" ? "—" : summary;
        return (
          <div
            title={text}
            className="adm-mono"
            style={{
              maxWidth: 340,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: 12.5,
              color: "rgba(0,0,0,.55)",
            }}
          >
            {text}
          </div>
        );
      },
    },
    {
      title: "IP",
      dataIndex: "ip",
      width: 128,
      render: (v: string | null) =>
        v ? (
          <span className="adm-mono" style={{ fontSize: 12.5, color: "rgba(0,0,0,.55)" }}>
            {v}
          </span>
        ) : (
          <span style={{ color: "rgba(0,0,0,.35)" }}>—</span>
        ),
    },
  ];

  return (
    <div>
      <AdminPageHead
        title="操作日志"
        sub="只读记录管理员的后台操作（仅超级管理员可见）；点击行首箭头展开完整 detail JSON，日志不可修改或删除"
      />

      <Card className="adm-card" styles={{ body: { padding: 16 } }}>
        <div className="adm-toolbar" style={{ marginBottom: 14 }}>
          <div className="adm-field" style={{ width: 190 }}>
            <label>操作人</label>
            <Select
              style={{ width: "100%" }}
              allowClear
              placeholder="全部操作人"
              value={draft.adminId || undefined}
              onChange={(v) => set("adminId", v ?? "")}
              options={(accountsQuery.data ?? []).map((a) => ({
                value: String(a.id),
                label: `${a.display_name}（${a.username}）`,
              }))}
            />
          </div>
          <div className="adm-field" style={{ width: 170 }}>
            <label>动作</label>
            <Select
              style={{ width: "100%" }}
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="全部动作"
              value={draft.action || undefined}
              onChange={(v) => set("action", v ?? "")}
              options={(actionsQuery.data ?? []).map((a) => ({
                value: a.action,
                label: a.label,
              }))}
            />
          </div>
          <div className="adm-field" style={{ width: 150 }}>
            <label>开始日期</label>
            <Input
              type="date"
              value={draft.dateFrom}
              onChange={(e) => set("dateFrom", e.target.value)}
            />
          </div>
          <div className="adm-field" style={{ width: 150 }}>
            <label>结束日期</label>
            <Input
              type="date"
              value={draft.dateTo}
              onChange={(e) => set("dateTo", e.target.value)}
            />
          </div>
          <Button type="primary" icon={<SearchOutlined />} onClick={submit}>
            查询
          </Button>
          <Button icon={<ReloadOutlined />} onClick={reset} disabled={!hasFilter && !hasDraft}>
            重置
          </Button>
        </div>

        {logsQuery.isError ? (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            message="操作日志加载失败"
            description={errorText(logsQuery.error, "请稍后重试")}
            action={
              <Button size="small" onClick={() => void logsQuery.refetch()}>
                重试
              </Button>
            }
          />
        ) : null}

        <Table<AuditLog>
          rowKey="id"
          size="middle"
          loading={logsQuery.isLoading || logsQuery.isFetching}
          columns={columns}
          dataSource={data?.items ?? []}
          scroll={{ x: 1010 }}
          expandable={{
            expandedRowKeys: expandedId !== null ? [expandedId] : [],
            onExpand: (expanded, record) => setExpandedId(expanded ? record.id : null),
            expandedRowRender: (log) => (
              <div style={{ padding: "4px 0" }}>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: "rgba(0,0,0,.45)",
                    marginBottom: 6,
                  }}
                >
                  detail（完整 JSON）
                </div>
                <pre className="adm-audit-json">{JSON.stringify(log.detail ?? {}, null, 2)}</pre>
              </div>
            ),
          }}
          locale={{
            emptyText: emptyText(
              hasFilter ? "没有符合条件的操作日志" : "暂无操作日志",
              hasFilter ? "试试调整筛选条件或重置后再试" : "管理员的后台操作会自动记录在此",
            ),
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: data?.total ?? 0,
            showSizeChanger: false,
            showTotal: (t) => `共 ${t} 条操作日志`,
            onChange: (p) => {
              setPage(p);
              setExpandedId(null);
            },
          }}
        />
      </Card>
    </div>
  );
}
