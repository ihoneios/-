import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Switch,
  Table,
  Tag,
  type TableProps,
} from "antd";
import { PlusOutlined, PushpinOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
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
import type { AnnouncementAdmin } from "@/types";

const PAGE_SIZE = 15;

const STATUS_OPTIONS = [
  { value: "", label: "全部状态" },
  { value: "true", label: "启用" },
  { value: "false", label: "停用" },
];

export function AdminAnnouncementsPage() {
  const queryClient = useQueryClient();
  const { modal } = AntdApp.useApp();

  const [keyword, setKeyword] = useState("");
  const [kwDraft, setKwDraft] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const listQuery = useQuery({
    queryKey: ["admin", "announcements", keyword, statusFilter, page],
    queryFn: () =>
      adminOpsApi.announcements({
        keyword: keyword || undefined,
        is_active: statusFilter === "" ? undefined : statusFilter === "true",
        page,
        page_size: PAGE_SIZE,
      }),
  });
  const data = listQuery.data;

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "announcements"] }),
      queryClient.invalidateQueries({ queryKey: ["announcements"] }),
      queryClient.invalidateQueries({ queryKey: ["home"] }),
    ]);
  };

  const submitSearch = () => {
    setKeyword(kwDraft.trim());
    setPage(1);
  };

  const resetFilters = () => {
    setKwDraft("");
    setKeyword("");
    setStatusFilter("");
    setPage(1);
  };

  const hasFilter = !!keyword || !!statusFilter;

  // ------------------------------ 新增 / 编辑 ------------------------------
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AnnouncementAdmin | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [publishedAt, setPublishedAt] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (formOpen) setErrors({});
  }, [formOpen]);

  const openCreate = () => {
    setEditing(null);
    setTitle("");
    setContent("");
    setIsPinned(false);
    setIsActive(true);
    setPublishedAt("");
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (a: AnnouncementAdmin) => {
    setEditing(a);
    setTitle(a.title);
    setContent(a.content);
    setIsPinned(a.is_pinned);
    setIsActive(a.is_active);
    setPublishedAt(isoToLocalInput(a.published_at));
    setErrors({});
    setFormOpen(true);
  };

  const submit = async () => {
    if (saving) return;
    const fe: Record<string, string> = {};
    const t = title.trim();
    if (!t) fe.title = "请填写公告标题";
    else if (t.length > 60) fe.title = "标题最多 60 个字";
    if (!content.trim()) fe.content = "请填写公告正文";
    else if (content.length > 5000) fe.content = "公告正文最多 5000 字";
    const iso = publishedAt ? localInputToIso(publishedAt) : null;
    if (publishedAt && !iso) fe.published_at = "发布时间格式不正确";
    if (editing && !publishedAt) fe.published_at = "请选择发布时间";
    setErrors(fe);
    if (Object.keys(fe).length > 0) return;

    setSaving(true);
    try {
      if (editing) {
        await adminOpsApi.updateAnnouncement(editing.id, {
          title: t,
          content,
          is_pinned: isPinned,
          is_active: isActive,
          published_at: iso as string,
        });
        adminMsg.success("公告已更新");
      } else {
        await adminOpsApi.createAnnouncement({
          title: t,
          content,
          is_pinned: isPinned,
          is_active: isActive,
          ...(iso ? { published_at: iso } : {}),
        });
        adminMsg.success("公告已发布");
        setPage(1);
      }
      setFormOpen(false);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "ANNOUNCEMENT_NOT_FOUND") {
          adminMsg.error("公告不存在或已被删除");
          setFormOpen(false);
        } else if (e.code === "VALIDATION_ERROR") {
          const map = validationErrors(e);
          if (Object.keys(map).length > 0) {
            setErrors(map);
          } else {
            adminMsg.error(errorText(e, "保存失败，请检查填写内容"));
          }
        } else {
          adminMsg.error(errorText(e, "保存失败，请稍后重试"));
        }
      } else {
        adminMsg.error("保存失败，请稍后重试");
      }
      await refresh();
    } finally {
      setSaving(false);
    }
  };

  // ------------------------------ 删除 ------------------------------
  const confirmDelete = (a: AnnouncementAdmin) => {
    modal.confirm({
      title: "删除公告",
      content: `确定删除公告「${a.title}」吗？删除后不可恢复。`,
      okText: "确认删除",
      okButtonProps: { danger: true },
      cancelText: "取消",
      onOk: async () => {
        try {
          await adminOpsApi.deleteAnnouncement(a.id);
          adminMsg.success("公告已删除");
          await refresh();
        } catch (e) {
          adminMsg.error(errorText(e, "删除失败，请稍后重试"));
          await refresh();
        }
      },
    });
  };

  const now = Date.now();

  const columns: TableProps<AnnouncementAdmin>["columns"] = [
    {
      title: "标题",
      dataIndex: "title",
      render: (_: unknown, a) => (
        <div style={{ minWidth: 180, maxWidth: 360 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {a.is_pinned ? (
              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                <PushpinOutlined /> 置顶
              </Tag>
            ) : null}
            <span className="adm-cell-title">{a.title}</span>
          </div>
          <div className="adm-cell-sub">
            {a.content.replace(/[#*`>\-\n]+/g, " ").trim().slice(0, 60) || "—"}
          </div>
        </div>
      ),
    },
    {
      title: "状态",
      dataIndex: "is_active",
      width: 130,
      render: (_: unknown, a) => {
        const scheduled = new Date(a.published_at).getTime() > now;
        return (
          <div className="adm-cell-tags">
            {a.is_active ? <Tag color="green">启用</Tag> : <Tag>停用</Tag>}
            {scheduled ? <Tag color="orange">定时</Tag> : null}
          </div>
        );
      },
    },
    {
      title: "发布时间",
      dataIndex: "published_at",
      width: 156,
      render: (v: string) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "更新时间",
      dataIndex: "updated_at",
      width: 156,
      render: (v: string) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 110,
      render: (_: unknown, a) => (
        <div className="adm-ops">
          <Button type="link" size="small" onClick={() => openEdit(a)}>
            编辑
          </Button>
          <Button type="link" size="small" danger onClick={() => confirmDelete(a)}>
            删除
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <AdminPageHead
        title="公告管理"
        sub="启用且已到发布时间的公告会在前台展示；可设置未来时间排期发布"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建公告
          </Button>
        }
      />

      <Card className="adm-card" styles={{ body: { padding: 16 } }}>
        <div className="adm-toolbar" style={{ marginBottom: 14 }}>
          <div className="adm-field" style={{ flex: "1 1 220px", maxWidth: 300 }}>
            <label>关键词</label>
            <Input
              allowClear
              maxLength={60}
              placeholder="搜索公告标题"
              prefix={<SearchOutlined style={{ color: "rgba(0,0,0,.25)" }} />}
              value={kwDraft}
              onChange={(e) => setKwDraft(e.target.value)}
              onPressEnter={submitSearch}
            />
          </div>
          <div className="adm-field" style={{ width: 140 }}>
            <label>状态</label>
            <Select
              style={{ width: "100%" }}
              value={statusFilter}
              options={STATUS_OPTIONS}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
            />
          </div>
          <Button type="primary" icon={<SearchOutlined />} onClick={submitSearch}>
            查询
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={resetFilters}
            disabled={!hasFilter && !kwDraft}
          >
            重置
          </Button>
        </div>

        {listQuery.isError ? (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            message="公告列表加载失败"
            description={errorText(listQuery.error, "请稍后重试")}
            action={
              <Button size="small" onClick={() => void listQuery.refetch()}>
                重试
              </Button>
            }
          />
        ) : null}

        <Table<AnnouncementAdmin>
          rowKey="id"
          size="middle"
          loading={listQuery.isLoading || listQuery.isFetching}
          columns={columns}
          dataSource={data?.items ?? []}
          scroll={{ x: 820 }}
          locale={{
            emptyText: emptyText(
              hasFilter ? "没有符合条件的公告" : "还没有公告",
              hasFilter ? "试试调整筛选条件" : "点击右上角「新建公告」发布第一条公告",
            ),
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: data?.total ?? 0,
            showSizeChanger: false,
            showTotal: (t) => `共 ${t} 条公告`,
            onChange: setPage,
          }}
        />
      </Card>

      <Modal
        open={formOpen}
        title={editing ? "编辑公告" : "新建公告"}
        width={640}
        onCancel={() => {
          if (!saving) setFormOpen(false);
        }}
        maskClosable={!saving}
        footer={[
          <Button key="cancel" onClick={() => setFormOpen(false)} disabled={saving}>
            取消
          </Button>,
          <Button key="ok" type="primary" loading={saving} onClick={() => void submit()}>
            {editing ? "保存修改" : "发布公告"}
          </Button>,
        ]}
      >
        <div className="adm-form-item" style={{ marginBottom: 14 }}>
          <label>
            <span className="req">*</span>标题
          </label>
          <Input
            maxLength={60}
            showCount
            placeholder="公告标题（最多 60 字）"
            value={title}
            status={errors.title ? "error" : undefined}
            onChange={(e) => {
              setTitle(e.target.value);
              setErrors((p) => ({ ...p, title: "" }));
            }}
          />
          {errors.title ? <div className="err-msg">{errors.title}</div> : null}
        </div>

        <div className="adm-form-item" style={{ marginBottom: 14 }}>
          <label>
            <span className="req">*</span>正文（Markdown）
          </label>
          <Input.TextArea
            rows={8}
            maxLength={5000}
            showCount
            placeholder={"支持 Markdown 语法，例如：\n## 发货说明\n- 现货订单 48 小时内发货\n- 预售订单以截单页说明为准"}
            value={content}
            status={errors.content ? "error" : undefined}
            onChange={(e) => {
              setContent(e.target.value);
              setErrors((p) => ({ ...p, content: "" }));
            }}
          />
          {errors.content ? <div className="err-msg">{errors.content}</div> : null}
        </div>

        <div className="adm-form-item" style={{ marginBottom: 14 }}>
          <label>发布时间</label>
          <Input
            type="datetime-local"
            value={publishedAt}
            status={errors.published_at ? "error" : undefined}
            onChange={(e) => {
              setPublishedAt(e.target.value);
              setErrors((p) => ({ ...p, published_at: "" }));
            }}
          />
          {errors.published_at ? (
            <div className="err-msg">{errors.published_at}</div>
          ) : (
            <div className="hint" style={{ marginTop: 4 }}>
              新建时留空表示立即发布，可选未来时间排期；编辑时须保留发布时间。
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          <label className="adm-field-inline">
            <Switch
              checked={isPinned}
              onChange={(v) => setIsPinned(v)}
              aria-label="置顶公告"
            />
            置顶公告
          </label>
          <label className="adm-field-inline">
            <Switch
              checked={isActive}
              onChange={(v) => setIsActive(v)}
              aria-label="启用公告"
            />
            启用（停用后前台不展示）
          </label>
        </div>
      </Modal>
    </div>
  );
}
