import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Drawer,
  Input,
  Select,
  Skeleton,
  Switch,
  Table,
  Tabs,
  type TableProps,
} from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { adminOpsApi } from "@/api/adminOps";
import { adminOrderApi } from "@/api/adminOrders";
import { adminMsg } from "@/app/admin";
import { AdminAccountsPanel } from "@/components/admin/AdminAccountsPanel";
import {
  AdminPageHead,
  OrderStatusTag,
  UserStatusText,
  emptyText,
  errorText,
} from "@/components/admin/AdminShared";
import { formatYuan } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { useAdminAuthStore } from "@/stores/adminAuth";
import type { Customer, UserStatus } from "@/types";

const PAGE_SIZE = 8;

const STATUS_OPTIONS = [
  { value: "", label: "全部状态" },
  { value: "active", label: "启用" },
  { value: "disabled", label: "已禁用" },
];

export function CustomersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { modal } = AntdApp.useApp();
  const admin = useAdminAuthStore((s) => s.admin);
  const isSuper = admin?.role === "super_admin";
  const [searchParams, setSearchParams] = useSearchParams();
  const warnedRef = useRef(false);

  const keyword = searchParams.get("keyword") ?? "";
  const status = (searchParams.get("status") ?? "") as UserStatus | "";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const tabParam = searchParams.get("tab") ?? "";
  const activeTab: "users" | "admins" = isSuper && tabParam === "admins" ? "admins" : "users";

  // 运营尝试访问管理员账号 Tab → 提示并回退用户列表
  useEffect(() => {
    if (tabParam === "admins" && !isSuper) {
      if (!warnedRef.current) {
        warnedRef.current = true;
        adminMsg.warning("仅超级管理员可查看管理员账号");
      }
      const next = new URLSearchParams(searchParams);
      next.delete("tab");
      setSearchParams(next, { replace: true });
    }
  }, [tabParam, isSuper, searchParams, setSearchParams]);

  const [draft, setDraft] = useState({ keyword, status });
  useEffect(() => {
    setDraft({ keyword, status });
  }, [keyword, status]);

  const updateParams = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (resetPage) next.delete("page");
    setSearchParams(next);
  };

  const switchTab = (key: string) => {
    const next = new URLSearchParams(searchParams);
    if (key === "admins") next.set("tab", "admins");
    else next.delete("tab");
    setSearchParams(next);
  };

  const customersQuery = useQuery({
    queryKey: ["admin", "customers", keyword, status, page],
    queryFn: () =>
      adminOpsApi.customers({
        keyword: keyword || undefined,
        status: status || undefined,
        page,
        page_size: PAGE_SIZE,
      }),
    enabled: activeTab === "users",
  });
  const data = customersQuery.data;

  const accountsCountQuery = useQuery({
    queryKey: ["admin", "accounts"],
    queryFn: adminOpsApi.accounts,
    enabled: isSuper,
  });

  const refresh = async (userId?: number) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "customers"] }),
      userId != null
        ? queryClient.invalidateQueries({ queryKey: ["admin", "customer", userId] })
        : Promise.resolve(),
      userId != null
        ? queryClient.invalidateQueries({ queryKey: ["admin", "customer-orders", userId] })
        : Promise.resolve(),
    ]);
  };

  const submitFilters = () => {
    updateParams({
      keyword: draft.keyword.trim() || null,
      status: draft.status || null,
    });
  };

  const resetFilters = () => {
    setDraft({ keyword: "", status: "" });
    const next = new URLSearchParams(searchParams);
    next.delete("keyword");
    next.delete("status");
    next.delete("page");
    setSearchParams(next);
  };

  const hasFilter = !!keyword || !!status;

  // ------------------------------ 启停用户 ------------------------------
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const requestToggle = (c: Customer) => {
    const disabling = c.status === "active";
    const label = `${c.nickname || "未设置昵称"}（${c.email ?? "—"}）`;
    modal.confirm({
      title: disabling ? "禁用用户" : "启用用户",
      content: disabling
        ? `确定禁用用户 ${label} 吗？禁用后该用户将无法登录，现有登录令牌立即失效；历史订单不受影响。`
        : `确定启用用户 ${label} 吗？启用后该用户可重新登录并下单，历史订单不受影响。`,
      okText: disabling ? "确认禁用" : "确认启用",
      okButtonProps: disabling ? { danger: true } : undefined,
      cancelText: "取消",
      onOk: async () => {
        setTogglingId(c.id);
        try {
          await adminOpsApi.updateCustomerStatus(c.id, disabling ? "disabled" : "active");
          adminMsg.success(disabling ? "用户已禁用，现有令牌已失效" : "用户已启用");
          await refresh(c.id);
        } catch (e) {
          adminMsg.error(errorText(e, "操作失败，请稍后重试"));
          await refresh(c.id);
        } finally {
          setTogglingId(null);
        }
      },
    });
  };

  // ------------------------------ 用户详情抽屉 ------------------------------
  const [detailId, setDetailId] = useState<number | null>(null);

  const detailQuery = useQuery({
    queryKey: ["admin", "customer", detailId],
    queryFn: () => adminOpsApi.customer(detailId as number),
    enabled: detailId !== null,
  });
  const detail = detailQuery.data;

  const recentOrdersQuery = useQuery({
    queryKey: ["admin", "customer-orders", detailId],
    queryFn: () =>
      adminOrderApi.list({ user_id: detailId as number, page: 1, page_size: 5 }),
    enabled: detailId !== null,
  });

  const columns: TableProps<Customer>["columns"] = [
    {
      title: "昵称",
      dataIndex: "nickname",
      width: 130,
      render: (v: string) => <span className="adm-cell-title">{v || "未设置昵称"}</span>,
    },
    {
      title: "邮箱",
      dataIndex: "email",
      render: (v: string | null) => <span>{v || "—"}</span>,
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 150,
      render: (_: unknown, c) => (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Switch
            size="small"
            checked={c.status === "active"}
            loading={togglingId === c.id}
            onChange={() => requestToggle(c)}
            aria-label={`切换用户 ${c.email ?? c.id} 的启用状态`}
          />
          <UserStatusText status={c.status} />
        </div>
      ),
    },
    {
      title: "订单数",
      dataIndex: "order_count",
      width: 84,
      render: (v: number) => <span className="adm-mono">{v}</span>,
    },
    {
      title: "累计实付",
      dataIndex: "total_paid_amount",
      width: 116,
      render: (v: number) => (
        <span className="adm-mono" style={{ fontWeight: 500 }}>
          {formatYuan(v)}
        </span>
      ),
    },
    {
      title: "注册时间",
      dataIndex: "created_at",
      width: 148,
      render: (v: string) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "最近登录",
      dataIndex: "last_login_at",
      width: 148,
      render: (v: string | null) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 116,
      render: (_: unknown, c) => (
        <div className="adm-ops">
          <Button type="link" size="small" onClick={() => setDetailId(c.id)}>
            详情
          </Button>
          {c.status === "active" ? (
            <Button type="link" size="small" danger onClick={() => requestToggle(c)}>
              禁用
            </Button>
          ) : (
            <Button
              type="link"
              size="small"
              style={{ color: "#389e0d" }}
              onClick={() => requestToggle(c)}
            >
              启用
            </Button>
          )}
        </div>
      ),
    },
  ];

  const tabItems = useMemo(() => {
    const items = [
      {
        key: "users",
        label: (
          <span>
            用户列表
            {data ? <span className="adm-tab-count">{data.total}</span> : null}
          </span>
        ),
      },
    ];
    if (isSuper) {
      items.push({
        key: "admins",
        label: (
          <span>
            管理员账号
            {accountsCountQuery.data ? (
              <span className="adm-tab-count">{accountsCountQuery.data.length}</span>
            ) : null}
          </span>
        ),
      });
    }
    return items;
  }, [data, isSuper, accountsCountQuery.data]);

  return (
    <div>
      <AdminPageHead
        title="用户管理"
        sub="前台用户列表（启用 / 禁用）与管理员账号（仅超管可见）"
      />

      <Card className="adm-card" styles={{ body: { padding: "4px 16px 16px" } }}>
        <Tabs activeKey={activeTab} onChange={switchTab} items={tabItems} />

        {activeTab === "admins" && isSuper ? (
          <AdminAccountsPanel />
        ) : (
          <>
            <div className="adm-toolbar" style={{ marginBottom: 14 }}>
              <div className="adm-field" style={{ flex: "1 1 220px", maxWidth: 300 }}>
                <label>关键词</label>
                <Input
                  allowClear
                  maxLength={60}
                  placeholder="邮箱 / 昵称"
                  prefix={<SearchOutlined style={{ color: "rgba(0,0,0,.25)" }} />}
                  value={draft.keyword}
                  onChange={(e) => setDraft((d) => ({ ...d, keyword: e.target.value }))}
                  onPressEnter={submitFilters}
                />
              </div>
              <div className="adm-field" style={{ width: 140 }}>
                <label>状态</label>
                <Select
                  style={{ width: "100%" }}
                  value={draft.status}
                  options={STATUS_OPTIONS}
                  onChange={(v) => setDraft((d) => ({ ...d, status: v }))}
                />
              </div>
              <Button type="primary" icon={<SearchOutlined />} onClick={submitFilters}>
                查询
              </Button>
              <Button icon={<ReloadOutlined />} onClick={resetFilters} disabled={!hasFilter}>
                重置
              </Button>
            </div>

            {customersQuery.isError ? (
              <Alert
                type="error"
                showIcon
                style={{ marginBottom: 12 }}
                message="用户列表加载失败"
                description={errorText(customersQuery.error, "请稍后重试")}
                action={
                  <Button size="small" onClick={() => void customersQuery.refetch()}>
                    重试
                  </Button>
                }
              />
            ) : null}

            <Table<Customer>
              rowKey="id"
              size="middle"
              loading={customersQuery.isLoading || customersQuery.isFetching}
              columns={columns}
              dataSource={data?.items ?? []}
              scroll={{ x: 1020 }}
              locale={{
                emptyText: emptyText(
                  hasFilter ? "没有符合条件的用户" : "还没有前台用户",
                  hasFilter ? "试试调整筛选条件" : undefined,
                ),
              }}
              pagination={{
                current: page,
                pageSize: PAGE_SIZE,
                total: data?.total ?? 0,
                showSizeChanger: false,
                showTotal: (t) => `共 ${t} 位用户`,
                onChange: (p) => updateParams({ page: p > 1 ? String(p) : null }, false),
              }}
            />
          </>
        )}
      </Card>

      {/* 用户详情抽屉 */}
      <Drawer
        title="用户详情"
        width={460}
        open={detailId !== null}
        onClose={() => setDetailId(null)}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button onClick={() => setDetailId(null)}>关闭</Button>
            <Button
              type="primary"
              disabled={!detail}
              onClick={() => {
                if (!detail) return;
                setDetailId(null);
                navigate(`/admin/orders?user_id=${detail.id}`);
              }}
            >
              查看该用户订单
            </Button>
          </div>
        }
      >
        {detailQuery.isError ? (
          <Alert
            type="error"
            showIcon
            message="用户详情加载失败"
            description={errorText(detailQuery.error, "请稍后重试")}
          />
        ) : detailQuery.isLoading || !detail ? (
          <Skeleton active paragraph={{ rows: 6 }} />
        ) : (
          <>
            <div className="adm-user-head">
              <span className="adm-user-avatar">
                {(detail.nickname || detail.email || "用").slice(0, 1).toUpperCase()}
              </span>
              <div className="info">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <b style={{ fontSize: 15 }}>{detail.nickname || "未设置昵称"}</b>
                  <UserStatusText status={detail.status} />
                </div>
                <span className="adm-cell-sub" style={{ display: "block" }}>
                  {detail.email || "—"}
                </span>
              </div>
            </div>

            <div className="adm-stat-mini">
              <div className="sm">
                <span>订单数（含已退款）</span>
                <b>{detail.order_count}</b>
              </div>
              <div className="sm">
                <span>累计实付</span>
                <b style={{ color: "#1677ff" }}>{formatYuan(detail.total_paid_amount)}</b>
              </div>
            </div>

            <div className="adm-drawer-list" style={{ marginBottom: 12 }}>
              <div className="row">
                <span>用户 ID</span>
                <b className="adm-mono">#{detail.id}</b>
              </div>
              <div className="row">
                <span>手机号</span>
                <b>{detail.phone || "—"}</b>
              </div>
              <div className="row">
                <span>注册时间</span>
                <b>{formatDateTime(detail.created_at)}</b>
              </div>
              <div className="row">
                <span>最近登录</span>
                <b>{formatDateTime(detail.last_login_at)}</b>
              </div>
            </div>

            <div
              style={{
                marginBottom: 16,
                padding: "8px 10px",
                borderRadius: 6,
                background: "#fafafa",
                fontSize: 12,
                lineHeight: 1.7,
                color: "rgba(0,0,0,.45)",
              }}
            >
              累计实付口径：仅统计 paid / shipped / completed 状态订单，不含已取消与已退款。
            </div>

            <div style={{ marginBottom: 8, fontSize: 14, fontWeight: 600 }}>最近订单</div>
            {recentOrdersQuery.isLoading ? (
              <Skeleton active paragraph={{ rows: 3 }} />
            ) : !recentOrdersQuery.data || recentOrdersQuery.data.items.length === 0 ? (
              <div
                style={{
                  padding: "18px 8px",
                  borderRadius: 8,
                  background: "#fafafa",
                  textAlign: "center",
                  fontSize: 13,
                  color: "rgba(0,0,0,.45)",
                }}
              >
                该用户还没有订单
              </div>
            ) : (
              <div style={{ border: "1px solid #f0f0f0", borderRadius: 8, overflow: "hidden" }}>
                {recentOrdersQuery.data.items.map((o) => (
                  <div
                    key={o.order_no}
                    className="adm-row-clickable"
                    onClick={() => {
                      setDetailId(null);
                      navigate(`/admin/orders/${encodeURIComponent(o.order_no)}`);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "9px 12px",
                      borderBottom: "1px solid #f0f0f0",
                      fontSize: 13,
                    }}
                  >
                    <span
                      className="adm-mono"
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontWeight: 500,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {o.order_no}
                    </span>
                    <OrderStatusTag status={o.status} refundStatus={o.refund_status} />
                    <span
                      className="adm-mono"
                      style={{
                        width: 78,
                        textAlign: "right",
                        fontSize: 12,
                        color: "rgba(0,0,0,.65)",
                      }}
                    >
                      {formatYuan(o.paid_amount > 0 ? o.paid_amount : o.payable_amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div style={{ marginTop: 6, fontSize: 12, color: "rgba(0,0,0,.45)" }}>
              仅展示最近 5 笔订单，点击可查看订单详情。
            </div>
          </>
        )}
      </Drawer>
    </div>
  );
}
