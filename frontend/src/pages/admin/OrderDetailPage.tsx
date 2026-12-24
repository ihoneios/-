import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Checkbox,
  Input,
  Modal,
  Radio,
  Select,
  Skeleton,
  Steps,
  Table,
  Tag,
  type TableProps,
} from "antd";
import {
  ArrowLeftOutlined,
  AuditOutlined,
  CheckCircleOutlined,
  InboxOutlined,
  SendOutlined,
  StopOutlined,
} from "@ant-design/icons";
import { ApiError } from "@/api/http";
import { adminOpsApi } from "@/api/adminOps";
import { adminOrderApi } from "@/api/adminOrders";
import { adminMsg } from "@/app/admin";
import {
  AdminPageHead,
  AdminThumb,
  OrderStatusTag,
  RefundTag,
  errorText,
  validationErrors,
} from "@/components/admin/AdminShared";
import { PRODUCT_TYPE_LABEL } from "@/lib/constants";
import { formatYuan, formatYuanShort } from "@/lib/money";
import { formatDate, formatDateTime, formatDateTimeSec } from "@/lib/time";
import { TRACKING_NO_RE } from "@/lib/validation";
import type { AdminOrderDetail, OrderItem } from "@/types";

const SHIP_COMPANIES = ["中通快递", "圆通速递", "申通快递", "韵达快递", "顺丰速运", "邮政EMS"];

function payMethodLabel(method: string | null | undefined): string {
  if (!method) return "—";
  if (method === "mock") return "模拟支付（Mock）";
  return method;
}

function payStatusTag(status: string) {
  if (status === "success") return <Tag color="green">已支付</Tag>;
  if (status === "refunded") return <Tag color="red">已退款</Tag>;
  if (status === "pending") return <Tag color="gold">待支付</Tag>;
  if (status === "failed") return <Tag>已失败</Tag>;
  return <Tag>{status}</Tag>;
}

function cancelByLabel(by: string | null | undefined): string {
  if (by === "user") return "买家取消";
  if (by === "admin") return "运营关闭";
  if (by === "system") return "系统超时关闭";
  return "—";
}

export function AdminOrderDetailPage() {
  const { orderNo = "" } = useParams<{ orderNo: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { modal } = AntdApp.useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const detailQuery = useQuery({
    queryKey: ["admin", "order", orderNo],
    queryFn: () => adminOrderApi.get(orderNo),
    enabled: !!orderNo,
    retry: false,
  });
  const order = detailQuery.data;

  const settingsQuery = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: adminOpsApi.settings,
    staleTime: 60_000,
  });
  const freeThreshold =
    typeof settingsQuery.data?.["shop.free_shipping_threshold"] === "number"
      ? (settingsQuery.data["shop.free_shipping_threshold"] as number)
      : 9900;

  const restockQuery = useQuery({
    queryKey: ["admin", "order", orderNo, "restock-check", order?.refund?.status ?? "none"],
    queryFn: () =>
      adminOrderApi.inventoryLogs({
        order_no: orderNo,
        type: "refund_restock",
        page: 1,
        page_size: 1,
      }),
    enabled: !!order && order.refund?.status === "completed",
  });

  const applyOrder = (updated: AdminOrderDetail) => {
    queryClient.setQueryData(["admin", "order", orderNo], updated);
  };

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "order", orderNo] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] }),
    ]);
  };

  // ------------------------------ 管理员备注 ------------------------------
  const [noteDraft, setNoteDraft] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [noteTouched, setNoteTouched] = useState(false);

  useEffect(() => {
    if (!order) return;
    if (!noteTouched) setNoteDraft(order.admin_note ?? "");
  }, [order, noteTouched]);

  useEffect(() => {
    setNoteTouched(false);
    setNoteDraft("");
    setNoteError(null);
  }, [orderNo]);

  const noteDirty = !!order && noteDraft !== (order.admin_note ?? "");

  const saveNote = async () => {
    if (!order || savingNote) return;
    if (noteDraft.length > 500) {
      setNoteError("管理员备注最多 500 字");
      return;
    }
    setSavingNote(true);
    setNoteError(null);
    try {
      const updated = await adminOrderApi.updateNote(
        order.order_no,
        noteDraft.trim() ? noteDraft.trim() : null,
      );
      applyOrder(updated);
      setNoteTouched(false);
      setNoteDraft(updated.admin_note ?? "");
      adminMsg.success("备注已保存（仅后台可见）");
      await queryClient.invalidateQueries({ queryKey: ["admin", "order", orderNo] });
    } catch (e) {
      adminMsg.error(errorText(e, "备注保存失败，请稍后重试"));
    } finally {
      setSavingNote(false);
    }
  };

  // ------------------------------ 弹窗状态 ------------------------------
  const [shipOpen, setShipOpen] = useState(false);
  const [shipCompany, setShipCompany] = useState(SHIP_COMPANIES[0]);
  const [shipNo, setShipNo] = useState("");
  const [shipErrors, setShipErrors] = useState<{ company?: string; no?: string }>({});
  const [busy, setBusy] = useState(false);

  const [closeOpen, setCloseOpen] = useState(false);
  const [closeReason, setCloseReason] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);

  const [refundOpen, setRefundOpen] = useState(false);
  const [refundMode, setRefundMode] = useState<"approve" | "reject">("approve");
  const [restock, setRestock] = useState(true);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);

  // 从订单列表「审核」跳转时自动打开退款审核弹窗
  useEffect(() => {
    if (!order) return;
    if (searchParams.get("refund") === "1") {
      if (order.allowed_actions.includes("approve_refund") || order.allowed_actions.includes("reject_refund")) {
        openRefundReview();
      }
      const next = new URLSearchParams(searchParams);
      next.delete("refund");
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  const openShip = () => {
    setShipCompany(SHIP_COMPANIES[0]);
    setShipNo("");
    setShipErrors({});
    setShipOpen(true);
  };

  const openClose = () => {
    setCloseReason("");
    setCloseError(null);
    setCloseOpen(true);
  };

  const openRefundReview = () => {
    setRefundMode("approve");
    setRestock(true);
    setRejectReason("");
    setRejectError(null);
    setRefundOpen(true);
  };

  const submitShip = async () => {
    if (!order || busy) return;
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
      const updated = await adminOrderApi.ship(order.order_no, {
        tracking_company: company,
        tracking_no: no,
      });
      applyOrder(updated);
      setShipOpen(false);
      adminMsg.success("发货成功，订单已变为待收货");
      await refresh();
    } catch (e) {
      adminMsg.error(errorText(e, "发货失败，请稍后重试"));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const submitClose = async () => {
    if (!order || busy) return;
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
      const updated = await adminOrderApi.close(order.order_no, reason);
      applyOrder(updated);
      setCloseOpen(false);
      adminMsg.success("订单已关闭，库存已回补");
      await refresh();
    } catch (e) {
      adminMsg.error(errorText(e, "关闭订单失败，请稍后重试"));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const confirmComplete = () => {
    if (!order) return;
    modal.confirm({
      title: "完成订单",
      content: `确定将订单「${order.order_no}」标记为已完成吗？仅已发货订单可完成，完成后不可撤销，买家不可再申请退款。`,
      okText: "确认完成",
      cancelText: "取消",
      onOk: async () => {
        try {
          const updated = await adminOrderApi.complete(order.order_no);
          applyOrder(updated);
          adminMsg.success("订单已完成");
          await refresh();
        } catch (e) {
          adminMsg.error(errorText(e, "操作失败，请稍后重试"));
          await refresh();
        }
      },
    });
  };

  const submitRefund = async () => {
    if (!order || busy) return;
    if (refundMode === "reject") {
      const reason = rejectReason.trim();
      if (!reason) {
        setRejectError("请填写拒绝原因");
        return;
      }
      if (reason.length > 200) {
        setRejectError("拒绝原因最多 200 个字");
        return;
      }
      setBusy(true);
      try {
        const updated = await adminOrderApi.rejectRefund(order.order_no, reason);
        applyOrder(updated);
        setRefundOpen(false);
        adminMsg.success("已拒绝退款申请，订单保持待发货");
        await refresh();
      } catch (e) {
        if (e instanceof ApiError && e.code === "VALIDATION_ERROR") {
          const map = validationErrors(e);
          setRejectError(map.reason ?? errorText(e, "拒绝原因不符合要求"));
        } else {
          adminMsg.error(errorText(e, "操作失败，请稍后重试"));
          await refresh();
        }
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    try {
      const updated = await adminOrderApi.approveRefund(order.order_no, restock);
      applyOrder(updated);
      setRefundOpen(false);
      adminMsg.success("退款已通过，订单已变为已退款");
      await refresh();
    } catch (e) {
      adminMsg.error(errorText(e, "操作失败，请稍后重试"));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  // ------------------------------ 派生数据 ------------------------------
  const itemCount = useMemo(
    () => (order ? order.items.reduce((s, it) => s + it.quantity, 0) : 0),
    [order],
  );

  const events = useMemo(() => {
    if (!order) return [] as { time: string; title: string; desc?: string }[];
    const list: { time: string; title: string; desc?: string }[] = [];
    const refund = order.refund;
    list.push({
      time: order.created_at,
      title: "买家提交订单",
      desc: `订单号 ${order.order_no}`,
    });
    if (order.paid_at) {
      list.push({
        time: order.paid_at,
        title: "买家支付成功",
        desc: `支付方式：${payMethodLabel(order.payment_method)} · 实付 ${formatYuan(order.paid_amount)}`,
      });
    }
    if (refund?.requested_at) {
      list.push({
        time: refund.requested_at,
        title: "买家申请退款",
        desc: refund.reason ? `退款原因：${refund.reason}` : undefined,
      });
    }
    if (refund?.reviewed_at) {
      if (refund.status === "rejected") {
        list.push({
          time: refund.reviewed_at,
          title: "退款申请被拒绝",
          desc: `拒绝原因：${refund.reject_reason ?? "—"}`,
        });
      } else {
        list.push({
          time: refund.reviewed_at,
          title: "退款申请已通过",
          desc: `退款金额 ${formatYuan(refund.amount)}`,
        });
      }
    }
    if (refund?.refunded_at) {
      list.push({
        time: refund.refunded_at,
        title: "退款已完成",
        desc: `退款金额 ${formatYuan(refund.amount)}`,
      });
    }
    if (order.shipped_at) {
      list.push({
        time: order.shipped_at,
        title: "商家已发货",
        desc: order.tracking
          ? `${order.tracking.company ?? "快递"} · ${order.tracking.tracking_no ?? "—"}`
          : undefined,
      });
    }
    if (order.completed_at) {
      list.push({
        time: order.completed_at,
        title: "订单已完成",
        desc: "订单交易完成",
      });
    }
    if (order.cancelled_at) {
      list.push({
        time: order.cancelled_at,
        title: "订单已取消",
        desc: `${cancelByLabel(order.cancelled_by)}${order.cancel_reason ? `：${order.cancel_reason}` : ""}`,
      });
    }
    return list.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }, [order]);

  // ------------------------------ 渲染 ------------------------------
  const backNode = (
    <span className="adm-back" onClick={() => navigate("/admin/orders")}>
      <ArrowLeftOutlined /> 返回订单列表
    </span>
  );

  if (!orderNo || (detailQuery.isError && detailQuery.error instanceof ApiError && detailQuery.error.status === 404)) {
    return (
      <div>
        <AdminPageHead back={backNode} title="订单详情" />
        <Card className="adm-card">
          <div className="adm-empty-box">
            <InboxOutlined style={{ fontSize: 42, color: "rgba(0,0,0,.25)" }} />
            <div style={{ marginTop: 10, fontSize: 15, fontWeight: 600 }}>订单不存在</div>
            <div style={{ marginTop: 4, fontSize: 13, color: "rgba(0,0,0,.45)" }}>
              请返回订单列表查看
            </div>
            <Button
              type="primary"
              style={{ marginTop: 16 }}
              onClick={() => navigate("/admin/orders")}
            >
              返回订单列表
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (detailQuery.isLoading || !order) {
    if (detailQuery.isError) {
      return (
        <div>
          <AdminPageHead back={backNode} title="订单详情" />
          <Alert
            type="error"
            showIcon
            message="订单加载失败"
            description={errorText(detailQuery.error, "请稍后重试")}
            action={
              <Button size="small" onClick={() => void detailQuery.refetch()}>
                重试
              </Button>
            }
          />
        </div>
      );
    }
    return (
      <div>
        <AdminPageHead
          back={backNode}
          title="订单详情"
          sub="查看订单明细、收货信息、支付与退款记录，并处理发货 / 退款审核 / 关闭 / 完成"
        />
        <Card className="adm-card">
          <Skeleton active paragraph={{ rows: 8 }} />
        </Card>
      </div>
    );
  }

  const refund = order.refund;
  const hasRefund = !!refund && refund.status !== "none";
  const actions = order.allowed_actions ?? [];
  const headPaid =
    order.status === "pending_payment"
      ? order.payable_amount
      : order.status === "refunded"
        ? (refund?.amount ?? order.paid_amount)
        : order.paid_amount;

  const totalLabel =
    order.status === "refunded"
      ? "已退款金额"
      : order.status === "pending_payment"
        ? "应付金额"
        : "实付金额";
  const totalValue =
    order.status === "refunded"
      ? (refund?.amount ?? order.paid_amount)
      : order.status === "pending_payment"
        ? order.payable_amount
        : order.paid_amount;

  const shippingNote =
    order.shipping_fee === 0
      ? freeThreshold > 0
        ? `（满 ${formatYuanShort(freeThreshold)} 已免）`
        : "（包邮）"
      : "";

  const stepCurrent =
    order.status === "pending_payment"
      ? 1
      : order.status === "paid"
        ? 2
        : order.status === "shipped"
          ? 3
          : order.status === "completed"
            ? 4
            : 1;
  const stepStatus =
    order.status === "cancelled" || order.status === "refunded" ? "error" : undefined;

  const stepItems = [
    { title: "提交订单", description: formatDateTime(order.created_at) },
    {
      title: "买家支付",
      description: order.paid_at
        ? formatDateTime(order.paid_at)
        : order.status === "cancelled"
          ? "订单已取消"
          : "等待买家付款",
    },
    {
      title: "商家发货",
      description: order.shipped_at
        ? formatDateTime(order.shipped_at)
        : order.status === "refunded"
          ? "退款完成，未发货"
          : "待发货",
    },
    {
      title: "订单完成",
      description: order.completed_at ? formatDateTime(order.completed_at) : "—",
    },
  ];

  const itemColumns: TableProps<OrderItem>["columns"] = [
    {
      title: "商品",
      key: "goods",
      render: (_: unknown, item) => (
        <div className="adm-order-item-main">
          <AdminThumb src={item.image_url} alt={item.title} size={44} />
          <div className="info">
            <div className="adm-cell-title" style={{ fontSize: 13 }}>
              {item.title}
            </div>
            <div className="adm-cell-sub">
              {item.specs_text || "默认规格"} · {PRODUCT_TYPE_LABEL[item.product_type]}
            </div>
            {item.sale_mode === "presale" && item.estimated_ship_at ? (
              <div className="adm-cell-sub">
                预售 · 预计 {formatDate(item.estimated_ship_at)} 发货
              </div>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      title: "单价",
      dataIndex: "unit_price",
      width: 100,
      render: (v: number) => <span className="adm-mono">{formatYuan(v)}</span>,
    },
    {
      title: "数量",
      dataIndex: "quantity",
      width: 70,
      render: (v: number) => <span className="adm-mono">× {v}</span>,
    },
    {
      title: "小计",
      dataIndex: "subtotal",
      width: 104,
      render: (v: number) => (
        <span className="adm-mono" style={{ fontWeight: 500 }}>
          {formatYuan(v)}
        </span>
      ),
    },
  ];

  const restockText =
    refund?.status === "completed"
      ? restockQuery.isLoading
        ? "查询中…"
        : restockQuery.data
          ? restockQuery.data.total > 0
            ? "已回补库存"
            : "不回补库存"
          : "—"
      : "";

  return (
    <div>
      <AdminPageHead
        back={backNode}
        title="订单详情"
        sub="查看订单明细、收货信息、支付与退款记录，并处理发货 / 退款审核 / 关闭 / 完成"
      />

      {/* 详情头 */}
      <div className="adm-detail-head">
        <div style={{ minWidth: 0 }}>
          <h2>
            <span className="adm-mono">订单 {order.order_no}</span>
            <OrderStatusTag status={order.status} refundStatus={order.refund_status} />
            {order.refund_status === "rejected" ? <Tag>退款被拒</Tag> : null}
          </h2>
          <p>
            买家 {order.user.nickname || "未设置昵称"}（{order.user.email || "—"}） · 下单时间{" "}
            {formatDateTimeSec(order.created_at)} · 实付 {formatYuan(headPaid)}
          </p>
        </div>
        <div className="adm-detail-head-actions">
          {actions.includes("ship") ? (
            <Button type="primary" icon={<SendOutlined />} onClick={openShip}>
              发货
            </Button>
          ) : null}
          {actions.includes("approve_refund") || actions.includes("reject_refund") ? (
            <Button
              style={{ background: "#faad14", borderColor: "#faad14", color: "#fff" }}
              icon={<AuditOutlined />}
              onClick={openRefundReview}
            >
              审核退款
            </Button>
          ) : null}
          {actions.includes("complete") ? (
            <Button
              style={{ background: "#52c41a", borderColor: "#52c41a", color: "#fff" }}
              icon={<CheckCircleOutlined />}
              onClick={confirmComplete}
            >
              完成订单
            </Button>
          ) : null}
          {actions.includes("close") ? (
            <Button danger icon={<StopOutlined />} onClick={openClose}>
              关闭订单
            </Button>
          ) : null}
        </div>
      </div>

      {/* 步骤条 */}
      <Card className="adm-card adm-steps-card" styles={{ body: { padding: "18px 20px 12px" } }}>
        <Steps size="small" current={stepCurrent} status={stepStatus} items={stepItems} />
      </Card>

      <div className="adm-order-cols">
        {/* 左列 */}
        <div style={{ minWidth: 0 }}>
          <Card
            className="adm-card"
            title="商品明细"
            extra={<span className="adm-card-extra-muted">共 {itemCount} 件</span>}
          >
            <Table<OrderItem>
              className="adm-order-items-table"
              rowKey={(item) => `${item.sku_id}-${item.title}-${item.specs_text}`}
              size="small"
              pagination={false}
              columns={itemColumns}
              dataSource={order.items}
              scroll={{ x: 560 }}
            />
            <div className="adm-amount-box">
              <div className="row">
                <span>商品小计</span>
                <b>{formatYuan(order.goods_amount)}</b>
              </div>
              <div className="row">
                <span>运费</span>
                <b>
                  {formatYuan(order.shipping_fee)}
                  {shippingNote ? (
                    <span style={{ marginLeft: 4, fontWeight: 400, fontSize: 12, color: "rgba(0,0,0,.45)" }}>
                      {shippingNote}
                    </span>
                  ) : null}
                </b>
              </div>
              <div className="row total">
                <span>{totalLabel}</span>
                <b>{formatYuan(totalValue)}</b>
              </div>
            </div>
          </Card>

          <Card className="adm-card" title="订单与收货信息">
            <div className="adm-kv">
              <span>订单号</span>
              <b className="adm-mono">{order.order_no}</b>
            </div>
            <div className="adm-kv">
              <span>下单时间</span>
              <b>{formatDateTimeSec(order.created_at)}</b>
            </div>
            <div className="adm-kv">
              <span>买家</span>
              <b>
                {order.user.nickname || "未设置昵称"}
                {order.user.email ? `（${order.user.email}）` : ""}
              </b>
            </div>
            <div className="adm-kv">
              <span>支付时间</span>
              <b>{order.paid_at ? formatDateTimeSec(order.paid_at) : "—"}</b>
            </div>
            <div className="adm-kv">
              <span>支付方式</span>
              <b>
                {order.paid_at || order.payment
                  ? payMethodLabel(order.payment?.method ?? order.payment_method)
                  : "—"}
              </b>
            </div>
            <div className="adm-kv">
              <span>收货人</span>
              <b>
                {order.receiver.name} {order.receiver.phone}
              </b>
            </div>
            <div className="adm-kv">
              <span>收货地址</span>
              <b>
                {order.receiver.province}
                {order.receiver.city}
                {order.receiver.district}
                {order.receiver.detail}
              </b>
            </div>
            <div className="adm-kv">
              <span>买家备注</span>
              <b>{order.buyer_note || "无"}</b>
            </div>
            <div className="adm-kv">
              <span>物流信息</span>
              <b>
                {order.tracking && order.tracking.tracking_no ? (
                  <>
                    {order.tracking.company || "快递"} ·{" "}
                    <span className="adm-mono">{order.tracking.tracking_no}</span>
                    {order.shipped_at ? `（${formatDateTime(order.shipped_at)}）` : ""}
                  </>
                ) : (
                  "—"
                )}
              </b>
            </div>
            {order.status === "cancelled" || order.cancelled_at ? (
              <>
                <div className="adm-kv">
                  <span>取消方式</span>
                  <b>{cancelByLabel(order.cancelled_by)}</b>
                </div>
                <div className="adm-kv">
                  <span>取消原因</span>
                  <b>{order.cancel_reason || "—"}</b>
                </div>
                <div className="adm-kv">
                  <span>取消时间</span>
                  <b>{order.cancelled_at ? formatDateTimeSec(order.cancelled_at) : "—"}</b>
                </div>
              </>
            ) : null}
          </Card>
        </div>

        {/* 右列 */}
        <div style={{ minWidth: 0 }}>
          <Card
            className="adm-card"
            title="管理员备注"
            extra={<span className="adm-card-extra-muted">仅后台可见</span>}
          >
            <Input.TextArea
              rows={4}
              maxLength={500}
              showCount
              placeholder="最多 500 字，可反复修改或清空"
              value={noteDraft}
              status={noteError ? "error" : undefined}
              onChange={(e) => {
                setNoteDraft(e.target.value);
                setNoteTouched(true);
                setNoteError(null);
              }}
            />
            {noteError ? <div className="err-msg">{noteError}</div> : null}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 10 }}>
              <span style={{ fontSize: 12, color: "rgba(0,0,0,.45)", lineHeight: 1.6 }}>
                保存后仅后台可见，前台订单详情不展示该备注。
              </span>
              <Button
                type="primary"
                size="small"
                loading={savingNote}
                disabled={!noteDirty}
                onClick={() => void saveNote()}
              >
                保存备注
              </Button>
            </div>
          </Card>

          <Card
            className="adm-card"
            title="退款记录"
            extra={hasRefund ? <RefundTag status={refund.status} /> : undefined}
          >
            {!hasRefund ? (
              <div style={{ fontSize: 13, color: "rgba(0,0,0,.45)", padding: "6px 0" }}>
                暂无退款记录
              </div>
            ) : (
              <>
                <div className="adm-kv">
                  <span>退款金额</span>
                  <b className="adm-mono">{formatYuan(refund.amount)}</b>
                </div>
                <div className="adm-kv">
                  <span>申请时间</span>
                  <b>{refund.requested_at ? formatDateTime(refund.requested_at) : "—"}</b>
                </div>
                <div className="adm-kv">
                  <span>退款原因</span>
                  <b>{refund.reason || "—"}</b>
                </div>
                <div className="adm-kv">
                  <span>审核时间</span>
                  <b>{refund.reviewed_at ? formatDateTime(refund.reviewed_at) : "—"}</b>
                </div>
                {refund.reject_reason ? (
                  <div className="adm-kv">
                    <span>拒绝原因</span>
                    <b style={{ color: "#cf1322" }}>{refund.reject_reason}</b>
                  </div>
                ) : null}
                {refund.refunded_at ? (
                  <div className="adm-kv">
                    <span>退款完成</span>
                    <b>{formatDateTime(refund.refunded_at)}</b>
                  </div>
                ) : null}
                {refund.status === "completed" ? (
                  <div className="adm-kv">
                    <span>库存处理</span>
                    <b>{restockText}</b>
                  </div>
                ) : null}
                {refund.status === "requested" ? (
                  <Button
                    type="primary"
                    block
                    style={{ marginTop: 10 }}
                    icon={<AuditOutlined />}
                    onClick={openRefundReview}
                  >
                    去审核
                  </Button>
                ) : null}
              </>
            )}
          </Card>

          <Card className="adm-card" title="支付记录">
            {order.payments.length === 0 ? (
              <div style={{ fontSize: 13, color: "rgba(0,0,0,.45)", padding: "6px 0" }}>
                订单尚未支付，暂无支付记录
              </div>
            ) : (
              order.payments.map((p) => (
                <div className="adm-pay-card" key={p.payment_no}>
                  <div className="adm-kv">
                    <span>支付单号</span>
                    <b className="adm-mono">{p.payment_no}</b>
                  </div>
                  <div className="adm-kv">
                    <span>支付方式</span>
                    <b>{payMethodLabel(p.method)}</b>
                  </div>
                  <div className="adm-kv">
                    <span>模拟交易号</span>
                    <b className="adm-mono">{p.transaction_id || "—"}</b>
                  </div>
                  <div className="adm-kv">
                    <span>支付金额</span>
                    <b className="adm-mono">{formatYuan(p.amount)}</b>
                  </div>
                  <div className="adm-kv">
                    <span>支付状态</span>
                    <b>{payStatusTag(p.status)}</b>
                  </div>
                  {p.paid_at ? (
                    <div className="adm-kv">
                      <span>支付时间</span>
                      <b>{formatDateTime(p.paid_at)}</b>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </Card>

          <Card className="adm-card" title="操作记录">
            <div className="adm-timeline-list">
              {events.map((ev, i) => (
                <div className="adm-timeline-item" key={`${ev.time}-${i}`}>
                  <i className="adm-timeline-dot" />
                  <div>
                    <b>{ev.title}</b>
                    {ev.desc ? (
                      <span style={{ color: "rgba(0,0,0,.65)" }}>{ev.desc}</span>
                    ) : null}
                    <span>{formatDateTimeSec(ev.time)}</span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* 发货弹窗 */}
      <Modal
        open={shipOpen}
        title="订单发货"
        onCancel={() => {
          if (!busy) setShipOpen(false);
        }}
        maskClosable={!busy}
        footer={[
          <Button key="cancel" onClick={() => setShipOpen(false)} disabled={busy}>
            取消
          </Button>,
          <Button key="ok" type="primary" loading={busy} onClick={() => void submitShip()}>
            确认发货
          </Button>,
        ]}
      >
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
              {order.order_no}
            </span>
          </div>
          <div>
            收货人：{order.receiver.name} {order.receiver.phone} · 共 {itemCount} 件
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
      </Modal>

      {/* 关闭订单弹窗 */}
      <Modal
        open={closeOpen}
        title="关闭订单"
        onCancel={() => {
          if (!busy) setCloseOpen(false);
        }}
        maskClosable={!busy}
        footer={[
          <Button key="cancel" onClick={() => setCloseOpen(false)} disabled={busy}>
            取消
          </Button>,
          <Button key="ok" danger type="primary" loading={busy} onClick={() => void submitClose()}>
            确认关闭
          </Button>,
        ]}
      >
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
              {order.order_no}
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
            placeholder="请填写关闭原因（用户可见的取消说明），最多 200 字"
            value={closeReason}
            status={closeError ? "error" : undefined}
            onChange={(e) => {
              setCloseReason(e.target.value);
              setCloseError(null);
            }}
          />
          {closeError ? <div className="err-msg">{closeError}</div> : null}
        </div>
      </Modal>

      {/* 退款审核弹窗 */}
      <Modal
        open={refundOpen}
        title="退款审核"
        width={520}
        onCancel={() => {
          if (!busy) setRefundOpen(false);
        }}
        maskClosable={!busy}
        footer={[
          <Button key="cancel" onClick={() => setRefundOpen(false)} disabled={busy}>
            取消
          </Button>,
          <Button
            key="ok"
            type="primary"
            danger={refundMode === "reject"}
            loading={busy}
            onClick={() => void submitRefund()}
          >
            {refundMode === "reject" ? "拒绝退款" : "通过退款"}
          </Button>,
        ]}
      >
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
              {order.order_no}
            </span>
          </div>
          <div>
            买家：{order.user.nickname || "未设置昵称"}
            {order.user.email ? `（${order.user.email}）` : ""} · 实付：
            <span className="adm-mono">{formatYuan(order.paid_amount)}</span>
          </div>
          <div>申请时间：{formatDateTime(refund?.requested_at)}</div>
          <div>
            退款原因：
            <span style={{ color: "rgba(0,0,0,.88)" }}>{refund?.reason || "—"}</span>
          </div>
        </div>

        <div className="adm-form-item" style={{ marginBottom: 12 }}>
          <label>
            <span className="req">*</span>审核结果
          </label>
          <Radio.Group
            value={refundMode}
            onChange={(e) => {
              setRefundMode(e.target.value as "approve" | "reject");
              setRejectError(null);
            }}
          >
            <Radio value="approve">通过退款</Radio>
            <Radio value="reject">拒绝退款</Radio>
          </Radio.Group>
        </div>

        {refundMode === "approve" ? (
          <div
            style={{
              padding: "12px 14px",
              border: "1px solid #91caff",
              borderRadius: 8,
              background: "#f0f8ff",
            }}
          >
            <Checkbox
              checked={restock}
              onChange={(e) => setRestock(e.target.checked)}
              style={{ fontWeight: 500 }}
            >
              退款通过后回补库存（默认勾选）
            </Checkbox>
            <div style={{ marginTop: 6, fontSize: 12, lineHeight: 1.8, color: "rgba(0,0,0,.45)" }}>
              通过后：订单变为「已退款」，支付单状态变为已退款，前台归入「已取消」并展示已退款标签；退款金额为实付金额{" "}
              {formatYuan(order.paid_amount)}。
            </div>
          </div>
        ) : (
          <div className="adm-form-item">
            <label>
              <span className="req">*</span>拒绝原因
            </label>
            <Input.TextArea
              rows={3}
              maxLength={200}
              showCount
              placeholder="请填写拒绝原因（买家可见），最多 200 字"
              value={rejectReason}
              status={rejectError ? "error" : undefined}
              onChange={(e) => {
                setRejectReason(e.target.value);
                setRejectError(null);
              }}
            />
            {rejectError ? <div className="err-msg">{rejectError}</div> : null}
            <div className="hint" style={{ marginTop: 4, fontSize: 12, color: "rgba(0,0,0,.45)" }}>
              拒绝后订单保持「待发货」，买家可继续等待发货或再次申请售后。
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
