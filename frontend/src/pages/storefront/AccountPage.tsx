import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  FileText,
  HelpCircle,
  KeyRound,
  LogOut,
  MapPin,
  Package,
  Pencil,
  Truck,
  Wallet,
} from "lucide-react";
import { ApiError } from "@/api/http";
import { authApi } from "@/api/auth";
import { ConfirmDialog, Field, Modal, Spinner } from "@/components/ui";
import { checkPassword, fieldErrorsFromDetails } from "@/lib/validation";
import { formatDateTime } from "@/lib/time";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

export function AccountPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const logout = useAuthStore((s) => s.logout);

  const [nickOpen, setNickOpen] = useState(false);
  const [nickname, setNickname] = useState(user?.nickname ?? "");
  const [nickError, setNickError] = useState<string | null>(null);
  const [nickSaving, setNickSaving] = useState(false);

  const [pwdOpen, setPwdOpen] = useState(false);
  const [oldPwd, setOldPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [pwdErrors, setPwdErrors] = useState<Record<string, string>>({});
  const [pwdSaving, setPwdSaving] = useState(false);

  const [logoutOpen, setLogoutOpen] = useState(false);

  if (!user) return null;

  const avatarChar = (user.nickname || user.email || "?").slice(0, 1).toUpperCase();

  const saveNickname = async () => {
    const trimmed = nickname.trim();
    if (!trimmed) {
      setNickError("昵称不能为空");
      return;
    }
    if (trimmed.length > 30) {
      setNickError("昵称最多 30 个字符");
      return;
    }
    setNickSaving(true);
    try {
      const updated = await authApi.updateMe({ nickname: trimmed });
      setUser(updated);
      toast.success("昵称已更新");
      setNickOpen(false);
    } catch (e) {
      if (e instanceof ApiError) {
        const fe = fieldErrorsFromDetails(e.details);
        setNickError(fe.nickname || e.message);
      } else {
        setNickError("保存失败，请稍后重试");
      }
    } finally {
      setNickSaving(false);
    }
  };

  const openPwdModal = () => {
    setOldPwd("");
    setNewPwd("");
    setConfirmPwd("");
    setPwdErrors({});
    setPwdOpen(true);
  };

  const savePassword = async () => {
    const fe: Record<string, string> = {};
    if (!oldPwd) fe.old_password = "请输入旧密码";
    if (!newPwd) fe.new_password = "请输入新密码";
    else {
      const msg = checkPassword(newPwd);
      if (msg) fe.new_password = msg;
      else if (newPwd === oldPwd) fe.new_password = "新密码不能与旧密码相同";
    }
    if (!confirmPwd) fe.confirm = "请再次输入新密码";
    else if (confirmPwd !== newPwd) fe.confirm = "两次输入的新密码不一致";
    setPwdErrors(fe);
    if (Object.keys(fe).length > 0) return;
    setPwdSaving(true);
    try {
      await authApi.changePassword({ old_password: oldPwd, new_password: newPwd });
      setPwdOpen(false);
      logout();
      queryClient.clear();
      toast.success("密码已修改，请重新登录");
      navigate("/login", { replace: true });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "AUTH_INVALID_CREDENTIALS") {
          setPwdErrors({ old_password: "旧密码不正确" });
        } else if (e.code === "ACCOUNT_DISABLED") {
          toast.error("账号已被禁用，请联系客服");
          logout();
          navigate("/login", { replace: true });
        } else {
          const details = fieldErrorsFromDetails(e.details);
          if (Object.keys(details).length > 0) setPwdErrors(details);
          else setPwdErrors({ form: e.message });
        }
      } else {
        setPwdErrors({ form: "修改失败，请稍后重试" });
      }
    } finally {
      setPwdSaving(false);
    }
  };

  const confirmLogout = () => {
    setLogoutOpen(false);
    logout();
    queryClient.clear();
    toast.success("已退出登录");
    navigate("/");
  };

  const menuItems = [
    { to: "/account/addresses", icon: MapPin, label: "收货地址管理", desc: "管理收货人与默认地址" },
    { to: "/orders", icon: Package, label: "我的订单", desc: "查看订单状态与售后" },
    { icon: KeyRound, label: "修改密码", desc: "修改后需重新登录", onClick: openPwdModal },
    { to: "/about", icon: HelpCircle, label: "关于与售后", desc: "客服联系方式与免责声明" },
    { to: "/announcements", icon: FileText, label: "店铺公告", desc: "最新上新与发货通知" },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 sm:py-6">
      <h1 className="mb-4 text-xl font-bold">个人中心</h1>
      <div className="grid gap-4 md:grid-cols-[1fr_280px]">
        <div className="space-y-3">
          {/* 用户信息卡 */}
          <section className="card flex items-center gap-4 p-4 sm:p-5">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand to-accent text-2xl font-bold text-white">
              {avatarChar}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-lg font-bold">{user.nickname}</span>
                <button
                  type="button"
                  className="rounded-full p-1.5 text-ink-muted hover:bg-brand-soft hover:text-brand"
                  aria-label="修改昵称"
                  onClick={() => {
                    setNickname(user.nickname);
                    setNickError(null);
                    setNickOpen(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="truncate text-sm text-ink-muted">{user.email}</div>
              <div className="mt-1 text-xs text-ink-muted">注册于 {formatDateTime(user.created_at)}</div>
            </div>
          </section>

          {/* 菜单列表 */}
          <section className="card divide-y divide-line overflow-hidden">
            {menuItems.map((item) => {
              const inner = (
                <>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
                    <item.icon className="h-4.5 w-4.5" style={{ width: 18, height: 18 }} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{item.label}</span>
                    <span className="block text-xs text-ink-muted">{item.desc}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" />
                </>
              );
              return item.to ? (
                <Link key={item.label} to={item.to} className="flex items-center gap-3 px-4 py-3.5 hover:bg-page">
                  {inner}
                </Link>
              ) : (
                <button key={item.label} type="button" className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-page" onClick={item.onClick}>
                  {inner}
                </button>
              );
            })}
            <button
              type="button"
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-page"
              onClick={() => setLogoutOpen(true)}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-danger">
                <LogOut className="h-4.5 w-4.5" style={{ width: 18, height: 18 }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-danger">退出登录</span>
                <span className="block text-xs text-ink-muted">退出当前账号</span>
              </span>
            </button>
          </section>
        </div>

        {/* 桌面端订单快捷入口 */}
        <aside className="hidden md:block">
          <section className="card sticky top-24 p-4">
            <h2 className="mb-3 text-sm font-semibold">订单快捷入口</h2>
            <div className="space-y-2">
              {[
                { to: "/orders?status=pending_payment", icon: Wallet, label: "待支付", desc: "及时完成支付" },
                { to: "/orders?status=paid", icon: Package, label: "待发货", desc: "等待商家备货发货" },
                { to: "/orders?status=shipped", icon: Truck, label: "已发货", desc: "查看物流并确认收货" },
              ].map((q) => (
                <Link key={q.to} to={q.to} className="flex items-center gap-2.5 rounded-xl bg-page px-3 py-2.5 hover:bg-brand-soft">
                  <q.icon className="h-4 w-4 text-brand" />
                  <span className="flex-1">
                    <span className="block text-sm font-medium">{q.label}</span>
                    <span className="block text-[11px] text-ink-muted">{q.desc}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-ink-muted" />
                </Link>
              ))}
            </div>
          </section>
        </aside>
      </div>

      {/* 修改昵称 */}
      <Modal
        open={nickOpen}
        onClose={() => setNickOpen(false)}
        title="修改昵称"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setNickOpen(false)} disabled={nickSaving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void saveNickname()} disabled={nickSaving}>
              {nickSaving && <Spinner className="h-4 w-4" />}
              保存
            </button>
          </>
        }
      >
        <Field label="昵称" required error={nickError} hint="1–30 个字符">
          <input
            className="input"
            maxLength={30}
            value={nickname}
            onChange={(e) => {
              setNickname(e.target.value);
              setNickError(null);
            }}
          />
        </Field>
      </Modal>

      {/* 修改密码 */}
      <Modal
        open={pwdOpen}
        onClose={() => setPwdOpen(false)}
        title="修改密码"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setPwdOpen(false)} disabled={pwdSaving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void savePassword()} disabled={pwdSaving}>
              {pwdSaving && <Spinner className="h-4 w-4" />}
              确认修改
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {pwdErrors.form && <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{pwdErrors.form}</div>}
          <Field label="旧密码" required error={pwdErrors.old_password}>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              maxLength={64}
              value={oldPwd}
              onChange={(e) => setOldPwd(e.target.value)}
            />
          </Field>
          <Field label="新密码" required error={pwdErrors.new_password} hint="8–32 位，需同时包含字母和数字">
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              maxLength={32}
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
            />
          </Field>
          <Field label="确认新密码" required error={pwdErrors.confirm}>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              maxLength={32}
              value={confirmPwd}
              onChange={(e) => setConfirmPwd(e.target.value)}
            />
          </Field>
          <p className="text-xs text-ink-muted">修改成功后需要重新登录。</p>
        </div>
      </Modal>

      <ConfirmDialog
        open={logoutOpen}
        title="退出登录"
        description="确定要退出当前账号吗？"
        confirmText="退出登录"
        danger
        onCancel={() => setLogoutOpen(false)}
        onConfirm={confirmLogout}
      />
    </div>
  );
}
