import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { ApiError } from "@/api/http";
import { authApi } from "@/api/auth";
import { Field, Spinner } from "@/components/ui";
import { mergeGuestCart } from "@/lib/afterLogin";
import { checkPassword, EMAIL_RE, fieldErrorsFromDetails, safeRedirect } from "@/lib/validation";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

export function RegisterPage() {
  const [sp] = useSearchParams();
  const redirect = safeRedirect(sp.get("redirect"), "/");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const setAuth = useAuthStore((s) => s.setAuth);

  const [email, setEmail] = useState("");
  const [nickname, setNickname] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateEmail, setDuplicateEmail] = useState(false);
  const [loading, setLoading] = useState(false);

  const pwdChecks = useMemo(
    () => [
      { label: "8–32 位字符", ok: password.length >= 8 && password.length <= 32 },
      { label: "同时包含字母和数字", ok: /[A-Za-z]/.test(password) && /\d/.test(password) },
    ],
    [password],
  );

  if (user) return <Navigate to={redirect} replace />;

  const redirectQuery = sp.get("redirect") ? `?redirect=${encodeURIComponent(redirect)}` : "";
  const pwdError = checkPassword(password);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const fe: Record<string, string> = {};
    if (!email.trim()) fe.email = "请输入邮箱";
    else if (!EMAIL_RE.test(email.trim())) fe.email = "邮箱格式不正确";
    if (nickname.trim().length > 30) fe.nickname = "昵称最多 30 个字符";
    if (!password) fe.password = "请设置密码";
    else if (pwdError) fe.password = pwdError;
    if (!confirm) fe.confirm = "请再次输入密码";
    else if (confirm !== password) fe.confirm = "两次输入的密码不一致";
    setErrors(fe);
    setFormError(null);
    setDuplicateEmail(false);
    if (Object.keys(fe).length > 0) return;
    setLoading(true);
    try {
      const pair = await authApi.register({
        email: email.trim(),
        password,
        nickname: nickname.trim() || undefined,
      });
      setAuth(pair);
      toast.success("注册成功，已自动登录");
      await mergeGuestCart(queryClient);
      navigate(redirect, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "EMAIL_ALREADY_REGISTERED") {
          setFormError("该邮箱已注册，请直接登录");
          setDuplicateEmail(true);
        } else if (err.code === "RATE_LIMITED") {
          setFormError("尝试次数过多，请 10 分钟后再试");
        } else {
          const details = fieldErrorsFromDetails(err.details);
          if (Object.keys(details).length > 0) setErrors(details);
          else setFormError(err.message);
        }
      } else {
        setFormError("注册失败，请稍后重试");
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
        <h1 className="mt-3 text-xl font-bold">创建账号</h1>
        <p className="mt-1 text-sm text-ink-muted">注册后即可同步购物车并下单</p>
      </div>

      <form onSubmit={submit} className="card space-y-4 p-5" noValidate>
        {formError && (
          <div className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700" role="alert">
            {formError}
            {duplicateEmail && (
              <Link to={`/login${redirectQuery}`} className="ml-2 font-semibold underline">
                去登录
              </Link>
            )}
          </div>
        )}
        <Field label="邮箱" required error={errors.email}>
          <input
            className="input"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field label="昵称" error={errors.nickname} hint="选填，默认取邮箱 @ 前部分；最多 30 个字符">
          <input
            className="input"
            placeholder="怎么称呼你"
            maxLength={30}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
          />
        </Field>
        <Field label="密码" required error={errors.password}>
          <div className="relative">
            <input
              className="input pr-10"
              type={showPwd ? "text" : "password"}
              autoComplete="new-password"
              placeholder="请设置密码"
              maxLength={32}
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
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
            {pwdChecks.map((c) => (
              <span key={c.label} className={`inline-flex items-center gap-1 text-xs ${c.ok ? "text-success" : "text-ink-muted"}`}>
                {c.ok ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                {c.label}
              </span>
            ))}
          </div>
        </Field>
        <Field label="确认密码" required error={errors.confirm}>
          <input
            className="input"
            type={showPwd ? "text" : "password"}
            autoComplete="new-password"
            placeholder="再次输入密码"
            maxLength={32}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        <button type="submit" className="btn-primary min-h-[46px] w-full text-base" disabled={loading}>
          {loading && <Spinner className="h-4 w-4" />}
          注册并登录
        </button>
        <div className="text-center text-sm text-ink-muted">
          已有账号？
          <Link to={`/login${redirectQuery}`} className="ml-1 font-medium text-brand hover:underline">
            去登录
          </Link>
        </div>
      </form>
    </div>
  );
}
