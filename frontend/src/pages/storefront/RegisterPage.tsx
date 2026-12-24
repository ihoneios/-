import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ApiError } from "@/api/http";
import { authApi } from "@/api/auth";
import { Spinner } from "@/components/ui";
import { mergeGuestCart } from "@/lib/afterLogin";
import { checkPassword, EMAIL_RE, fieldErrorsFromDetails, safeRedirect } from "@/lib/validation";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

interface Errors {
  nickname?: string;
  email?: string;
  password?: string;
  password2?: string;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const setAuth = useAuthStore((s) => s.setAuth);
  const redirect = safeRedirect(searchParams.get("redirect"), "/account");

  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [loading, setLoading] = useState(false);

  const switchToLogin = () => {
    const raw = searchParams.get("redirect");
    navigate(`/login${raw ? `?redirect=${encodeURIComponent(raw)}` : ""}`);
  };

  const validate = (): boolean => {
    const e: Errors = {};
    const nick = nickname.trim();
    if (nick.length > 30) e.nickname = "昵称最长 30 字";
    const em = email.trim().toLowerCase();
    if (!em) e.email = "请输入邮箱地址";
    else if (!EMAIL_RE.test(em)) e.email = "请输入合法的邮箱地址";
    if (!password) e.password = "请输入密码";
    else {
      const pwdErr = checkPassword(password);
      if (pwdErr) e.password = pwdErr;
    }
    if (!password2) e.password2 = "请再次输入密码";
    else if (password2 !== password) e.password2 = "两次输入的密码不一致";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (loading) return;
    if (!validate()) return;
    setLoading(true);
    try {
      const nick = nickname.trim();
      const pair = await authApi.register({
        email: email.trim().toLowerCase(),
        password,
        ...(nick ? { nickname: nick } : {}),
      });
      setAuth(pair);
      toast.success(`注册成功，欢迎 ${pair.user.nickname}`);
      await mergeGuestCart(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["cart"] });
      void queryClient.invalidateQueries({ queryKey: ["favorites"] });
      void queryClient.invalidateQueries({ queryKey: ["favorite-ids"] });
      navigate(redirect, { replace: true });
    } catch (e) {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === "EMAIL_ALREADY_REGISTERED") {
        setErrors({ email: "该邮箱已注册，请直接登录" });
      } else if (err?.code === "VALIDATION_ERROR") {
        const fe = fieldErrorsFromDetails(err.details);
        setErrors({
          nickname: fe.nickname,
          email: fe.email,
          password: fe.password ?? fe.new_password,
        });
      } else if (err?.code === "RATE_LIMITED") {
        toast.error(err.message || "操作过于频繁，请稍后再试");
      } else {
        toast.error(err?.message || "注册失败，请稍后重试");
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
          <h1>创建新账号</h1>
          <div className="lead">注册后自动登录，本地游客购物车将自动合并</div>

          <form onSubmit={(e) => void submit(e)} noValidate>
            <div className={clsx("form-row", errors.nickname && "has-err")}>
              <label htmlFor="regNick">昵称（选填）</label>
              <input
                className={clsx("ipt", errors.nickname && "err")}
                id="regNick"
                maxLength={30}
                placeholder="默认取邮箱 @ 前部分，最长 30 字"
                autoComplete="nickname"
                value={nickname}
                onChange={(e) => {
                  setNickname(e.target.value);
                  if (errors.nickname) setErrors((prev) => ({ ...prev, nickname: undefined }));
                }}
              />
              <div className="err-msg">{errors.nickname}</div>
            </div>

            <div className={clsx("form-row", errors.email && "has-err")}>
              <label htmlFor="regEmail">邮箱</label>
              <input
                className={clsx("ipt", errors.email && "err")}
                id="regEmail"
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
              <label htmlFor="regPwd">密码</label>
              <input
                className={clsx("ipt", errors.password && "err")}
                id="regPwd"
                type="password"
                placeholder="8–32 位，需同时包含字母和数字"
                autoComplete="new-password"
                maxLength={64}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                }}
              />
              <div className="err-msg">{errors.password}</div>
            </div>

            <div className={clsx("form-row", errors.password2 && "has-err")}>
              <label htmlFor="regPwd2">确认密码</label>
              <input
                className={clsx("ipt", errors.password2 && "err")}
                id="regPwd2"
                type="password"
                placeholder="再次输入密码"
                autoComplete="new-password"
                maxLength={64}
                value={password2}
                onChange={(e) => {
                  setPassword2(e.target.value);
                  if (errors.password2) setErrors((prev) => ({ ...prev, password2: undefined }));
                }}
              />
              <div className="err-msg">{errors.password2}</div>
            </div>

            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={loading}>
              {loading ? <Spinner className="h-5 w-5" /> : null}
              {loading ? "注册中…" : "注册并登录"}
            </button>
          </form>

          <div className="auth-switch">
            已有账号？
            <button type="button" onClick={switchToLogin}>
              去登录
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
