import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff, Lock, User as UserIcon } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminAuthApi } from "@/api/adminAuth";
import { Field, Spinner } from "@/components/ui";
import { fieldErrorsFromDetails, safeRedirect } from "@/lib/validation";
import { useAdminAuthStore } from "@/stores/adminAuth";
import { toast } from "@/stores/toast";

export function AdminLoginPage() {
  const [sp] = useSearchParams();
  const redirect = safeRedirect(sp.get("redirect"), "/admin/dashboard");
  const navigate = useNavigate();
  const admin = useAdminAuthStore((s) => s.admin);
  const setAuth = useAdminAuthStore((s) => s.setAuth);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (admin) return <Navigate to={redirect} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const fe: Record<string, string> = {};
    if (!username.trim()) fe.username = "请输入用户名";
    if (!password) fe.password = "请输入密码";
    setErrors(fe);
    setFormError(null);
    if (Object.keys(fe).length > 0) return;
    setLoading(true);
    try {
      const pair = await adminAuthApi.login({ username: username.trim(), password });
      setAuth(pair);
      toast.success("登录成功");
      navigate(redirect, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "AUTH_INVALID_CREDENTIALS") setFormError("用户名或密码错误");
        else if (err.code === "ACCOUNT_DISABLED") setFormError("账号已被禁用，请联系超级管理员");
        else if (err.code === "RATE_LIMITED") setFormError("尝试次数过多，请 10 分钟后再试");
        else {
          const details = fieldErrorsFromDetails(err.details);
          if (Object.keys(details).length > 0) setErrors(details);
          else setFormError(err.message);
        }
      } else {
        setFormError("登录失败，请稍后重试");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#fff0f5] via-[#fff9fb] to-[#f0eeff] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-5 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand to-accent text-xl font-bold text-white">
            次
          </div>
          <h1 className="mt-3 text-xl font-bold">次元小铺 · 管理后台</h1>
          <p className="mt-1 text-sm text-ink-muted">请使用管理员账号登录</p>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-6" noValidate>
          {formError && (
            <div className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700" role="alert">
              {formError}
            </div>
          )}
          <Field label="用户名" error={errors.username}>
            <div className="relative">
              <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                className="input pl-9"
                autoComplete="username"
                placeholder="管理员用户名"
                maxLength={32}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
          </Field>
          <Field label="密码" error={errors.password}>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                className="input pl-9 pr-10"
                type={showPwd ? "text" : "password"}
                autoComplete="current-password"
                placeholder="请输入密码"
                maxLength={64}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-ink-muted hover:bg-page"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? "隐藏密码" : "显示密码"}
              >
                {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </Field>
          <button type="submit" className="btn-primary min-h-[46px] w-full text-base" disabled={loading}>
            {loading && <Spinner className="h-4 w-4" />}
            登录
          </button>
          <p className="text-center text-xs text-ink-muted">忘记密码请联系超级管理员重置</p>
        </form>
        <div className="mt-4 text-center">
          <Link to="/" className="text-sm text-ink-muted hover:text-brand">
            ← 返回商城前台
          </Link>
        </div>
      </div>
    </div>
  );
}
