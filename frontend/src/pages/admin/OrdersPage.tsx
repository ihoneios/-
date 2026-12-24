import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Table,
  Tabs,
  Tag,
  type TableProps,
} from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { adminOrderApi } from "@/api/adminOrders";
import { adminMsg } from "@/app/admin";
import {
  AdminPageHead,
  AdminThumb,
  OrderStatusTag,
  RefundListText,
  emptyText,
  errorText,
} from "@/components/admin/AdminShared";
import { ORDER_STATUS_LABEL } from "@/lib/constants";
import { formatYuan } from "@/lib/money";
import { formatDateTime, localDateEndIso, localDateStartIso } from "@/lib/time";
import { TRACKING_NO_RE } from "@/lib/validation";
import type {
  AdminOrderListItem,
  AdminOrderQuery,
  OrderStatus,
  RefundStatus,
} from "@/types";

const PAGE_SIZE = 8;

type TabKey = "all" | "paid" | "refund" | "shipped";

const SHIP_COMPANIES = ["中通快递", "圆通速递", "申通快递", "韵达快递", "顺丰速运", "邮政EMS"];

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "全部状态" },
  ...(
    ["pending_payment", "paid", "shipped", "completed", "cancelled", "refunded"] as OrderStatus[]
  ).map((s) => ({ value: s, label: ORDER_STATUS_LABEL[s] })),
];

const REFUND_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "全部退款" },
  { value: "none", label: "无退款" },
  { value: "requested", label: "申请中" },
  { value: "rejected", label: "已拒绝" },
  { value: "completed", label: "已完成" },
];

function TabCount({ count }: { count?: number }) {
  if (count === undefined) return null;
  return <span className="adm-tab-count">{count}</span>;
}

export function OrdersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { modal } = AntdApp.useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const keyword = searchParams.get("keyword") ?? "";
  const statusParam = searchParams.get("status") ?? "";
  const refundParam = searchParams.get("refund_status") ?? "";
  const userId = searchParams.get("user_id") ?? "";
  const createdFrom = searchParams.get("created_from") ?? "";
  const createdTo = searchParams.get("created_to") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const tabParam = searchParams.get("tab") ?? "";
  const activeTab: TabKey = (["paid", "refund", "shipped"].includes(tabParam)
    ? tabParam
    : "all") as TabKey;

  const [draft, setDraft] = useState({
    keyword,
    status: statusParam,
    refundStatus: refundParam,
    createdFrom,
    createdTo,
  });
  useEffect(() => {
    setDraft({
      keyword,
      status: statusParam,
      refundStatus: refundParam,
      createdFrom,
      createdTo,
    });
  }, [keyword, statusParam, refundParam, createdFrom, createdTo]);

  const queryParams = useMemo<AdminOrderQuery>(() => {
    const p: AdminOrderQuery = { page, page_size: PAGE_SIZE };
    if (keyword) p.keyword = keyword;
    if (activeTab === "paid") {
      p.status = "paid";
    } else if (activeTab === "shipped") {
      p.status = "shipped";
    } else if (activeTab === "refund") {
      p.refund_status = "requested";
    } else {
      if (statusParam) p.status = statusParam as OrderStatus;
      if (refundParam) p.refund_status = refundParam as RefundStatus;
    }
    if (userId) p.user_id = Number(userId);
    if (createdFrom) {
      const iso = localDateStartIso(createdFrom);
      if (iso) p.created_from = iso;
    }
    if (createdTo) {
      const iso = localDateEndIso(createdTo);
      if (iso) p.created_to = iso;
    }
    return p;
  }, [page, keyword, activeTab, statusParam, refundParam, userId, createdFrom, createdTo]);

  const listQuery = useQuery({
    queryKey: ["admin", "orders", queryParams],
    queryFn: () => adminOrderApi.list(queryParams),
  });
  const data = listQuery.data;

  // 待收货计数（后端 summary 仅含待发货 / 退款申请中）
  const shippedCountQuery = useQuery({
    queryKey: ["admin", "orders", "shipped-count"],
    queryFn: () => adminOrderApi.list({ status: "shipped", page: 1, page_size: 1 }),
  });
  const shippedCount = shippedCountQuery.data?.total;

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "order"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] }),
    ]);
  };

  const updateParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    setSearchParams(next);
  };

  const switchTab = (key: string) => {
    const next = new URLSearchParams(searchParams);
    next.delete("status");
    next.delete("refund_status");
    next.delete("page");
    if (key === "all") next.delete("tab");
    else next.set("tab", key);
    setSearchParams(next);
  };

  const hasFilter =
    !!keyword || !!statusParam || !!refundParam || !!userId || !!createdFrom || !!createdTo || activeTab !== "all";

  const submitFilters = () => {
    if (draft.createdFrom && draft.createdTo && draft.createdFrom > draft.createdTo) {
      adminMsg.error("下单开始日期不能晚于结束日期");
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete("tab");
    next.delete("page");
    const setOrDelete = (key: string, value: string) => {
      if (value) next.set(key, value);
      else next.delete(key);
    };
    setOrDelete("keyword", draft.keyword.trim());
    setOrDelete("status", draft.status);
    setOrDelete("refund_status", draft.refundStatus);
    setOrDelete("created_from", draft.createdFrom);
    setOrDelete("created_to", draft.createdTo);
    setSearchParams(next);
  };

  const resetFilters = () => {
    setDraft({ keyword: "", status: "", refundStatus: "", createdFrom: "", createdTo: "" });
    setSearchParams({});
  };

  // ------------------------------ 发货 ------------------------------
  const [shipTarget, setShipTarget] = useState<AdminOrderListItem | null>(null);
  const [shipCompany, setShipCompany] = useState(SHIP_COMPANIES[0]);
  const [shipNo, setShipNo] = useState("");
  const [shipErrors, setShipErrors] = useState<{ company?: string; no?: string }>({});
  const [busy, setBusy] = useState(false);

  const openShip = (item: AdminOrderListItem) => {
    setShipTarget(item);
    setShipCompany(SHIP_COMPANIES[0]);
    setShipNo("");
    setShipErrors({});
  };

  const submitShip = async () => {
    if (!shipTarget || busy) return;
    const fe: { company?: string; no?: string } = {};
    const company = shipCompany.trim();
    const no = shipNo.trim();
    if (!company) fe.company = "请选择快递公司";
    else if (company.length > 30) fe.company = "快递公司最多 30 个字";
    if (!no) fe.no = "请填写运单号";
    else if (no.length > 40) fe.no = "运单号最多 40 位";
    else if (!TRACKING_NO_RE.test(no)) fe.no = "运单号仅支持字母、数字和连字符（-）";
    setShipErrors(fe);
    if (Object.keys(fe).length > 0) return;
    setBusy(true);
    try {
      await adminOrderApi.ship(shipTarget.order_no, {
        tracking_company: company,
        tracking_no: no,
      });
      adminMsg.success("发货成功，订单已变为待收货");
      setShipTarget(null);
      await refresh();
    } catch (e) {
      adminMsg.error(errorText(e, "发货失败，请稍后重试"));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------ 关闭 ------------------------------
  const [closeTarget, setCloseTarget] = useState<AdminOrderListItem | null>(null);
  const [closeReason, setCloseReason] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);

  const openClose = (item: AdminOrderListItem) => {
    setCloseTarget(item);
    setCloseReason("");
    setCloseError(null);
  };

  const submitClose = async () => {
    if (!closeTarget || busy) return;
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
      adminMsg.success("订单已关闭，库存已回补");
      setCloseTarget(null);
      await refresh();
    } catch (e) {
      adminMsg.error(errorText(e, "关闭订单失败，请稍后重试"));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------ 完成 ------------------------------
  const confirmComplete = (item: AdminOrderListItem) => {
    modal.confirm({
      title: "完成订单",
      content: `确定将订单「${item.order_no}」标记为已完成吗？完成后不可撤销，用户不可再申请退款。`,
      okText: "确认完成",
      cancelText: "取消",
      onOk: async () => {
        try {
          await adminOrderApi.complete(item.order_no);
          adminMsg.success("订单已完成");
          await refresh();
        } catch (e) {
          adminMsg.error(errorText(e, "操作失败，请稍后重试"));
          await refresh();
        }
      },
    });
  };

  const columns: TableProps<AdminOrderListItem>["columns"] = [
    {
      title: "订单号",
      dataIndex: "order_no",
      width: 178,
      render: (no: string) => (
        <Link
          to={`/admin/orders/${encodeURIComponent(no)}`}
          className="adm-mono"
          style={{ color: "#1677ff", fontSize: 12.5, whiteSpace: "nowrap" }}
        >
          {no}
        </Link>
      ),
    },
    {
      title: "买家",
      key: "buyer",
      width: 168,
      render: (_: unknown, item) => (
        <div style={{ minWidth: 0 }}>
          <div className="adm-cell-title">{item.user.nickname || "未设置昵称"}</div>
          <div className="adm-cell-sub">{item.user.email || "—"}</div>
        </div>
      ),
    },
    {
      title: "商品摘要",
      key: "items",
      render: (_: unknown, item) => {
        const first = item.items_summary[0];
        if (!first) {
          return <span className="adm-cell-sub">共 {item.item_count} 件</span>;
        }
        return (
          <div className="adm-order-item-main">
            <AdminThumb src={first.image_url} alt={first.title} size={36} />
            <div className="info" style={{ minWidth: 0 }}>
              <div className="adm-cell-title" style={{ fontSize: 13 }}>
                {first.title}
              </div>
              <div className="adm-cell-sub">
                共 {item.item_count} 件 · {item.items_summary.length} 种商品
              </div>
            </div>
          </div>
        );
      },
    },
    {
      title: "实付",
      key: "amount",
      width: 108,
      render: (_: unknown, item) =>
        item.status === "pending_payment" ? (
          <div>
            <div className="adm-mono" style={{ color: "#d46b08", fontWeight: 500 }}>
              {formatYuan(item.payable_amount)}
            </div>
            <div className="adm-cell-sub">待支付</div>
          </div>
        ) : (
          <span className="adm-mono" style={{ fontWeight: 500 }}>
            {formatYuan(item.paid_amount)}
          </span>
        ),
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 108,
      render: (_: unknown, item) => (
        <OrderStatusTag status={item.status} refundStatus={item.refund_status} />
      ),
    },
    {
      title: "退款",
      dataIndex: "refund_status",
      width: 88,
      render: (v: RefundStatus) => <RefundListText status={v} />,
    },
    {
      title: "下单时间",
      dataIndex: "created_at",
      width: 146,
      render: (v: string) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 186,
      render: (_: unknown, item) => {
        const actions = item.allowed_actions ?? [];
        return (
          <div className="adm-ops">
            <Button
              type="link"
              size="small"
              onClick={() => navigate(`/admin/orders/${encodeURIComponent(item.order_no)}`)}
            >
              详情
            </Button>
            {actions.includes("ship") ? (
              <Button type="primary" size="small" onClick={() => openShip(item)}>
                发货
              </Button>
            ) : null}
            {actions.includes("approve_refund") || actions.includes("reject_refund") ? (
              <Button
                size="small"
                style={{ background: "#faad14", borderColor: "#faad14", color: "#fff" }}
                onClick={() =>
                  navigate(`/admin/orders/${encodeURIComponent(item.order_no)}?refund=1`)
                }
              >
                审核
              </Button>
            ) : null}
            {actions.includes("close") ? (
              <Button size="small" danger onClick={() => openClose(item)}>
                关闭
              </Button>
            ) : null}
            {actions.includes("complete") ? (
              <Button
                size="small"
                style={{ background: "#52c41a", borderColor: "#52c41a", color: "#fff" }}
                onClick={() => confirmComplete(item)}
              >
                完成
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <div>
      <AdminPageHead
        title="订单管理"
        sub="订单列表与状态流转：模拟发货、退款审核、关闭待付款订单、人工完成订单"
        extra={
          <Button onClick={() => navigate("/admin/dashboard")}>返回看板</Button>
        }
      />

      <Card className="adm-card" styles={{ body: { padding: "4px 16px 16px" } }}>
        <Tabs
          activeKey={activeTab}
          onChange={switchTab}
          items={[
            { key: "all", label: "全部" },
            {
              key: "paid",
              label: (
                <span>
                  待发货
                  <TabCount count={data?.summary.pending_ship ?? (listQuery.isLoading ? undefined : 0)} />
                </span>
              ),
            },
            {
              key: "refund",
              label: (
                <span>
                  退款申请中
                  <TabCount count={data?.summary.refund_requested ?? (listQuery.isLoading ? undefined : 0)} />
                </span>
              ),
            },
            {
              key: "shipped",
              label: (
                <span>
                  待收货
                  <TabCount count={shippedCount ?? (shippedCountQuery.isLoading ? undefined : 0)} />
                </span>
              ),
            },
          ]}
        />

        <div className="adm-toolbar" style={{ marginBottom: 14 }}>
          <div className="adm-field" style={{ flex: "1 1 200px", maxWidth: 260 }}>
            <label>关键词</label>
            <Input
              allowClear
              maxLength={60}
              placeholder="订单号 / 收货人 / 手机号"
              prefix={<SearchOutlined style={{ color: "rgba(0,0,0,.25)" }} />}
              value={draft.keyword}
              onChange={(e) => setDraft((d) => ({ ...d, keyword: e.target.value }))}
              onPressEnter={submitFilters}
            />
          </div>
          <div className="adm-field" style={{ width: 140 }}>
            <label>状态</label>
            <Select
              value={draft.status}
              style={{ width: "100%" }}
              options={STATUS_OPTIONS}
              onChange={(v) => setDraft((d) => ({ ...d, status: v }))}
            />
          </div>
          <div className="adm-field" style={{ width: 132 }}>
            <label>退款</label>
            <Select
              value={draft.refundStatus}
              style={{ width: "100%" }}
              options={REFUND_OPTIONS}
              onChange={(v) => setDraft((d) => ({ ...d, refundStatus: v }))}
            />
          </div>
          <div className="adm-field" style={{ width: 156 }}>
            <label>下单开始日期</label>
            <Input
              type="date"
              value={draft.createdFrom}
              onChange={(e) => setDraft((d) => ({ ...d, createdFrom: e.target.value }))}
            />
          </div>
          <div className="adm-field" style={{ width: 156 }}>
            <label>下单结束日期</label>
            <Input
              type="date"
              value={draft.createdTo}
              onChange={(e) => setDraft((d) => ({ ...d, createdTo: e.target.value }))}
            />
          </div>
          <Button type="primary" icon={<SearchOutlined />} onClick={submitFilters}>
            查询
          </Button>
          <Button icon={<ReloadOutlined />} onClick={resetFilters} disabled={!hasFilter}>
            重置
          </Button>
        </div>

        {userId ? (
          <div style={{ marginBottom: 12 }}>
            <Tag
              color="blue"
              closable
              onClose={() => updateParams({ user_id: null, page: null })}
            >
              仅看用户 #{userId} 的订单
            </Tag>
          </div>
        ) : null}

        {listQuery.isError ? (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            message="订单列表加载失败"
            description={errorText(listQuery.error, "请稍后重试")}
            action={
              <Button size="small" onClick={() => void listQuery.refetch()}>
                重试
              </Button>
            }
          />
        ) : null}

        <Table<AdminOrderListItem>
          rowKey="order_no"
          size="middle"
          loading={listQuery.isLoading || listQuery.isFetching}
          columns={columns}
          dataSource={data?.items ?? []}
          scroll={{ x: 1110 }}
          locale={{
            emptyText: emptyText(
              hasFilter ? "没有符合条件的订单" : "还没有订单",
              hasFilter ? "调整筛选条件或重置后再试" : undefined,
            ),
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: data?.total ?? 0,
            showSizeChanger: false,
            showTotal: (t) => `共 ${t} 笔订单`,
            onChange: (p) => updateParams({ page: p > 1 ? String(p) : null }),
          }}
        />
      </Card>

      {/* 发货弹窗 */}
      <Modal
        open={!!shipTarget}
        title="订单发货"
        onCancel={() => {
          if (!busy) setShipTarget(null);
        }}
        maskClosable={!busy}
        footer={[
          <Button key="cancel" onClick={() => setShipTarget(null)} disabled={busy}>
            取消
          </Button>,
          <Button key="ok" type="primary" loading={busy} onClick={() => void submitShip()}>
            确认发货
          </Button>,
        ]}
      >
        {shipTarget ? (
          <>
            <div
              style={{
                marginBottom: 14,
                padding: "10px 12px",
                borderRadius: 8,
                background: "#fafafa",
                fontSize: 12.5,
                lineHeight: 1.9,
                color: "rgba(0,0,0,.65)",
              }}
            >
              <div>
                订单号：
                <span className="adm-mono" style={{ color: "rgba(0,0,0,.88)" }}>
                  {shipTarget.order_no}
                </span>
              </div>
              <div>
                买家：{shipTarget.user.nickname || "未设置昵称"} · 共 {shipTarget.item_count} 件
              </div>
              <div style={{ color: "#d46b08" }}>
                提交后订单将变为「待收货」，请确认收货信息与运单号无误。
              </div>
            </div>
            <div className="adm-form-item" style={{ marginBottom: 14 }}>
              <label>
                <span className="req">*</span>快递公司
              </label>
              <Select
                style={{ width: "100%" }}
                value={shipCompany}
                status={shipErrors.company ? "error" : undefined}
                options={SHIP_COMPANIES.map((c) => ({ value: c, label: c }))}
                onChange={(v) => {
                  setShipCompany(v);
                  setShipErrors((p) => ({ ...p, company: undefined }));
                }}
              />
              {shipErrors.company ? <div className="err-msg">{shipErrors.company}</div> : null}
            </div>
            <div className="adm-form-item">
              <label>
                <span className="req">*</span>运单号
              </label>
              <Input
                maxLength={40}
                placeholder="如：SF1234567890"
                value={shipNo}
                status={shipErrors.no ? "error" : undefined}
                onChange={(e) => {
                  setShipNo(e.target.value);
                  setShipErrors((p) => ({ ...p, no: undefined }));
                }}
                onPressEnter={() => void submitShip()}
              />
              {shipErrors.no ? (
                <div className="err-msg">{shipErrors.no}</div>
              ) : (
                <div className="hint" style={{ marginTop: 4, fontSize: 12, color: "rgba(0,0,0,.45)" }}>
                  仅支持字母、数字和连字符（-），最多 40 位。
                </div>
              )}
            </div>
          </>
        ) : null}
      </Modal>

      {/* 关闭订单弹窗 */}
      <Modal
        open={!!closeTarget}
        title="关闭订单"
        onCancel={() => {
          if (!busy) setCloseTarget(null);
        }}
        maskClosable={!busy}
        footer={[
          <Button key="cancel" onClick={() => setCloseTarget(null)} disabled={busy}>
            取消
          </Button>,
          <Button key="ok" danger type="primary" loading={busy} onClick={() => void submitClose()}>
            确认关闭
          </Button>,
        ]}
      >
        {closeTarget ? (
          <>
            <div
              style={{
                marginBottom: 14,
                padding: "10px 12px",
                borderRadius: 8,
                background: "#fafafa",
                fontSize: 12.5,
                lineHeight: 1.9,
                color: "rgba(0,0,0,.65)",
              }}
            >
              <div>
                订单号：
                <span className="adm-mono" style={{ color: "rgba(0,0,0,.88)" }}>
                  {closeTarget.order_no}
                </span>
              </div>
              <div style={{ color: "#d46b08" }}>
                关闭后将回补占用库存，订单变为「已取消」，无法恢复。仅待付款订单可关闭。
              </div>
            </div>
            <div className="adm-form-item">
              <label>
                <span className="req">*</span>关闭原因
              </label>
              <Input.TextArea
                rows={3}
                maxLength={200}
                showCount
                placeholder="请填写关闭原因（用户可见的取消说明）"
                value={closeReason}
                status={closeError ? "error" : undefined}
                onChange={(e) => {
                  setCloseReason(e.target.value);
                  setCloseError(null);
                }}
              />
              {closeError ? <div className="err-msg">{closeError}</div> : null}
            </div>
          </>
        ) : null}
      </Modal>
    </div>
  );
}
