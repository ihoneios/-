import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminCatalogApi } from "@/api/adminCatalog";
import { ConfirmDialog, ErrorBlock, Field, Modal, Skeleton, Spinner, Switch } from "@/components/ui";
import { PageHeader, TableEmpty, TableWrap, Td, Th, ToggleButton } from "@/components/admin/AdminUI";
import { toast } from "@/stores/toast";
import type { CategoryAdmin } from "@/types/admin";

interface FormState {
  id: number | null;
  mode: "top" | "child" | "edit";
  name: string;
  parent_id: number | null;
  sort_order: string;
  is_active: boolean;
}

const EMPTY_FORM: FormState = { id: null, mode: "top", name: "", parent_id: null, sort_order: "0", is_active: true };

export function CategoriesPage() {
  const queryClient = useQueryClient();
  const { data: categories, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-categories"],
    queryFn: adminCatalogApi.categories,
  });

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formOpen, setFormOpen] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<CategoryAdmin | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const tree = useMemo(() => {
    const list = categories ?? [];
    const tops = list.filter((c) => c.parent_id === null).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const childrenOf = (id: number) =>
      list.filter((c) => c.parent_id === id).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    return tops.map((top) => ({ top, children: childrenOf(top.id) }));
  }, [categories]);

  useEffect(() => {
    if (!formOpen) setNameError(null);
  }, [formOpen]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin-categories"] });

  const openCreate = (parent?: CategoryAdmin) => {
    setForm(
      parent
        ? { id: null, mode: "child", name: "", parent_id: parent.id, sort_order: "0", is_active: true }
        : { ...EMPTY_FORM },
    );
    setFormOpen(true);
  };

  const openEdit = (cat: CategoryAdmin) => {
    setForm({
      id: cat.id,
      mode: "edit",
      name: cat.name,
      parent_id: cat.parent_id,
      sort_order: String(cat.sort_order),
      is_active: cat.is_active,
    });
    setFormOpen(true);
  };

  const submit = async () => {
    const name = form.name.trim();
    if (!name) {
      setNameError("请填写分类名称");
      return;
    }
    if (name.length > 30) {
      setNameError("分类名称最多 30 个字");
      return;
    }
    const sortOrder = Number(form.sort_order);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
      toast.error("排序值需为 0–9999 的整数");
      return;
    }
    setSaving(true);
    try {
      if (form.mode === "edit" && form.id) {
        await adminCatalogApi.updateCategory(form.id, {
          name,
          parent_id: form.parent_id,
          sort_order: sortOrder,
          is_active: form.is_active,
        });
        toast.success("分类已更新");
      } else {
        await adminCatalogApi.createCategory({
          name,
          parent_id: form.mode === "child" ? form.parent_id : null,
          sort_order: sortOrder,
        });
        toast.success(form.mode === "child" ? "子分类已新增" : "一级分类已新增");
      }
      setFormOpen(false);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "CATEGORY_NAME_EXISTS") setNameError("同级下已存在同名分类");
        else toast.error(e.message);
      } else {
        toast.error("保存失败，请稍后重试");
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (cat: CategoryAdmin) => {
    if (busyId !== null) return;
    setBusyId(cat.id);
    try {
      await adminCatalogApi.updateCategory(cat.id, { is_active: !cat.is_active });
      await refresh();
      toast.success(cat.is_active ? "已停用" : "已启用");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "操作失败");
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await adminCatalogApi.deleteCategory(deleting.id);
      setDeleting(null);
      await refresh();
      toast.success("分类已删除");
    } catch (e) {
      setDeleting(null);
      if (e instanceof ApiError) {
        if (e.code === "CATEGORY_HAS_CHILDREN") toast.error("该分类下还有子分类，请先删除子分类");
        else if (e.code === "CATEGORY_HAS_PRODUCTS") toast.error("该分类下还有商品，无法删除");
        else toast.error(e.message);
      } else {
        toast.error("删除失败");
      }
    } finally {
      setSaving(false);
    }
  };

  const parentName = categories?.find((c) => c.id === form.parent_id)?.name ?? "";
  const editingHasChildren = form.mode === "edit" && !!categories?.some((c) => c.parent_id === form.id);
  const parentOptions = (categories ?? []).filter((c) => c.parent_id === null && c.id !== form.id);

  const renderRow = (cat: CategoryAdmin, depth: number) => (
    <tr key={cat.id} className="hover:bg-page/60">
      <Td>
        <div className="flex items-center gap-2" style={{ paddingLeft: depth * 24 }}>
          {depth > 0 && <span className="text-ink-muted">└</span>}
          <span className={depth === 0 ? "font-medium" : ""}>{cat.name}</span>
          {!cat.is_active && <span className="chip bg-gray-100 py-0 text-[11px] text-gray-500">已停用</span>}
        </div>
      </Td>
      <Td className="w-20 text-ink-muted">{cat.sort_order}</Td>
      <Td className="w-24">
        <ToggleButton checked={cat.is_active} disabled={busyId === cat.id} onChange={() => void toggleActive(cat)} />
      </Td>
      <Td className="w-24 text-ink-muted">{cat.product_count}</Td>
      <Td className="w-56">
        <div className="flex items-center gap-1 text-xs">
          <button type="button" className="rounded-full px-2.5 py-1.5 text-accent hover:bg-accent/10" onClick={() => openEdit(cat)}>
            编辑
          </button>
          {depth === 0 && (
            <button type="button" className="rounded-full px-2.5 py-1.5 text-brand hover:bg-brand-soft" onClick={() => openCreate(cat)}>
              新增子分类
            </button>
          )}
          <button type="button" className="rounded-full px-2.5 py-1.5 text-danger hover:bg-red-50" onClick={() => setDeleting(cat)}>
            删除
          </button>
        </div>
      </Td>
    </tr>
  );

  return (
    <div>
      <PageHeader
        title="分类管理"
        subtitle="分类最多两级；停用一级分类后，其子分类不会在前台展示"
        actions={
          <button type="button" className="btn-primary" onClick={() => openCreate()}>
            <Plus className="h-4 w-4" />
            新增一级分类
          </button>
        }
      />

      {isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : isError ? (
        <ErrorBlock message="分类加载失败" onRetry={() => void refetch()} />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <Th>名称</Th>
              <Th className="w-20">排序</Th>
              <Th className="w-24">启用</Th>
              <Th className="w-24">商品数</Th>
              <Th className="w-56">操作</Th>
            </tr>
          </thead>
          <tbody>
            {tree.length === 0 ? (
              <TableEmpty colSpan={5}>还没有分类，点击右上角「新增一级分类」开始创建</TableEmpty>
            ) : (
              tree.flatMap(({ top, children }) => [renderRow(top, 0), ...children.map((c) => renderRow(c, 1))])
            )}
          </tbody>
        </TableWrap>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={form.mode === "edit" ? "编辑分类" : form.mode === "child" ? "新增子分类" : "新增一级分类"}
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
        <div className="space-y-3">
          <Field label="分类名称" required error={nameError}>
            <input
              className="input"
              maxLength={30}
              placeholder="如：亚克力制品"
              value={form.name}
              onChange={(e) => {
                setForm((f) => ({ ...f, name: e.target.value }));
                setNameError(null);
              }}
            />
          </Field>
          {form.mode === "edit" ? (
            <Field
              label="上级分类"
              hint={
                editingHasChildren
                  ? "该分类下已有子分类，修改上级分类可能受层级限制"
                  : "选择「无」表示一级分类；子分类只能挂在一级分类下"
              }
            >
              <select
                className="input"
                value={form.parent_id ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, parent_id: e.target.value ? Number(e.target.value) : null }))}
              >
                <option value="">无（一级分类）</option>
                {parentOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : form.mode === "child" ? (
            <Field label="上级分类">
              <input className="input" value={parentName} disabled />
            </Field>
          ) : null}
          <Field label="排序值" hint="数字越小越靠前（0–9999）">
            <input
              className="input"
              type="number"
              min={0}
              max={9999}
              value={form.sort_order}
              onChange={(e) => setForm((f) => ({ ...f, sort_order: e.target.value }))}
            />
          </Field>
          {form.mode === "edit" && (
            <div className="flex items-center justify-between rounded-xl bg-page px-3.5 py-3">
              <div>
                <div className="text-sm font-medium">启用分类</div>
                <div className="text-xs text-ink-muted">停用后前台不展示该分类及其子分类</div>
              </div>
              <Switch checked={form.is_active} onChange={(v) => setForm((f) => ({ ...f, is_active: v }))} />
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="删除分类"
        description={deleting ? `确定删除分类「${deleting.name}」吗？有子分类或商品时无法删除。` : ""}
        confirmText="确认删除"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
