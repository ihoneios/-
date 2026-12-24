import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminOpsApi } from "@/api/adminOps";
import { ConfirmDialog, ErrorBlock, Field, ImageWithFallback, Modal, Skeleton, Spinner, Switch } from "@/components/ui";
import { PageHeader, SingleImageUploader, TableEmpty, TableWrap, Td, Th } from "@/components/admin/AdminUI";
import { formatDateTime, isoToLocalInput, localInputToIso } from "@/lib/time";
import { toast } from "@/stores/toast";
import type { BannerAdmin } from "@/types/admin";

interface BannerForm {
  title: string;
  image_url: string;
  link_url: string;
  sort_order: string;
  is_active: boolean;
  start_at: string;
  end_at: string;
}

const EMPTY: BannerForm = {
  title: "",
  image_url: "",
  link_url: "",
  sort_order: "0",
  is_active: true,
  start_at: "",
  end_at: "",
};

export function BannersPage() {
  const queryClient = useQueryClient();
  const { data: banners, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-banners"],
    queryFn: adminOpsApi.banners,
  });

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BannerAdmin | null>(null);
  const [form, setForm] = useState<BannerForm>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<BannerAdmin | null>(null);

  const activeCount = useMemo(() => (banners ?? []).filter((b) => b.is_active).length, [banners]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin-banners"] });

  useEffect(() => {
    if (open) setErrors({});
  }, [open]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY);
    setOpen(true);
  };
  const openEdit = (b: BannerAdmin) => {
    setEditing(b);
    setForm({
      title: b.title,
      image_url: b.image_url,
      link_url: b.link_url ?? "",
      sort_order: String(b.sort_order),
      is_active: b.is_active,
      start_at: isoToLocalInput(b.start_at),
      end_at: isoToLocalInput(b.end_at),
    });
    setOpen(true);
  };

  const submit = async () => {
    const fe: Record<string, string> = {};
    const title = form.title.trim();
    if (!title) fe.title = "请填写标题";
    else if (title.length > 40) fe.title = "标题最多 40 个字";
    if (!form.image_url) fe.image_url = "请上传轮播图片";
    const link = form.link_url.trim();
    if (link && !(link.startsWith("/") || /^https?:\/\//.test(link))) {
      fe.link_url = "跳转链接需以 / 开头或以 http(s):// 开头";
    }
    const sortOrder = Number(form.sort_order);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
      fe.sort_order = "排序值需为 0–9999 的整数";
    }
    if (form.start_at && form.end_at && new Date(form.start_at).getTime() >= new Date(form.end_at).getTime()) {
      fe.end_at = "结束时间必须晚于开始时间";
    }
    setErrors(fe);
    if (Object.keys(fe).length > 0) return;

    const payload = {
      title,
      image_url: form.image_url,
      link_url: link || null,
      sort_order: sortOrder,
      is_active: form.is_active,
      start_at: localInputToIso(form.start_at),
      end_at: localInputToIso(form.end_at),
    };
    setSaving(true);
    try {
      if (editing) {
        await adminOpsApi.updateBanner(editing.id, payload);
        toast.success("轮播图已更新");
      } else {
        await adminOpsApi.createBanner(payload);
        toast.success("轮播图已新增");
      }
      setOpen(false);
      await refresh();
      void queryClient.invalidateQueries({ queryKey: ["home"] });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "BANNER_LIMIT_EXCEEDED") toast.error("启用中的轮播图最多 10 个，请先停用其他轮播图");
        else if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details)) {
          const map: Record<string, string> = {};
          for (const d of e.details as { field?: string; msg?: string }[]) {
            if (d.field && d.msg) map[d.field] = d.msg;
          }
          if (Object.keys(map).length > 0) setErrors(map);
          else toast.error(e.message);
        } else toast.error(e.message);
      } else toast.error("保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await adminOpsApi.deleteBanner(deleting.id);
      setDeleting(null);
      await refresh();
      toast.success("轮播图已删除");
    } catch (e) {
      setDeleting(null);
      toast.error(e instanceof ApiError ? e.message : "删除失败");
    } finally {
      setSaving(false);
    }
  };

  const timeWindow = (b: BannerAdmin): string => {
    if (!b.start_at && !b.end_at) return "长期有效";
    const start = b.start_at ? formatDateTime(b.start_at) : "不限";
    const end = b.end_at ? formatDateTime(b.end_at) : "不限";
    return `${start} ~ ${end}`;
  };

  return (
    <div>
      <PageHeader
        title="轮播图管理"
        subtitle={`当前启用 ${activeCount} / 10；停用、未到开始时间或已过结束时间的轮播图不会在前台展示`}
        actions={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            新增轮播图
          </button>
        }
      />

      {isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : isError ? (
        <ErrorBlock message="轮播图加载失败" onRetry={() => void refetch()} />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <Th>预览图</Th>
              <Th>标题</Th>
              <Th>跳转链接</Th>
              <Th className="w-20">排序</Th>
              <Th className="w-24">启用</Th>
              <Th>生效时间</Th>
              <Th className="w-36">操作</Th>
            </tr>
          </thead>
          <tbody>
            {!banners || banners.length === 0 ? (
              <TableEmpty colSpan={7}>还没有轮播图，点击右上角新增</TableEmpty>
            ) : (
              banners.map((b) => (
                <tr key={b.id} className="hover:bg-page/60">
                  <Td>
                    <div className="h-14 w-28 overflow-hidden rounded-lg bg-brand-soft">
                      <ImageWithFallback src={b.image_url} alt={b.title} className="h-full w-full" />
                    </div>
                  </Td>
                  <Td className="font-medium">{b.title}</Td>
                  <Td className="max-w-[220px] truncate text-xs text-ink-muted">{b.link_url || "-"}</Td>
                  <Td className="text-ink-muted">{b.sort_order}</Td>
                  <Td>
                    {b.is_active ? (
                      <span className="chip bg-green-50 text-green-700">启用</span>
                    ) : (
                      <span className="chip bg-gray-100 text-gray-500">停用</span>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap text-xs text-ink-muted">{timeWindow(b)}</Td>
                  <Td>
                    <div className="flex items-center gap-1 text-xs">
                      <button type="button" className="rounded-full px-2.5 py-1.5 text-accent hover:bg-accent/10" onClick={() => openEdit(b)}>
                        编辑
                      </button>
                      <button type="button" className="rounded-full px-2.5 py-1.5 text-danger hover:bg-red-50" onClick={() => setDeleting(b)}>
                        删除
                      </button>
                    </div>
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </TableWrap>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "编辑轮播图" : "新增轮播图"}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setOpen(false)} disabled={saving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void submit()} disabled={saving}>
              {saving && <Spinner className="h-4 w-4" />}
              保存
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="标题" required error={errors.title}>
            <input
              className="input"
              maxLength={40}
              placeholder="如：春季预售开启"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
          </Field>
          <Field label="图片" required error={errors.image_url}>
            <SingleImageUploader
              value={form.image_url}
              onChange={(url) => setForm((f) => ({ ...f, image_url: url }))}
              hint="建议宽高比 3:1，≥1200×400，≤5 MB，支持 JPG / PNG / WEBP"
            />
          </Field>
          <Field label="跳转链接" error={errors.link_url} hint="选填：站内路径以 / 开头（如 /products/3），外链以 https:// 开头；留空则不可点击">
            <input
              className="input"
              maxLength={500}
              placeholder="/products 或 https://example.com"
              value={form.link_url}
              onChange={(e) => setForm((f) => ({ ...f, link_url: e.target.value }))}
            />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="排序值" error={errors.sort_order} hint="越小越靠前">
              <input
                className="input"
                type="number"
                min={0}
                max={9999}
                value={form.sort_order}
                onChange={(e) => setForm((f) => ({ ...f, sort_order: e.target.value }))}
              />
            </Field>
            <Field label="开始时间" hint="留空表示立即生效">
              <input
                className="input"
                type="datetime-local"
                value={form.start_at}
                onChange={(e) => setForm((f) => ({ ...f, start_at: e.target.value }))}
              />
            </Field>
            <Field label="结束时间" error={errors.end_at} hint="留空表示长期有效">
              <input
                className="input"
                type="datetime-local"
                value={form.end_at}
                onChange={(e) => setForm((f) => ({ ...f, end_at: e.target.value }))}
              />
            </Field>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-page px-3.5 py-3">
            <div>
              <div className="text-sm font-medium">启用轮播图</div>
              <div className="text-xs text-ink-muted">启用中的轮播图总数不能超过 10 个</div>
            </div>
            <Switch checked={form.is_active} onChange={(v) => setForm((f) => ({ ...f, is_active: v }))} />
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="删除轮播图"
        description={deleting ? `确定删除轮播图「${deleting.title}」吗？删除后前台不再展示。` : ""}
        confirmText="确认删除"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
