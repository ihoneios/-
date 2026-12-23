import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Lock, Mail } from "lucide-react";
import { ApiError } from "@/api/http";
import { authApi } from "@/api/auth";
import { Field, Spinner } from "@/components/ui";
import { mergeGuestCart } from "@/lib/afterLogin";
import { EMAIL_RE, fieldErrorsFromDetails, safeRedirect } from "@/lib/validation";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

export function LoginPage() {
  const [sp] = useSearchParams();
  const redirect = safeRedirect(sp.get("redirect"), "/");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const setAuth = useAuthStore((s) => s.setAuth);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (user) return <Navigate to={redirect} replace />;

  const redirectQuery = sp.get("redirect") ? `?redirect=${encodeURIComponent(redirect)}` : "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const fe: Record<string, string> = {};
    if (!email.trim()) fe.email = "请输入邮箱";
    else if (!EMAIL_RE.test(email.trim())) fe.email = "邮箱格式不正确";
    if (!password) fe.password = "请输入密码";
    setErrors(fe);
    setFormError(null);
    if (Object.keys(fe).length > 0) return;
    setLoading(true);
    try {
      const pair = await authApi.login({ email: email.trim(), password });
      setAuth(pair);
      toast.success("登录成功");
      await mergeGuestCart(queryClient);
      navigate(redirect, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "AUTH_INVALID_CREDENTIALS") setFormError("邮箱或密码错误");
        else if (err.code === "ACCOUNT_DISABLED") setFormError("账号已被禁用，请联系客服");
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
    <div className="mx-auto flex max-w-md flex-col px-4 py-8 sm:py-12">
      <div className="mb-5 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand to-accent text-xl font-bold text-white">
          次
        </div>
        <h1 className="mt-3 text-xl font-bold">欢迎回来</h1>
        <p className="mt-1 text-sm text-ink-muted">登录后同步购物车、查看订单</p>
      </div>

      <form onSubmit={submit} className="card space-y-4 p-5" noValidate>
        {formError && (
          <div className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700" role="alert">
            {formError}
          </div>
        )}
        <Field label="邮箱" error={errors.email}>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              className="input pl-9"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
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
        <div className="text-center text-sm text-ink-muted">
          还没有账号？
          <Link to={`/register${redirectQuery}`} className="ml-1 font-medium text-brand hover:underline">
            去注册
          </Link>
        </div>
      </form>

      <div className="mt-4 flex justify-center">
        <Link to="/admin/login" className="text-xs text-ink-muted hover:text-brand">
          管理员登录 →
        </Link>
      </div>
    </div>
  );
}
