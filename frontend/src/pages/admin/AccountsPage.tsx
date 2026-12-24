import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus } from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { adminOpsApi } from "@/api/adminOps";
import { ConfirmDialog, ErrorBlock, Field, Modal, Skeleton, Spinner } from "@/components/ui";
import { PageHeader, TableEmpty, TableWrap, Td, Th } from "@/components/admin/AdminUI";
import { checkPassword, fieldErrorsFromDetails } from "@/lib/validation";
import { formatDateTime } from "@/lib/time";
import { ROLE_LABEL } from "@/lib/constants";
import { useAdminAuthStore } from "@/stores/adminAuth";
import { toast } from "@/stores/toast";
import type { AdminAccount, AdminRole, UserStatus } from "@/types/admin";

interface AccountForm {
  username: string;
  display_name: string;
  password: string;
  role: AdminRole;
  status: UserStatus;
}

const EMPTY: AccountForm = { username: "", display_name: "", password: "", role: "operator", status: "active" };

export function AccountsPage() {
  const queryClient = useQueryClient();
  const currentAdmin = useAdminAuthStore((s) => s.admin);
  const setAdmin = useAdminAuthStore((s) => s.setAdmin);
  const logout = useAdminAuthStore((s) => s.logout);

  const { data: accounts, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-accounts"],
    queryFn: adminOpsApi.accounts,
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminAccount | null>(null);
  const [form, setForm] = useState<AccountForm>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [pwdTarget, setPwdTarget] = useState<AdminAccount | null>(null);
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [pwdErrors, setPwdErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (formOpen) setErrors({});
  }, [formOpen]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin-accounts"] });

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY);
    setFormOpen(true);
  };
  const openEdit = (acc: AdminAccount) => {
    setEditing(acc);
    setForm({ username: acc.username, display_name: acc.display_name, password: "", role: acc.role, status: acc.status });
    setFormOpen(true);
  };

  const isSelf = editing?.id === currentAdmin?.id;

  const submitAccount = async () => {
    const fe: Record<string, string> = {};
    const displayName = form.display_name.trim();
    if (!displayName) fe.display_name = "请填写显示名";
    else if (displayName.length > 30) fe.display_name = "显示名最多 30 个字";
    if (!editing) {
      const username = form.username.trim();
      if (!/^[A-Za-z0-9_]{4,20}$/.test(username)) fe.username = "用户名为 4–20 位字母、数字或下划线";
      const pwdMsg = checkPassword(form.password);
      if (pwdMsg) fe.password = pwdMsg;
    }
    setErrors(fe);
    if (Object.keys(fe).length > 0) return;

    setSaving(true);
    try {
      if (editing) {
        const updated = await adminOpsApi.updateAccount(editing.id, {
          display_name: displayName,
          ...(isSelf ? {} : { role: form.role, status: form.status }),
        });
        if (editing.id === currentAdmin?.id && currentAdmin) {
          setAdmin({ ...currentAdmin, display_name: updated.display_name });
        }
        toast.success("管理员信息已更新");
      } else {
        await adminOpsApi.createAccount({
          username: form.username.trim(),
          display_name: displayName,
          password: form.password,
          role: form.role,
          status: form.status,
        });
        toast.success("管理员已创建");
      }
      setFormOpen(false);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "ADMIN_USERNAME_EXISTS") setErrors({ username: "该用户名已被使用" });
        else if (e.code === "CANNOT_MODIFY_SELF") toast.error("不能修改自己的角色或状态");
        else if (e.code === "LAST_SUPER_ADMIN") toast.error("系统必须至少保留一个启用的超级管理员");
        else {
          const details = fieldErrorsFromDetails(e.details);
          if (Object.keys(details).length > 0) setErrors(details);
          else toast.error(e.message);
        }
      } else toast.error("保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  };

  const openResetPwd = (acc: AdminAccount) => {
    setPwdTarget(acc);
    setNewPwd("");
    setConfirmPwd("");
    setPwdErrors({});
  };

  const submitResetPwd = async () => {
    if (!pwdTarget) return;
    const fe: Record<string, string> = {};
    const msg = checkPassword(newPwd);
    if (msg) fe.new_password = msg;
    if (!confirmPwd) fe.confirm = "请再次输入新密码";
    else if (confirmPwd !== newPwd) fe.confirm = "两次输入的密码不一致";
    setPwdErrors(fe);
    if (Object.keys(fe).length > 0) return;
    setSaving(true);
    const target = pwdTarget;
    try {
      await adminOpsApi.resetAccountPassword(target.id, newPwd);
      setPwdTarget(null);
      if (target.id === currentAdmin?.id) {
        toast.success("密码已重置，请重新登录");
        logout();
        queryClient.clear();
        window.location.assign("/admin/login");
        return;
      }
      toast.success(`已重置「${target.display_name}」的密码，对方需重新登录`);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        const details = fieldErrorsFromDetails(e.details);
        if (Object.keys(details).length > 0) setPwdErrors(details);
        else setPwdErrors({ form: e.message });
      } else setPwdErrors({ form: "重置失败，请稍后重试" });
    } finally {
      setSaving(false);
    }
  };

  const [toggleTarget, setToggleTarget] = useState<AdminAccount | null>(null);
  const confirmToggle = async () => {
    if (!toggleTarget) return;
    const nextStatus: UserStatus = toggleTarget.status === "active" ? "disabled" : "active";
    setSaving(true);
    try {
      await adminOpsApi.updateAccount(toggleTarget.id, { status: nextStatus });
      toast.success(nextStatus === "disabled" ? "账号已禁用" : "账号已启用");
      setToggleTarget(null);
      await refresh();
    } catch (e) {
      setToggleTarget(null);
      if (e instanceof ApiError) {
        if (e.code === "LAST_SUPER_ADMIN") toast.error("系统必须至少保留一个启用的超级管理员");
        else if (e.code === "CANNOT_MODIFY_SELF") toast.error("不能禁用自己的账号");
        else toast.error(e.message);
      } else toast.error("操作失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="管理员账号"
        subtitle="仅超级管理员可用；禁用或重置密码后，目标账号的旧登录会立即失效"
        actions={
          <button type="button" className="btn-primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            新建管理员
          </button>
        }
      />

      {isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : isError ? (
        <ErrorBlock message="账号加载失败" onRetry={() => void refetch()} />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <Th>用户名</Th>
              <Th>显示名</Th>
              <Th className="w-32">角色</Th>
              <Th className="w-24">状态</Th>
              <Th className="w-40">最近登录</Th>
              <Th className="w-40">创建时间</Th>
              <Th className="w-56">操作</Th>
            </tr>
          </thead>
          <tbody>
            {!accounts || accounts.length === 0 ? (
              <TableEmpty colSpan={7}>暂无管理员账号</TableEmpty>
            ) : (
              accounts.map((acc) => {
                const self = acc.id === currentAdmin?.id;
                return (
                  <tr key={acc.id} className="hover:bg-page/60">
                    <Td>
                      <span className="font-medium">{acc.username}</span>
                      {self && <span className="chip ml-2 bg-brand-soft px-1.5 py-0 text-[11px] text-brand">当前账号</span>}
                    </Td>
                    <Td>{acc.display_name}</Td>
                    <Td>
                      <span className={clsx("chip", acc.role === "super_admin" ? "bg-accent/10 text-accent" : "bg-emerald-50 text-emerald-700")}>
                        {ROLE_LABEL[acc.role]}
                      </span>
                    </Td>
                    <Td>
                      {acc.status === "active" ? (
                        <span className="chip bg-green-50 text-green-700">正常</span>
                      ) : (
                        <span className="chip bg-red-50 text-red-600">已禁用</span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(acc.last_login_at)}</Td>
                    <Td className="whitespace-nowrap text-xs text-ink-muted">{formatDateTime(acc.created_at)}</Td>
                    <Td>
                      <div className="flex items-center gap-1 text-xs">
                        <button type="button" className="rounded-full px-2.5 py-1.5 text-accent hover:bg-accent/10" onClick={() => openEdit(acc)}>
                          编辑
                        </button>
                        <button type="button" className="rounded-full px-2.5 py-1.5 text-ink hover:bg-page" onClick={() => openResetPwd(acc)}>
                          <KeyRound className="mr-0.5 inline h-3 w-3" />
                          重置密码
                        </button>
                        {!self && (
                          <button
                            type="button"
                            className={`rounded-full px-2.5 py-1.5 ${acc.status === "active" ? "text-danger hover:bg-red-50" : "text-success hover:bg-green-50"}`}
                            onClick={() => setToggleTarget(acc)}
                          >
                            {acc.status === "active" ? "禁用" : "启用"}
                          </button>
                        )}
                      </div>
                    </Td>
                  </tr>
                );
              })
            )}
          </tbody>
        </TableWrap>
      )}

      {/* 新建 / 编辑 */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? "编辑管理员" : "新建管理员"}
        size="md"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setFormOpen(false)} disabled={saving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void submitAccount()} disabled={saving}>
              {saving && <Spinner className="h-4 w-4" />}
              保存
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {editing ? (
            <Field label="用户名">
              <input className="input" value={editing.username} disabled />
            </Field>
          ) : (
            <Field label="用户名" required error={errors.username} hint="4–20 位字母、数字或下划线，创建后不可修改">
              <input
                className="input"
                maxLength={20}
                placeholder="如 operator2"
                value={form.username}
                onChange={(e) => setForm((f) => ({ ...f, username: e.target.value.replace(/[^A-Za-z0-9_]/g, "") }))}
              />
            </Field>
          )}
          <Field label="显示名" required error={errors.display_name}>
            <input
              className="input"
              maxLength={30}
              placeholder="在后台右上角显示的名称"
              value={form.display_name}
              onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))}
            />
          </Field>
          {!editing && (
            <Field label="初始密码" required error={errors.password} hint="8–32 位，需同时包含字母和数字">
              <input
                className="input"
                type="text"
                autoComplete="new-password"
                maxLength={32}
                placeholder="请设置初始密码"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="角色" error={errors.role} hint={isSelf ? "不能修改自己的角色（后端校验 CANNOT_MODIFY_SELF）" : undefined}>
              <select
                className="input"
                value={form.role}
                disabled={isSelf}
                onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as AdminRole }))}
              >
                <option value="operator">运营</option>
                <option value="super_admin">超级管理员</option>
              </select>
            </Field>
            <Field label="状态" error={errors.status} hint={isSelf ? "不能禁用自己的账号" : undefined}>
              <select
                className="input"
                value={form.status}
                disabled={isSelf}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as UserStatus }))}
              >
                <option value="active">正常</option>
                <option value="disabled">禁用</option>
              </select>
            </Field>
          </div>
          {isSelf && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">当前登录的账号不能修改自己的角色和状态。</p>}
        </div>
      </Modal>

      {/* 重置密码 */}
      <Modal
        open={!!pwdTarget}
        onClose={() => setPwdTarget(null)}
        title={`重置密码${pwdTarget ? ` · ${pwdTarget.display_name}（${pwdTarget.username}）` : ""}`}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setPwdTarget(null)} disabled={saving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void submitResetPwd()} disabled={saving}>
              {saving && <Spinner className="h-4 w-4" />}
              确认重置
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {pwdErrors.form && <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{pwdErrors.form}</div>}
          <p className="text-xs leading-5 text-ink-muted">重置后对方当前登录会立即失效，需使用新密码重新登录。</p>
          <Field label="新密码" required error={pwdErrors.new_password} hint="8–32 位，需同时包含字母和数字">
            <input className="input" type="text" autoComplete="new-password" maxLength={32} value={newPwd} onChange={(e) => setNewPwd(e.target.value)} />
          </Field>
          <Field label="确认新密码" required error={pwdErrors.confirm}>
            <input className="input" type="text" autoComplete="new-password" maxLength={32} value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!toggleTarget}
        title={toggleTarget?.status === "active" ? "禁用管理员" : "启用管理员"}
        description={
          toggleTarget?.status === "active"
            ? `禁用后「${toggleTarget.display_name}（${toggleTarget.username}）」的当前登录会立即失效，且无法再登录后台。确定禁用吗？`
            : `启用后「${toggleTarget?.display_name ?? ""}」可以重新登录后台。确定启用吗？`
        }
        confirmText={toggleTarget?.status === "active" ? "确认禁用" : "确认启用"}
        danger={toggleTarget?.status === "active"}
        loading={saving}
        onCancel={() => setToggleTarget(null)}
        onConfirm={() => void confirmToggle()}
      />
    </div>
  );
}
