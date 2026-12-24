import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Checkbox,
  Input,
  InputNumber,
  Modal,
  Select,
  Skeleton,
  Switch,
  Table,
  type TableProps,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { ApiError } from "@/api/http";
import { adminOpsApi } from "@/api/adminOps";
import { adminMsg } from "@/app/admin";
import {
  AdminPageHead,
  emptyText,
  errorText,
  validationErrors,
} from "@/components/admin/AdminShared";
import { formatDateTime, isoToLocalInput, localInputToIso } from "@/lib/time";
import type { BannerAdmin, BannerInput, BannerLinkType, BannerTheme } from "@/types";

const MAX_ACTIVE = 5;
const MAX_TOTAL = 10;

const THEME_OPTIONS: { value: BannerTheme; label: string }[] = [
  { value: "A", label: "方案 A · 星紫夜空" },
  { value: "B", label: "方案 B · 暖粉蜜桃" },
  { value: "C", label: "方案 C · 蓝紫立牌" },
];

const LINK_TYPE_LABEL: Record<BannerLinkType, string> = {
  page: "页面",
  product: "商品详情",
  category: "分类",
  presale: "预售专区",
  external: "外链",
};

const LINK_TYPE_OPTIONS: { value: BannerLinkType; label: string }[] = (
  Object.keys(LINK_TYPE_LABEL) as BannerLinkType[]
).map((k) => ({ value: k, label: LINK_TYPE_LABEL[k] }));

const LINK_PLACEHOLDER: Record<BannerLinkType, string> = {
  page: "如 /products 或 /account",
  product: "如 /products/3",
  category: "如 /products?category_id=1",
  presale: "如 /presale",
  external: "https://example.com/activity",
};

interface BannerForm {
  title: string;
  eyebrow: string;
  sub_copy: string;
  theme: BannerTheme;
  sort_order: number;
  link_type: BannerLinkType;
  link_url: string;
  start_at: string;
  end_at: string;
  is_active: boolean;
}

const EMPTY_FORM: BannerForm = {
  title: "",
  eyebrow: "",
  sub_copy: "",
  theme: "A",
  sort_order: 0,
  link_type: "page",
  link_url: "",
  start_at: "",
  end_at: "",
  is_active: true,
};

export function BannersPage() {
  const queryClient = useQueryClient();
  const { modal } = AntdApp.useApp();

  const bannersQuery = useQuery({
    queryKey: ["admin", "banners"],
    queryFn: adminOpsApi.banners,
  });
  const banners = useMemo(() => bannersQuery.data ?? [], [bannersQuery.data]);

  const activeBanners = useMemo(
    () =>
      banners
        .filter((b) => b.is_active)
        .slice()
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id),
    [banners],
  );
  const activeCount = activeBanners.length;

  const [previewIdx, setPreviewIdx] = useState(0);
  useEffect(() => {
    setPreviewIdx((i) => (i < activeBanners.length ? i : 0));
  }, [activeBanners.length]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "banners"] }),
      queryClient.invalidateQueries({ queryKey: ["home"] }),
    ]);
  };

  // ------------------------------ 启停 ------------------------------
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const toggleActive = async (b: BannerAdmin) => {
    if (togglingId != null) return;
    const next = !b.is_active;
    if (next && activeCount >= MAX_ACTIVE) {
      modal.warning({
        title: "生效轮播已达上限",
        content: `同时生效的轮播最多 ${MAX_ACTIVE} 条，请先停用其他轮播后再启用。`,
        okText: "知道了",
      });
      return;
    }
    setTogglingId(b.id);
    try {
      await adminOpsApi.updateBanner(b.id, { is_active: next });
      adminMsg.success(next ? "轮播已启用，前台首页按排序值展示" : "轮播已停用，前台不再展示");
      await refresh();
    } catch (e) {
      if (e instanceof ApiError && e.code === "BANNER_LIMIT_EXCEEDED") {
        modal.warning({
          title: "生效轮播已达上限",
          content: e.message || `同时生效的轮播最多 ${MAX_ACTIVE} 条，请先停用其他轮播。`,
          okText: "知道了",
        });
      } else {
        adminMsg.error(errorText(e, "操作失败，请稍后重试"));
      }
      await refresh();
    } finally {
      setTogglingId(null);
    }
  };

  // ------------------------------ 新增 / 编辑 ------------------------------
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BannerAdmin | null>(null);
  const [form, setForm] = useState<BannerForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const patchForm = (patch: Partial<BannerForm>, clearKey?: string) => {
    setForm((f) => ({ ...f, ...patch }));
    if (clearKey) setErrors((p) => ({ ...p, [clearKey]: "" }));
  };

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setModalOpen(true);
  };

  const openEdit = (b: BannerAdmin) => {
    setEditing(b);
    setForm({
      title: b.title,
      eyebrow: b.eyebrow ?? "",
      sub_copy: b.sub_copy ?? "",
      theme: b.theme,
      sort_order: b.sort_order,
      link_type: b.link_type,
      link_url: b.link_url,
      start_at: isoToLocalInput(b.start_at),
      end_at: isoToLocalInput(b.end_at),
      is_active: b.is_active,
    });
    setErrors({});
    setModalOpen(true);
  };

  const submit = async () => {
    if (saving) return;
    const fe: Record<string, string> = {};
    const title = form.title.trim();
    if (!title) fe.title = "请填写轮播标题";
    else if (title.length > 60) fe.title = "轮播标题最多 60 个字";
    if (form.eyebrow.trim().length > 40) fe.eyebrow = "眉题最多 40 个字";
    if (form.sub_copy.trim().length > 80) fe.sub_copy = "副文案最多 80 个字";

    const sortOrder = Number(form.sort_order);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
      fe.sort_order = "排序值须为 0–9999 的整数";
    }

    const linkUrl = form.link_url.trim();
    if (!linkUrl) {
      fe.link_url = "请填写跳转目标";
    } else if (linkUrl.length > 200) {
      fe.link_url = "跳转目标最多 200 个字符";
    } else if (form.link_type === "external") {
      if (!linkUrl.startsWith("https://")) fe.link_url = "外链必须以 https:// 开头";
    } else if (!linkUrl.startsWith("/")) {
      fe.link_url = "站内跳转目标必须以 / 开头";
    }

    const startIso = form.start_at ? localInputToIso(form.start_at) : null;
    const endIso = form.end_at ? localInputToIso(form.end_at) : null;
    if (form.start_at && !startIso) fe.start_at = "生效开始时间格式不正确";
    if (form.end_at && !endIso) fe.end_at = "生效结束时间格式不正确";
    if (startIso && endIso && new Date(startIso).getTime() >= new Date(endIso).getTime()) {
      fe.end_at = "生效结束时间须晚于开始时间";
    }

    const activeAfter = banners.filter(
      (b) => b.is_active && b.id !== editing?.id,
    ).length;
    if (form.is_active && activeAfter >= MAX_ACTIVE) {
      fe.is_active = `同时生效的轮播最多 ${MAX_ACTIVE} 条，请先停用其他轮播`;
    }
    if (!editing && banners.length >= MAX_TOTAL) {
      fe.title = `轮播总数不能超过 ${MAX_TOTAL} 条，请先删除不再使用的轮播`;
    }

    setErrors(fe);
    if (Object.keys(fe).length > 0) {
      const msgs = Object.values(fe).filter(Boolean);
      if (msgs.length > 0) adminMsg.error(msgs[0]);
      return;
    }

    const payload: BannerInput = {
      title,
      eyebrow: form.eyebrow.trim() || null,
      sub_copy: form.sub_copy.trim() || null,
      theme: form.theme,
      link_type: form.link_type,
      link_url: linkUrl,
      sort_order: sortOrder,
      start_at: startIso,
      end_at: endIso,
      is_active: form.is_active,
    };

    setSaving(true);
    try {
      if (editing) {
        await adminOpsApi.updateBanner(editing.id, payload);
        adminMsg.success("轮播已更新");
      } else {
        await adminOpsApi.createBanner(payload);
        adminMsg.success("轮播已新增");
      }
      setModalOpen(false);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "BANNER_LIMIT_EXCEEDED") {
          modal.warning({
            title: "生效轮播已达上限",
            content: e.message || `同时生效的轮播最多 ${MAX_ACTIVE} 条，请先停用其他轮播。`,
            okText: "知道了",
          });
        } else if (e.code === "VALIDATION_ERROR") {
          const map = validationErrors(e);
          const msgs = Object.values(map).filter(Boolean);
          if (msgs.length > 0) {
            setErrors(map);
            adminMsg.error(msgs[0]);
          } else {
            adminMsg.error(errorText(e, "保存失败，请检查填写内容"));
          }
        } else {
          adminMsg.error(errorText(e, "保存失败，请稍后重试"));
        }
      } else {
        adminMsg.error("保存失败，请稍后重试");
      }
    } finally {
      setSaving(false);
    }
  };

  // ------------------------------ 删除 ------------------------------
  const confirmDelete = (b: BannerAdmin) => {
    modal.confirm({
      title: "删除轮播",
      content: `确定删除轮播「${b.title}」吗？删除后不可恢复，前台首页将不再展示该轮播。`,
      okText: "确认删除",
      okButtonProps: { danger: true },
      cancelText: "取消",
      onOk: async () => {
        try {
          await adminOpsApi.deleteBanner(b.id);
          adminMsg.success("轮播已删除");
          await refresh();
        } catch (e) {
          adminMsg.error(errorText(e, "删除失败，请稍后重试"));
          await refresh();
        }
      },
    });
  };

  const timeWindowText = (b: BannerAdmin): string => {
    if (!b.start_at && !b.end_at) return "不限";
    const start = b.start_at ? formatDateTime(b.start_at) : "不限";
    const end = b.end_at ? formatDateTime(b.end_at) : "不限";
    return `${start} 至 ${end}`;
  };

  const columns: TableProps<BannerAdmin>["columns"] = [
    {
      title: "预览图",
      dataIndex: "theme",
      width: 96,
      render: (theme: BannerTheme) => (
        <div className={`adm-banner-swatch adm-theme-${theme}`}>方案 {theme}</div>
      ),
    },
    {
      title: "标题 / 文案",
      dataIndex: "title",
      render: (_: unknown, b) => {
        const copyLine = [b.eyebrow, b.sub_copy].filter(Boolean).join(" · ");
        return (
          <div style={{ minWidth: 160, maxWidth: 280 }}>
            <div className="adm-cell-title">{b.title}</div>
            <div className="adm-cell-sub">{copyLine || "—"}</div>
          </div>
        );
      },
    },
    {
      title: "跳转目标",
      dataIndex: "link_url",
      render: (_: unknown, b) => (
        <div style={{ minWidth: 140, maxWidth: 240 }}>
          <div style={{ fontSize: 13 }}>{LINK_TYPE_LABEL[b.link_type] ?? b.link_type}</div>
          <div className="adm-cell-sub adm-mono">{b.link_url}</div>
        </div>
      ),
    },
    {
      title: "排序值",
      dataIndex: "sort_order",
      width: 76,
      render: (v: number) => <span className="adm-mono">{v}</span>,
    },
    {
      title: "状态",
      dataIndex: "is_active",
      width: 136,
      render: (_: unknown, b) => (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Switch
            size="small"
            checked={b.is_active}
            loading={togglingId === b.id}
            onChange={() => void toggleActive(b)}
            aria-label={`切换轮播「${b.title}」的启用状态`}
          />
          <span style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
            <i className={`adm-dot ${b.is_active ? "adm-dot-green" : "adm-dot-gray"}`} />
            {b.is_active ? "展示中" : "已停用"}
          </span>
        </div>
      ),
    },
    {
      title: "生效时间",
      key: "window",
      width: 190,
      render: (_: unknown, b) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)" }}>
          {timeWindowText(b)}
        </span>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 110,
      render: (_: unknown, b) => (
        <div className="adm-ops">
          <Button type="link" size="small" onClick={() => openEdit(b)}>
            编辑
          </Button>
          <Button type="link" size="small" danger onClick={() => confirmDelete(b)}>
            删除
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <AdminPageHead
        title="首页轮播管理"
        sub="配置首页轮播图与跳转目标，支持排序、启停与生效时间窗"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新增轮播
          </Button>
        }
      />

      {/* 首页效果预览 */}
      <Card
        className="adm-card adm-banner-preview-card"
        title="首页效果预览"
        extra={<span className="adm-card-extra-muted">模拟前台首页轮播区域</span>}
      >
        {bannersQuery.isLoading ? (
          <Skeleton active paragraph={{ rows: 3 }} />
        ) : activeBanners.length === 0 ? (
          <div className="adm-bp-empty">暂无启用的轮播图，启用或新增后将在此预览</div>
        ) : (
          <>
            <div className="adm-banner-preview">
              {activeBanners.map((b, i) => (
                <div
                  key={b.id}
                  className={`adm-bp-slide adm-theme-${b.theme}${i === previewIdx ? " active" : ""}`}
                >
                  <div className="adm-bp-copy">
                    <span>{b.eyebrow || "NEW RELEASE"}</span>
                    <h3>{b.title}</h3>
                    {b.sub_copy ? <p>{b.sub_copy}</p> : null}
                  </div>
                </div>
              ))}
              <div className="adm-bp-dots">
                {activeBanners.map((b, i) => (
                  <button
                    key={b.id}
                    type="button"
                    aria-label={`切换到第 ${i + 1} 张轮播`}
                    className={i === previewIdx ? "active" : ""}
                    onClick={() => setPreviewIdx(i)}
                  />
                ))}
              </div>
            </div>
            <div className="adm-bp-caption">
              实时预览：仅统计已启用轮播，按排序值升序展示；点击圆点切换。当前生效 {activeCount} /{" "}
              {MAX_ACTIVE} 张。
            </div>
          </>
        )}
      </Card>

      {/* 轮播列表 */}
      <Card
        className="adm-card"
        title="轮播列表"
        extra={
          <span className="adm-card-extra-muted">
            共 {banners.length} 条 · 同时生效最多 {MAX_ACTIVE} 条
          </span>
        }
      >
        {bannersQuery.isError ? (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            message="轮播列表加载失败"
            description={errorText(bannersQuery.error, "请稍后重试")}
            action={
              <Button size="small" onClick={() => void bannersQuery.refetch()}>
                重试
              </Button>
            }
          />
        ) : null}
        <Table<BannerAdmin>
          rowKey="id"
          size="middle"
          loading={bannersQuery.isLoading || bannersQuery.isFetching}
          columns={columns}
          dataSource={banners}
          pagination={false}
          scroll={{ x: 980 }}
          locale={{
            emptyText: emptyText(
              "暂无轮播",
              "点击右上角「新增轮播」创建第一张首页轮播图",
            ),
          }}
        />
      </Card>

      {/* 新增 / 编辑弹窗 */}
      <Modal
        open={modalOpen}
        title={editing ? "编辑轮播" : "新增轮播"}
        width={560}
        onCancel={() => {
          if (!saving) setModalOpen(false);
        }}
        maskClosable={!saving}
        footer={[
          <Button key="cancel" onClick={() => setModalOpen(false)} disabled={saving}>
            取消
          </Button>,
          <Button key="ok" type="primary" loading={saving} onClick={() => void submit()}>
            保存轮播
          </Button>,
        ]}
      >
        <div className="adm-form-item" style={{ marginBottom: 14 }}>
          <label>
            <span className="req">*</span>轮播标题
          </label>
          <Input
            maxLength={60}
            showCount
            placeholder="如：春季预售开启 · 星夜系列新刊"
            value={form.title}
            status={errors.title ? "error" : undefined}
            onChange={(e) => patchForm({ title: e.target.value }, "title")}
          />
          {errors.title ? <div className="err-msg">{errors.title}</div> : null}
        </div>

        <div className="adm-form-grid" style={{ marginBottom: 14 }}>
          <div className="adm-form-item">
            <label>眉题</label>
            <Input
              maxLength={40}
              placeholder="NEW RELEASE · 新刊预售"
              value={form.eyebrow}
              status={errors.eyebrow ? "error" : undefined}
              onChange={(e) => patchForm({ eyebrow: e.target.value }, "eyebrow")}
            />
            {errors.eyebrow ? <div className="err-msg">{errors.eyebrow}</div> : null}
          </div>
          <div className="adm-form-item">
            <label>副文案</label>
            <Input
              maxLength={80}
              placeholder="一句话补充说明（选填）"
              value={form.sub_copy}
              status={errors.sub_copy ? "error" : undefined}
              onChange={(e) => patchForm({ sub_copy: e.target.value }, "sub_copy")}
            />
            {errors.sub_copy ? <div className="err-msg">{errors.sub_copy}</div> : null}
          </div>
        </div>

        <div className="adm-form-grid" style={{ marginBottom: 12 }}>
          <div className="adm-form-item">
            <label>占位图方案</label>
            <Select
              style={{ width: "100%" }}
              value={form.theme}
              options={THEME_OPTIONS}
              onChange={(v) => patchForm({ theme: v as BannerTheme })}
            />
          </div>
          <div className="adm-form-item">
            <label>排序值</label>
            <InputNumber
              style={{ width: "100%" }}
              min={0}
              max={9999}
              precision={0}
              value={Number.isFinite(form.sort_order) ? form.sort_order : 0}
              status={errors.sort_order ? "error" : undefined}
              onChange={(v) => patchForm({ sort_order: typeof v === "number" ? v : 0 }, "sort_order")}
            />
            {errors.sort_order ? (
              <div className="err-msg">{errors.sort_order}</div>
            ) : (
              <div className="hint" style={{ marginTop: 4 }}>
                越小越靠前（0–9999 的整数）。
              </div>
            )}
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <div
            style={{
              marginBottom: 5,
              fontSize: 13,
              color: "rgba(0,0,0,.65)",
            }}
          >
            效果预览（{THEME_OPTIONS.find((t) => t.value === form.theme)?.label}）
          </div>
          <div className="adm-banner-preview" style={{ minHeight: 120 }}>
            <div className={`adm-bp-slide adm-theme-${form.theme} active`}>
              <div className="adm-bp-copy">
                <span>{form.eyebrow.trim() || "NEW RELEASE"}</span>
                <h3>{form.title.trim() || "轮播标题预览"}</h3>
                {form.sub_copy.trim() ? <p>{form.sub_copy.trim()}</p> : null}
              </div>
            </div>
          </div>
        </div>

        <div className="adm-form-grid" style={{ marginBottom: 14 }}>
          <div className="adm-form-item">
            <label>跳转类型</label>
            <Select
              style={{ width: "100%" }}
              value={form.link_type}
              options={LINK_TYPE_OPTIONS}
              onChange={(v) => {
                setForm((f) => ({ ...f, link_type: v as BannerLinkType, link_url: "" }));
                setErrors((p) => ({ ...p, link_url: "" }));
              }}
            />
          </div>
          <div className="adm-form-item">
            <label>
              <span className="req">*</span>跳转目标
            </label>
            <Input
              maxLength={200}
              placeholder={LINK_PLACEHOLDER[form.link_type]}
              value={form.link_url}
              status={errors.link_url ? "error" : undefined}
              onChange={(e) => patchForm({ link_url: e.target.value }, "link_url")}
            />
            {errors.link_url ? (
              <div className="err-msg">{errors.link_url}</div>
            ) : (
              <div className="hint" style={{ marginTop: 4 }}>
                {form.link_type === "external"
                  ? "外链需以 https:// 开头，前台将在新窗口打开。"
                  : "站内路径需以 / 开头，如 /products、/presale、/products/1。"}
              </div>
            )}
          </div>
        </div>

        <div className="adm-form-grid" style={{ marginBottom: 14 }}>
          <div className="adm-form-item">
            <label>生效开始时间</label>
            <Input
              type="datetime-local"
              value={form.start_at}
              status={errors.start_at ? "error" : undefined}
              onChange={(e) => patchForm({ start_at: e.target.value }, "start_at")}
            />
            {errors.start_at ? (
              <div className="err-msg">{errors.start_at}</div>
            ) : (
              <div className="hint" style={{ marginTop: 4 }}>
                选填；留空表示立即生效。
              </div>
            )}
          </div>
          <div className="adm-form-item">
            <label>生效结束时间</label>
            <Input
              type="datetime-local"
              value={form.end_at}
              status={errors.end_at ? "error" : undefined}
              onChange={(e) => patchForm({ end_at: e.target.value }, "end_at")}
            />
            {errors.end_at ? (
              <div className="err-msg">{errors.end_at}</div>
            ) : (
              <div className="hint" style={{ marginTop: 4 }}>
                选填；留空表示长期有效，须晚于开始时间。
              </div>
            )}
          </div>
        </div>

        <Checkbox
          checked={form.is_active}
          onChange={(e) => {
            setForm((f) => ({ ...f, is_active: e.target.checked }));
            setErrors((p) => ({ ...p, is_active: "" }));
          }}
        >
          启用轮播（停用、未到开始时间或已过结束时间的轮播不会在前台展示；同时生效最多{" "}
          {MAX_ACTIVE} 条）
        </Checkbox>
        {errors.is_active ? <div className="err-msg">{errors.is_active}</div> : null}
      </Modal>
    </div>
  );
}
