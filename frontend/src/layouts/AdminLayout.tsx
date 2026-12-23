import { useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  FileClock,
  FileText,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Megaphone,
  Package,
  ReceiptText,
  Settings,
  ShieldCheck,
  Tags,
  Ticket,
  Users,
  Wallet,
} from "lucide-react";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { adminAuthApi } from "@/api/adminAuth";
import { ConfirmDialog, Field, Modal, Spinner } from "@/components/ui";
import { checkPassword, fieldErrorsFromDetails } from "@/lib/validation";
import { ROLE_LABEL } from "@/lib/constants";
import { useAdminAuthStore } from "@/stores/adminAuth";
import { toast } from "@/stores/toast";

interface MenuItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  superOnly?: boolean;
}
interface MenuGroup {
  title?: string;
  items: MenuItem[];
}

const GROUPS: MenuGroup[] = [
  { items: [{ to: "/admin/dashboard", label: "仪表盘", icon: LayoutDashboard }] },
  {
    title: "商品中心",
    items: [
      { to: "/admin/products", label: "商品", icon: Package },
      { to: "/admin/categories", label: "分类", icon: LayoutGrid },
      { to: "/admin/ips", label: "IP 与角色", icon: Ticket },
      { to: "/admin/tags", label: "标签", icon: Tags },
    ],
  },
  {
    title: "交易",
    items: [
      { to: "/admin/orders", label: "订单", icon: ReceiptText },
      { to: "/admin/inventory", label: "库存流水", icon: Wallet },
    ],
  },
  { title: "用户", items: [{ to: "/admin/customers", label: "用户管理", icon: Users }] },
  {
    title: "运营",
    items: [
      { to: "/admin/banners", label: "轮播图", icon: ImageIcon },
      { to: "/admin/announcements", label: "公告", icon: Megaphone },
      { to: "/admin/settings", label: "站点设置", icon: Settings },
    ],
  },
  {
    title: "系统",
    items: [
      { to: "/admin/accounts", label: "管理员账号", icon: ShieldCheck, superOnly: true },
      { to: "/admin/audit-logs", label: "操作日志", icon: FileClock, superOnly: true },
    ],
  },
];

function pageTitle(pathname: string): string {
  if (pathname === "/admin/dashboard") return "仪表盘";
  if (pathname === "/admin/products/new") return "新建商品";
  if (/^\/admin\/products\/[^/]+\/edit$/.test(pathname)) return "编辑商品";
  if (pathname.startsWith("/admin/products")) return "商品列表";
  if (pathname.startsWith("/admin/categories")) return "分类管理";
  if (pathname.startsWith("/admin/ips")) return "IP 与角色管理";
  if (pathname.startsWith("/admin/tags")) return "标签管理";
  if (/^\/admin\/orders\/[^/]+$/.test(pathname)) return "订单详情";
  if (pathname.startsWith("/admin/orders")) return "订单列表";
  if (pathname.startsWith("/admin/inventory")) return "库存流水";
  if (pathname.startsWith("/admin/customers")) return "用户管理";
  if (pathname.startsWith("/admin/banners")) return "轮播图管理";
  if (pathname.startsWith("/admin/announcements")) return "公告管理";
  if (pathname.startsWith("/admin/settings")) return "站点设置";
  if (pathname.startsWith("/admin/accounts")) return "管理员账号";
  if (pathname.startsWith("/admin/audit-logs")) return "操作日志";
  return "管理后台";
}

export function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const logout = useAdminAuthStore((s) => s.logout);

  const [pwdOpen, setPwdOpen] = useState(false);
  const [oldPwd, setOldPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);

  const changePassword = async () => {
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
    setErrors(fe);
    if (Object.keys(fe).length > 0) return;
    setSaving(true);
    try {
      await adminAuthApi.changePassword({ old_password: oldPwd, new_password: newPwd });
      setPwdOpen(false);
      logout();
      queryClient.clear();
      toast.success("密码已修改，请重新登录");
      navigate("/admin/login", { replace: true });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "AUTH_INVALID_CREDENTIALS") setErrors({ old_password: "旧密码不正确" });
        else if (e.code === "ACCOUNT_DISABLED") {
          logout();
          navigate("/admin/login", { replace: true });
        } else {
          const details = fieldErrorsFromDetails(e.details);
          if (Object.keys(details).length > 0) setErrors(details);
          else setErrors({ form: e.message });
        }
      } else {
        setErrors({ form: "修改失败，请稍后重试" });
      }
    } finally {
      setSaving(false);
    }
  };

  const confirmLogout = () => {
    setLogoutOpen(false);
    logout();
    queryClient.clear();
    toast.success("已退出登录");
    navigate("/admin/login", { replace: true });
  };

  const isActive = (to: string) =>
    to === "/admin/dashboard"
      ? location.pathname === "/admin/dashboard" || location.pathname === "/admin"
      : location.pathname === to || location.pathname.startsWith(`${to}/`);

  // 有效管理员信息可在进入时刷新（保持显示名、角色最新）
  // 这里不主动发请求，避免影响首屏；由 store 持久化数据渲染。

  return (
    <div className="min-h-screen min-w-[1200px] bg-[#F7F5F9]">
      {/* 侧边栏 */}
      <aside className="fixed inset-y-0 left-0 z-30 flex w-[220px] flex-col border-r border-line bg-white">
        <div className="flex h-16 items-center gap-2 border-b border-line px-5">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-brand to-accent text-sm font-bold text-white">
            次
          </span>
          <div className="leading-tight">
            <div className="text-sm font-bold">次元小铺</div>
            <div className="text-[11px] text-ink-muted">管理后台</div>
          </div>
        </div>
        <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
          {GROUPS.map((group, gi) => {
            const items = group.items.filter((it) => !it.superOnly || admin?.role === "super_admin");
            if (items.length === 0) return null;
            return (
              <div key={group.title ?? gi}>
                {group.title && <div className="mb-1.5 px-3 text-[11px] font-medium tracking-wide text-ink-muted/80">{group.title}</div>}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const active = isActive(item.to);
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        className={clsx(
                          "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition",
                          active ? "bg-brand-soft font-semibold text-brand" : "text-ink hover:bg-page",
                        )}
                      >
                        <item.icon className="h-4 w-4 shrink-0" />
                        {item.label}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
        <div className="border-t border-line p-3">
          <Link
            to="/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-ink-muted hover:bg-page hover:text-brand"
          >
            <FileText className="h-3.5 w-3.5" />
            查看商城前台 ↗
          </Link>
        </div>
      </aside>

      {/* 主区域 */}
      <div className="ml-[220px]">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-line bg-white/95 px-6 backdrop-blur">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-ink-muted">后台</span>
            <span className="text-ink-muted">/</span>
            <span className="font-semibold text-ink">{pageTitle(location.pathname)}</span>
          </div>
          {admin && (
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
                  {admin.display_name.slice(0, 1).toUpperCase()}
                </span>
                <div className="leading-tight">
                  <div className="text-sm font-medium">{admin.display_name}</div>
                  <div className="text-[11px] text-ink-muted">{admin.username}</div>
                </div>
                <span
                  className={clsx(
                    "chip ml-1",
                    admin.role === "super_admin" ? "bg-accent/10 text-accent" : "bg-emerald-50 text-emerald-700",
                  )}
                >
                  {ROLE_LABEL[admin.role]}
                </span>
              </div>
              <button
                type="button"
                className="btn-ghost min-h-[34px] border border-line px-3 text-xs"
                onClick={() => {
                  setOldPwd("");
                  setNewPwd("");
                  setConfirmPwd("");
                  setErrors({});
                  setPwdOpen(true);
                }}
              >
                <KeyRound className="h-3.5 w-3.5" />
                修改密码
              </button>
              <button
                type="button"
                className="btn-ghost min-h-[34px] border border-line px-3 text-xs text-ink-muted hover:text-danger"
                onClick={() => setLogoutOpen(true)}
              >
                <LogOut className="h-3.5 w-3.5" />
                退出
              </button>
            </div>
          )}
        </header>
        <main className="p-6">
          <Outlet />
        </main>
      </div>

      {/* 修改密码弹层 */}
      <Modal
        open={pwdOpen}
        onClose={() => setPwdOpen(false)}
        title="修改密码"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-ghost border border-line" onClick={() => setPwdOpen(false)} disabled={saving}>
              取消
            </button>
            <button type="button" className="btn-primary" onClick={() => void changePassword()} disabled={saving}>
              {saving && <Spinner className="h-4 w-4" />}
              确认修改
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {errors.form && <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{errors.form}</div>}
          <Field label="旧密码" required error={errors.old_password}>
            <input className="input" type="password" autoComplete="current-password" maxLength={64} value={oldPwd} onChange={(e) => setOldPwd(e.target.value)} />
          </Field>
          <Field label="新密码" required error={errors.new_password} hint="8–32 位，需同时包含字母和数字">
            <input className="input" type="password" autoComplete="new-password" maxLength={32} value={newPwd} onChange={(e) => setNewPwd(e.target.value)} />
          </Field>
          <Field label="确认新密码" required error={errors.confirm}>
            <input className="input" type="password" autoComplete="new-password" maxLength={32} value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} />
          </Field>
          <p className="text-xs text-ink-muted">修改成功后当前登录会失效，需要重新登录。</p>
        </div>
      </Modal>

      <ConfirmDialog
        open={logoutOpen}
        title="退出登录"
        description="确定退出后台管理吗？"
        confirmText="退出登录"
        danger
        onCancel={() => setLogoutOpen(false)}
        onConfirm={confirmLogout}
      />
    </div>
  );
}
