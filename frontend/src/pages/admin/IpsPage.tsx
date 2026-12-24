import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { adminCatalogApi } from "@/api/adminCatalog";
import { ConfirmDialog, EmptyState, ErrorBlock, Field, ImageWithFallback, Modal, Skeleton, Spinner, Switch, Textarea } from "@/components/ui";
import { PageHeader, SingleImageUploader, TableEmpty, TableWrap, Td, Th, ToggleButton } from "@/components/admin/AdminUI";
import { toast } from "@/stores/toast";
import type { CharacterAdmin, IpAdmin } from "@/types/admin";

export function IpsPage() {
  const queryClient = useQueryClient();
  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const { data: ips, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-ips", keyword],
    queryFn: () => adminCatalogApi.ips(keyword || undefined),
  });

  useEffect(() => {
    if (!ips) return;
    if (selectedId !== null && ips.some((ip) => ip.id === selectedId)) return;
    setSelectedId(ips.length > 0 ? ips[0].id : null);
  }, [ips, selectedId]);

  const selected = ips?.find((ip) => ip.id === selectedId) ?? null;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin-ips"] });

  // IP 表单
  const [ipOpen, setIpOpen] = useState(false);
  const [ipEditing, setIpEditing] = useState<IpAdmin | null>(null);
  const [ipName, setIpName] = useState("");
  const [ipCover, setIpCover] = useState("");
  const [ipDesc, setIpDesc] = useState("");
  const [ipSort, setIpSort] = useState("0");
  const [ipActive, setIpActive] = useState(true);
  const [ipError, setIpError] = useState<string | null>(null);
  // 角色表单
  const [chOpen, setChOpen] = useState(false);
  const [chEditing, setChEditing] = useState<CharacterAdmin | null>(null);
  const [chName, setChName] = useState("");
  const [chSort, setChSort] = useState("0");
  const [chActive, setChActive] = useState(true);
  const [chError, setChError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [deletingIp, setDeletingIp] = useState<IpAdmin | null>(null);
  const [deletingCh, setDeletingCh] = useState<CharacterAdmin | null>(null);
  const [busyChId, setBusyChId] = useState<number | null>(null);

  const openIpCreate = () => {
    setIpEditing(null);
    setIpName("");
    setIpCover("");
    setIpDesc("");
    setIpSort("0");
    setIpActive(true);
    setIpError(null);
    setIpOpen(true);
  };
  const openIpEdit = (ip: IpAdmin) => {
    setIpEditing(ip);
    setIpName(ip.name);
    setIpCover(ip.cover_url ?? "");
    setIpDesc(ip.description ?? "");
    setIpSort(String(ip.sort_order));
    setIpActive(ip.is_active);
    setIpError(null);
    setIpOpen(true);
  };

  const submitIp = async () => {
    const name = ipName.trim();
    if (!name) {
      setIpError("请填写 IP 名称");
      return;
    }
    if (name.length > 60) {
      setIpError("IP 名称最多 60 个字");
      return;
    }
    const sort = Number(ipSort);
    if (!Number.isInteger(sort) || sort < 0 || sort > 9999) {
      toast.error("排序值需为 0–9999 的整数");
      return;
    }
    const payload = {
      name,
      cover_url: ipCover || null,
      description: ipDesc.trim() || null,
      sort_order: sort,
    };
    setSaving(true);
    try {
      if (ipEditing) {
        await adminCatalogApi.updateIp(ipEditing.id, { ...payload, is_active: ipActive });
        toast.success("IP 已更新");
      } else {
        const created = await adminCatalogApi.createIp(payload);
        setSelectedId(created.id);
        toast.success("IP 已新增");
      }
      setIpOpen(false);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "IP_NAME_EXISTS") setIpError("已存在同名 IP");
        else toast.error(e.message);
      } else {
        toast.error("保存失败，请稍后重试");
      }
    } finally {
      setSaving(false);
    }
  };

  const openChCreate = () => {
    setChEditing(null);
    setChName("");
    setChSort("0");
    setChActive(true);
    setChError(null);
    setChOpen(true);
  };
  const openChEdit = (ch: CharacterAdmin) => {
    setChEditing(ch);
    setChName(ch.name);
    setChSort(String(ch.sort_order));
    setChActive(ch.is_active);
    setChError(null);
    setChOpen(true);
  };

  const submitCh = async () => {
    if (!selected) return;
    const name = chName.trim();
    if (!name) {
      setChError("请填写角色名称");
      return;
    }
    if (name.length > 60) {
      setChError("角色名称最多 60 个字");
      return;
    }
    const sort = Number(chSort);
    if (!Number.isInteger(sort) || sort < 0 || sort > 9999) {
      toast.error("排序值需为 0–9999 的整数");
      return;
    }
    setSaving(true);
    try {
      if (chEditing) {
        await adminCatalogApi.updateCharacter(chEditing.id, { name, sort_order: sort, is_active: chActive });
        toast.success("角色已更新");
      } else {
        await adminCatalogApi.createCharacter({ ip_id: selected.id, name, sort_order: sort });
        toast.success("角色已新增");
      }
      setChOpen(false);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "CHARACTER_NAME_EXISTS") setChError("该 IP 下已存在同名角色");
        else toast.error(e.message);
      } else {
        toast.error("保存失败，请稍后重试");
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleCharacter = async (ch: CharacterAdmin) => {
    if (busyChId !== null) return;
    setBusyChId(ch.id);
    try {
      await adminCatalogApi.updateCharacter(ch.id, { is_active: !ch.is_active });
      await refresh();
      toast.success(ch.is_active ? "角色已停用" : "角色已启用");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "操作失败");
    } finally {
      setBusyChId(null);
    }
  };

  const toggleIp = async (ip: IpAdmin) => {
    try {
      await adminCatalogApi.updateIp(ip.id, { is_active: !ip.is_active });
      await refresh();
      toast.success(ip.is_active ? "IP 已停用" : "IP 已启用");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "操作失败");
    }
  };

  const confirmDeleteIp = async () => {
    if (!deletingIp) return;
    setSaving(true);
    try {
      await adminCatalogApi.deleteIp(deletingIp.id);
      setDeletingIp(null);
      setSelectedId(null);
      await refresh();
      toast.success("IP 已删除");
    } catch (e) {
      setDeletingIp(null);
      if (e instanceof ApiError) {
        if (e.code === "IP_IN_USE") toast.error("该 IP 下还有角色或已被商品引用，无法删除");
        else toast.error(e.message);
      } else toast.error("删除失败");
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteCh = async () => {
    if (!deletingCh) return;
    setSaving(true);
    try {
      await adminCatalogApi.deleteCharacter(deletingCh.id);
      setDeletingCh(null);
      await refresh();
      toast.success("角色已删除");
    } catch (e) {
      setDeletingCh(null);
      if (e instanceof ApiError) {
        if (e.code === "CHARACTER_IN_USE") toast.error("该角色已被商品引用，无法删除");
        else toast.error(e.message);
      } else toast.error("删除失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="IP 与角色管理"
        subtitle="IP 与角色用于前台筛选；停用或删除被商品引用时会受到限制"
        actions={
          <button type="button" className="btn-primary" onClick={openIpCreate}>
            <Plus className="h-4 w-4" />
            新增 IP
          </button>
        }
      />

      <div className="grid grid-cols-[320px_1fr] items-start gap-4">
        {/* 左：IP 列表 */}
        <div className="rounded-card bg-white p-3 shadow-soft">
          <form
            className="mb-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setKeyword(keywordInput.trim());
            }}
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                className="input h-9 pl-8 text-xs"
                placeholder="搜索 IP 名称"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-soft min-h-[36px] px-3 text-xs">
              搜索
            </button>
          </form>
          {isLoading ? (
            <div className="space-y-2 p-1">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          ) : isError ? (
            <ErrorBlock message="IP 加载失败" onRetry={() => void refetch()} />
          ) : !ips || ips.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-ink-muted">暂无 IP，点击右上角新增</div>
          ) : (
            <div className="space-y-1">
              {ips.map((ip) => (
                <button
                  key={ip.id}
                  type="button"
                  onClick={() => setSelectedId(ip.id)}
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition",
                    selectedId === ip.id ? "bg-brand-soft" : "hover:bg-page",
                  )}
                >
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-brand-soft">
                    <ImageWithFallback src={ip.cover_url} alt={ip.name} className="h-full w-full" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={clsx("truncate text-sm", selectedId === ip.id ? "font-semibold text-brand" : "font-medium")}>
                      {ip.name}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                      <span>{ip.characters.length} 个角色</span>
                      <span>·</span>
                      <span>{ip.product_count} 件商品</span>
                      {!ip.is_active && <span className="chip bg-gray-100 px-1.5 py-0 text-[10px] text-gray-500">已停用</span>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 右：选中 IP 的详情与角色 */}
        <div className="min-w-0">
          {!selected ? (
            <div className="rounded-card bg-white shadow-soft">
              <EmptyState title="请选择左侧 IP" description="选择后可查看并管理该 IP 的角色" />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-card bg-white p-5 shadow-soft">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-brand-soft">
                      <ImageWithFallback src={selected.cover_url} alt={selected.name} className="h-full w-full" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold">{selected.name}</h2>
                        {selected.is_active ? (
                          <span className="chip bg-green-50 text-green-700">启用中</span>
                        ) : (
                          <span className="chip bg-gray-100 text-gray-500">已停用</span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-ink-muted">
                        排序 {selected.sort_order} · 关联 {selected.product_count} 件商品
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button type="button" className="btn-soft min-h-[34px] px-3 text-xs" onClick={() => void toggleIp(selected)}>
                      {selected.is_active ? "停用" : "启用"}
                    </button>
                    <button type="button" className="btn-outline min-h-[34px] px-3 text-xs" onClick={() => openIpEdit(selected)}>
                      编辑
                    </button>
                    <button type="button" className="btn min-h-[34px] border border-line px-3 text-xs text-danger hover:bg-red-50" onClick={() => setDeletingIp(selected)}>
                      删除
                    </button>
                  </div>
                </div>
                {selected.description && <p className="mt-3 whitespace-pre-line text-sm leading-6 text-ink-muted">{selected.description}</p>}
              </div>

              <div className="rounded-card bg-white p-5 shadow-soft">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold">角色列表（{selected.characters.length}）</h3>
                  <button type="button" className="btn-primary min-h-[34px] px-3 text-xs" onClick={openChCreate}>
                    <Plus className="h-3.5 w-3.5" />
                    新增角色
                  </button>
                </div>
                <TableWrap className="shadow-none">
                  <thead>
                    <tr>
                      <Th>角色名</Th>
                      <Th className="w-24">排序</Th>
                      <Th className="w-24">启用</Th>
                      <Th className="w-36">操作</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.characters.length === 0 ? (
                      <TableEmpty colSpan={4}>该 IP 下还没有角色</TableEmpty>
                    ) : (
                      [...selected.characters]
                        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
                        .map((ch) => (
                          <tr key={ch.id} className="hover:bg-page/60">
                            <Td className="font-medium">{ch.name}</Td>
                            <Td className="text-ink-muted">{ch.sort_order}</Td>
                            <Td>
                              <ToggleButton checked={ch.is_active} disabled={busyChId === ch.id} onChange={() => void toggleCharacter(ch)} />
                            </Td>
                            <Td>
                              <div className="flex items-center gap-1 text-xs">
                                <button type="button" className="rounded-full px-2.5 py-1.5 text-accent hover:bg-accent/10" onClick={() => openChEdit(ch)}>
                                  编辑
                                </button>
                                <button type="button" className="rounded-full px-2.5 py-1.5 text-danger hover:bg-red-50" onClick={() => setDeletingCh(ch)}>
                                  删除
                                </button>
                              </div>
                            </Td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </TableWrap>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* IP 表单 */}
      <Modal
        open={ipOpen}
        onClose={() => setIpOpen(false)}
        title={ipEditing ? "编辑 IP" : "新增 IP"}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setIpOpen(false)} disabled={saving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void submitIp()} disabled={saving}>
              {saving && <Spinner className="h-4 w-4" />}
              保存
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="IP 名称" required error={ipError}>
            <input
              className="input"
              maxLength={60}
              placeholder="如：星海旅人"
              value={ipName}
              onChange={(e) => {
                setIpName(e.target.value);
                setIpError(null);
              }}
            />
          </Field>
          <Field label="封面图">
            <SingleImageUploader value={ipCover} onChange={setIpCover} hint="选填，用于首页 IP 入口与后台列表，≤5 MB" />
          </Field>
          <Field label="简介">
            <Textarea
              className="input min-h-[80px]"
              maxLength={2000}
              placeholder="选填，介绍该 IP 的背景或作品信息"
              value={ipDesc}
              onChange={(e) => setIpDesc(e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="排序值" hint="数字越小越靠前（0–9999）">
              <input className="input" type="number" min={0} max={9999} value={ipSort} onChange={(e) => setIpSort(e.target.value)} />
            </Field>
            {ipEditing && (
              <div className="flex items-center justify-between self-end rounded-xl bg-page px-3.5 py-2.5">
                <span className="text-sm">启用</span>
                <Switch checked={ipActive} onChange={setIpActive} />
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* 角色表单 */}
      <Modal
        open={chOpen}
        onClose={() => setChOpen(false)}
        title={chEditing ? "编辑角色" : `新增角色 · ${selected?.name ?? ""}`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setChOpen(false)} disabled={saving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void submitCh()} disabled={saving}>
              {saving && <Spinner className="h-4 w-4" />}
              保存
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="角色名" required error={chError}>
            <input
              className="input"
              maxLength={60}
              placeholder="如：星野"
              value={chName}
              onChange={(e) => {
                setChName(e.target.value);
                setChError(null);
              }}
            />
          </Field>
          <Field label="排序值" hint="数字越小越靠前（0–9999）">
            <input className="input" type="number" min={0} max={9999} value={chSort} onChange={(e) => setChSort(e.target.value)} />
          </Field>
          {chEditing && (
            <div className="flex items-center justify-between rounded-xl bg-page px-3.5 py-3">
              <span className="text-sm">启用角色</span>
              <Switch checked={chActive} onChange={setChActive} />
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deletingIp}
        title="删除 IP"
        description={deletingIp ? `确定删除 IP「${deletingIp.name}」吗？其下仍有角色或已被商品引用时无法删除。` : ""}
        confirmText="确认删除"
        danger
        loading={saving}
        onCancel={() => setDeletingIp(null)}
        onConfirm={() => void confirmDeleteIp()}
      />
      <ConfirmDialog
        open={!!deletingCh}
        title="删除角色"
        description={deletingCh ? `确定删除角色「${deletingCh.name}」吗？角色已被商品引用时无法删除。` : ""}
        confirmText="确认删除"
        danger
        loading={saving}
        onCancel={() => setDeletingCh(null)}
        onConfirm={() => void confirmDeleteCh()}
      />
    </div>
  );
}
