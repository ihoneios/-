import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pin, Plus, Search } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminOpsApi } from "@/api/adminOps";
import { ConfirmDialog, ErrorBlock, Field, Modal, Pagination, Skeleton, Spinner, Switch } from "@/components/ui";
import { MarkdownEditor, PageHeader, TableEmpty, TableWrap, Td, Th } from "@/components/admin/AdminUI";
import { ADMIN_PAGE_SIZE } from "@/lib/constants";
import { formatDateTime, isoToLocalInput, localInputToIso } from "@/lib/time";
import { toast } from "@/stores/toast";
import type { AnnouncementAdmin } from "@/types/admin";

export function AdminAnnouncementsPage() {
  const queryClient = useQueryClient();
  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "true" | "false">("");
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-announcements", keyword, statusFilter, page],
    queryFn: () =>
      adminOpsApi.announcements({
        keyword: keyword || undefined,
        is_active: statusFilter === "" ? undefined : statusFilter === "true",
        page,
        page_size: ADMIN_PAGE_SIZE,
      }),
  });

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AnnouncementAdmin | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [publishedAt, setPublishedAt] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<AnnouncementAdmin | null>(null);

  useEffect(() => {
    if (open) setErrors({});
  }, [open]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
    void queryClient.invalidateQueries({ queryKey: ["announcements"] });
    void queryClient.invalidateQueries({ queryKey: ["home"] });
  };

  const openCreate = () => {
    setEditing(null);
    setTitle("");
    setContent("");
    setIsPinned(false);
    setIsActive(true);
    setPublishedAt("");
    setOpen(true);
  };
  const openEdit = (a: AnnouncementAdmin) => {
    setEditing(a);
    setTitle(a.title);
    setContent(a.content);
    setIsPinned(a.is_pinned);
    setIsActive(a.is_active);
    setPublishedAt(isoToLocalInput(a.published_at));
    setOpen(true);
  };

  const submit = async () => {
    const fe: Record<string, string> = {};
    const t = title.trim();
    if (!t) fe.title = "请填写公告标题";
    else if (t.length > 60) fe.title = "标题最多 60 个字";
    if (!content.trim()) fe.content = "请填写公告正文";
    const iso = localInputToIso(publishedAt);
    if (editing) {
      if (!publishedAt) fe.published_at = "请选择发布时间";
      else if (!iso) fe.published_at = "发布时间格式不正确";
    }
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
        toast.success("公告已更新");
      } else {
        await adminOpsApi.createAnnouncement({
          title: t,
          content,
          is_pinned: isPinned,
          is_active: isActive,
          ...(iso ? { published_at: iso } : {}),
        });
        toast.success("公告已发布");
        setPage(1);
      }
      setOpen(false);
      refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details)) {
          const map: Record<string, string> = {};
          for (const d of e.details as { field?: string; msg?: string }[]) {
            if (d.field && d.msg) map[d.field] = d.msg;
          }
          if (Object.keys(map).length > 0) setErrors(map);
          else toast.error(e.message);
        } else toast.error(e.message);
      } else {
        toast.error("保存失败，请稍后重试");
      }
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await adminOpsApi.deleteAnnouncement(deleting.id);
      setDeleting(null);
      refresh();
      toast.success("公告已删除");
    } catch (e) {
      setDeleting(null);
      toast.error(e instanceof ApiError ? e.message : "删除失败");
    } finally {
      setSaving(false);
    }
  };

  const now = Date.now();

  return (
    <div>
      <PageHeader
        title="公告管理"
        subtitle="启用且已到发布时间的公告会在前台展示；可设置未来时间排期发布"
        actions={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            新建公告
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-card bg-white p-4 shadow-soft">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setKeyword(keywordInput.trim());
            setPage(1);
          }}
        >
          <div>
            <label className="label mb-1 text-xs">关键词</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                className="input h-10 w-56 pl-8"
                placeholder="搜索公告标题"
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
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "" | "true" | "false");
              setPage(1);
            }}
          >
            <option value="">全部</option>
            <option value="true">启用</option>
            <option value="false">停用</option>
          </select>
        </div>
        {(keyword || keywordInput || statusFilter) && (
          <button
            type="button"
            className="btn-ghost min-h-[40px] px-3 text-xs text-ink-muted"
            onClick={() => {
              setKeywordInput("");
              setKeyword("");
              setStatusFilter("");
              setPage(1);
            }}
          >
            重置筛选
          </button>
        )}
      </div>

      {isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : isError ? (
        <ErrorBlock message="公告加载失败" onRetry={() => void refetch()} />
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>标题</Th>
                <Th className="w-24">状态</Th>
                <Th className="w-44">发布时间</Th>
                <Th className="w-44">更新时间</Th>
                <Th className="w-36">操作</Th>
              </tr>
            </thead>
            <tbody>
              {!data || data.items.length === 0 ? (
                <TableEmpty colSpan={5}>还没有公告</TableEmpty>
              ) : (
                data.items.map((a) => {
                  const scheduled = new Date(a.published_at).getTime() > now;
                  return (
                    <tr key={a.id} className="hover:bg-page/60">
                      <Td>
                        <div className="flex items-center gap-2">
                          {a.is_pinned && (
                            <span className="chip shrink-0 bg-brand-soft px-2 py-0.5 text-[11px] text-brand">
                              <Pin className="h-3 w-3" />
                              置顶
                            </span>
                          )}
                          <span className="max-w-[320px] truncate font-medium">{a.title}</span>
                        </div>
                      </Td>
                      <Td>
                        <div className="flex flex-wrap gap-1">
                          {a.is_active ? (
                            <span className="chip bg-green-50 text-green-700">启用</span>
                          ) : (
                            <span className="chip bg-gray-100 text-gray-500">停用</span>
                          )}
                          {scheduled && <span className="chip bg-accent/10 text-accent">定时</span>}
                        </div>
                      </Td>
                      <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(a.published_at)}</Td>
                      <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(a.updated_at)}</Td>
                      <Td>
                        <div className="flex items-center gap-1 text-xs">
                          <button type="button" className="rounded-full px-2.5 py-1.5 text-accent hover:bg-accent/10" onClick={() => openEdit(a)}>
                            编辑
                          </button>
                          <button type="button" className="rounded-full px-2.5 py-1.5 text-danger hover:bg-red-50" onClick={() => setDeleting(a)}>
                            删除
                          </button>
                        </div>
                      </Td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </TableWrap>
          {data && (
            <Pagination page={page} pageSize={ADMIN_PAGE_SIZE} total={data.total} onChange={setPage} />
          )}
        </>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "编辑公告" : "新建公告"}
        size="xl"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setOpen(false)} disabled={saving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void submit()} disabled={saving}>
              {saving && <Spinner className="h-4 w-4" />}
              {editing ? "保存修改" : "发布公告"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="标题" required error={errors.title}>
            <input
              className="input"
              maxLength={60}
              placeholder="公告标题（最多 60 字）"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field label="正文（Markdown）" required error={errors.content}>
            <MarkdownEditor value={content} onChange={setContent} maxLength={20000} placeholder="支持 Markdown 语法，可先切换到「预览」查看效果" />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="发布时间" error={errors.published_at} hint="留空表示立即发布，可选未来时间排期">
              <input
                className="input"
                type="datetime-local"
                value={publishedAt}
                onChange={(e) => setPublishedAt(e.target.value)}
              />
            </Field>
            <div className="flex items-center justify-between self-end rounded-xl bg-page px-3.5 py-2.5">
              <span className="text-sm">置顶公告</span>
              <Switch checked={isPinned} onChange={setIsPinned} />
            </div>
            <div className="flex items-center justify-between self-end rounded-xl bg-page px-3.5 py-2.5">
              <span className="text-sm">启用</span>
              <Switch checked={isActive} onChange={setIsActive} />
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="删除公告"
        description={deleting ? `确定删除公告「${deleting.title}」吗？删除后不可恢复。` : ""}
        confirmText="确认删除"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
