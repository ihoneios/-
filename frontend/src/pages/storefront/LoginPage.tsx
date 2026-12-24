import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { authApi } from "@/api/auth";
import { Spinner } from "@/components/ui";
import { mergeGuestCart } from "@/lib/afterLogin";
import { EMAIL_RE, fieldErrorsFromDetails, safeRedirect } from "@/lib/validation";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const setAuth = useAuthStore((s) => s.setAuth);
  const redirect = safeRedirect(searchParams.get("redirect"), "/account");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [loading, setLoading] = useState(false);

  const switchToRegister = () => {
    const raw = searchParams.get("redirect");
    navigate(`/register${raw ? `?redirect=${encodeURIComponent(raw)}` : ""}`);
  };

  const validate = (): boolean => {
    const e: { email?: string; password?: string } = {};
    const em = email.trim().toLowerCase();
    if (!em) e.email = "请输入邮箱地址";
    else if (!EMAIL_RE.test(em)) e.email = "请输入合法的邮箱地址";
    if (!password) e.password = "请输入密码";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (loading) return;
    if (!validate()) return;
    setLoading(true);
    try {
      const pair = await authApi.login({ email: email.trim().toLowerCase(), password });
      setAuth(pair);
      toast.success(`登录成功，欢迎回来 ${pair.user.nickname}`);
      await mergeGuestCart(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      void queryClient.invalidateQueries({ queryKey: ["favorites"] });
      void queryClient.invalidateQueries({ queryKey: ["favorite-ids"] });
      navigate(redirect, { replace: true });
    } catch (e) {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === "AUTH_INVALID_CREDENTIALS") {
        setErrors({ password: err.message || "邮箱或密码错误" });
      } else if (err?.code === "ACCOUNT_DISABLED") {
        setErrors({ email: err.message || "账号已被禁用，请联系管理员" });
      } else if (err?.code === "RATE_LIMITED") {
        toast.error(err.message || "尝试次数过多，请稍后再试");
      } else if (err?.code === "VALIDATION_ERROR") {
        const fe = fieldErrorsFromDetails(err.details);
        setErrors({ email: fe.email, password: fe.password });
      } else {
        toast.error(err?.message || "登录失败，请稍后重试");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="sf sf-auth">
      <div className="auth-wrap">
        <div className="auth-art">
          <div className="shape s1" />
          <div className="shape s2" />
          <div className="shape s3" />
          <div className="logo" style={{ color: "#fff" }}>
            <span
              className="logo-mark"
              style={{ background: "rgba(255,255,255,.22)", boxShadow: "none" }}
            >
              次
            </span>
            次元小铺
          </div>
          <div className="quote">
            <h2>
              把喜欢的周边
              <br />
              一件件带回家
            </h2>
            <p>现货直达、预售透明。登录后可同步购物车、收藏喜欢的商品，并随时查看订单与物流。</p>
          </div>
          <div className="chips">
            <span>5 个一级分类</span>
            <span>全款预售</span>
            <span>模拟支付</span>
            <span>占位图演示</span>
          </div>
        </div>

        <div className="auth-card">
          <h1>欢迎回来</h1>
          <div className="lead">使用邮箱与密码登录，继续你的周边之旅</div>

          <form onSubmit={(e) => void submit(e)} noValidate>
            <div className={clsx("form-row", errors.email && "has-err")}>
              <label htmlFor="loginEmail">邮箱</label>
              <input
                className={clsx("ipt", errors.email && "err")}
                id="loginEmail"
                type="email"
                placeholder="name@example.com"
                autoComplete="email"
                maxLength={254}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                }}
              />
              <div className="err-msg">{errors.email}</div>
            </div>

            <div className={clsx("form-row", errors.password && "has-err")}>
              <label htmlFor="loginPwd">密码</label>
              <input
                className={clsx("ipt", errors.password && "err")}
                id="loginPwd"
                type="password"
                placeholder="请输入密码"
                autoComplete="current-password"
                maxLength={64}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                }}
              />
              <div className="err-msg">{errors.password}</div>
            </div>

            <div className="auth-extra">
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--ink2)", cursor: "pointer" }}>
                <input type="checkbox" style={{ accentColor: "var(--brand)" }} defaultChecked /> 记住登录状态
              </label>
              <button
                type="button"
                className="link-more"
                onClick={() => toast.info("演示站不提供找回密码，请联系站点静态客服")}
              >
                忘记密码？
              </button>
            </div>

            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={loading}>
              {loading ? <Spinner className="h-5 w-5" /> : null}
              {loading ? "登录中…" : "登 录"}
            </button>
          </form>

          <div className="demo-hint">
            <span>演示账号：demo@example.com / Demo@123456</span>
            <button
              type="button"
              onClick={() => {
                setEmail("demo@example.com");
                setPassword("Demo@123456");
                setErrors({});
              }}
            >
              一键填入
            </button>
          </div>

          <div className="auth-switch">
            还没有账号？
            <button type="button" onClick={switchToRegister}>
              立即注册
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
