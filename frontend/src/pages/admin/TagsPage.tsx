import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminCatalogApi } from "@/api/adminCatalog";
import { ConfirmDialog, ErrorBlock, Field, Modal, Skeleton, Spinner } from "@/components/ui";
import { PageHeader, TableEmpty, TableWrap, Td, Th } from "@/components/admin/AdminUI";
import { toast } from "@/stores/toast";
import type { TagAdmin } from "@/types/admin";

export function TagsPage() {
  const queryClient = useQueryClient();
  const { data: tags, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-tags"],
    queryFn: adminCatalogApi.tags,
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TagAdmin | null>(null);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<TagAdmin | null>(null);

  useEffect(() => {
    if (formOpen) {
      setNameError(null);
    }
  }, [formOpen]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin-tags"] });

  const openCreate = () => {
    setEditing(null);
    setName("");
    setFormOpen(true);
  };
  const openEdit = (tag: TagAdmin) => {
    setEditing(tag);
    setName(tag.name);
    setFormOpen(true);
  };

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("请填写标签名称");
      return;
    }
    if (trimmed.length > 20) {
      setNameError("标签名称最多 20 个字");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await adminCatalogApi.updateTag(editing.id, { name: trimmed });
        toast.success("标签已更新");
      } else {
        await adminCatalogApi.createTag({ name: trimmed });
        toast.success("标签已新增");
      }
      setFormOpen(false);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "TAG_NAME_EXISTS") setNameError("已存在同名标签");
        else toast.error(e.message);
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
      await adminCatalogApi.deleteTag(deleting.id);
      setDeleting(null);
      await refresh();
      toast.success("标签已删除");
    } catch (e) {
      setDeleting(null);
      toast.error(e instanceof ApiError ? e.message : "删除失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="标签管理"
        subtitle="标签用于商品筛选与标识，删除标签只会解除商品关联"
        actions={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            新增标签
          </button>
        }
      />

      {isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : isError ? (
        <ErrorBlock message="标签加载失败" onRetry={() => void refetch()} />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <Th>标签名</Th>
              <Th className="w-32">关联商品数</Th>
              <Th className="w-44">操作</Th>
            </tr>
          </thead>
          <tbody>
            {!tags || tags.length === 0 ? (
              <TableEmpty colSpan={3}>还没有标签</TableEmpty>
            ) : (
              tags.map((tag) => (
                <tr key={tag.id} className="hover:bg-page/60">
                  <Td>
                    <span className="chip bg-brand-soft text-brand"># {tag.name}</span>
                  </Td>
                  <Td className="text-ink-muted">{tag.product_count}</Td>
                  <Td>
                    <div className="flex items-center gap-1 text-xs">
                      <button type="button" className="rounded-full px-2.5 py-1.5 text-accent hover:bg-accent/10" onClick={() => openEdit(tag)}>
                        改名
                      </button>
                      <button type="button" className="rounded-full px-2.5 py-1.5 text-danger hover:bg-red-50" onClick={() => setDeleting(tag)}>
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
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? "修改标签名" : "新增标签"}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setFormOpen(false)} disabled={saving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void submit()} disabled={saving}>
              {saving && <Spinner className="h-4 w-4" />}
              保存
            </button>
          </>
        }
      >
        <Field label="标签名" required error={nameError} hint="1–20 个字符，如：限定、新品、再贩">
          <input
            className="input"
            maxLength={20}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit();
            }}
          />
        </Field>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="删除标签"
        description={deleting ? `确定删除标签「${deleting.name}」吗？仅解除与商品的关联，不会删除商品。` : ""}
        confirmText="确认删除"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
