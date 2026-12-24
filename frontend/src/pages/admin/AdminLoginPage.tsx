import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Checkbox, Form, Input } from "antd";
import { LockOutlined, UserOutlined } from "@ant-design/icons";
import { ApiError } from "@/api/http";
import { adminAuthApi } from "@/api/adminAuth";
import { AdminRoot, adminMsg } from "@/app/admin";
import { fieldErrorsFromDetails, safeRedirect } from "@/lib/validation";
import { useAdminAuthStore } from "@/stores/adminAuth";

const DEMO = {
  admin: { username: "admin", password: "Admin@123456" },
  operator: { username: "operator", password: "Operator@123456" },
};

function AdminLoginInner() {
  const [sp] = useSearchParams();
  const redirect = safeRedirect(sp.get("redirect"), "/admin/dashboard");
  const navigate = useNavigate();
  const admin = useAdminAuthStore((s) => s.admin);
  const setAuth = useAdminAuthStore((s) => s.setAuth);
  const [form] = Form.useForm<{ username: string; password: string }>();

  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  if (admin) return <Navigate to={redirect} replace />;

  const fillDemo = (role: "admin" | "operator") => {
    form.setFieldsValue(DEMO[role]);
    setErrors({});
    setFormError(null);
  };

  const submit = async (values: { username: string; password: string }) => {
    if (loading) return;
    setErrors({});
    setFormError(null);
    setLoading(true);
    try {
      const pair = await adminAuthApi.login({
        username: values.username.trim(),
        password: values.password,
      });
      setAuth(pair);
      adminMsg.success(`登录成功，欢迎回来 ${pair.admin.display_name}`);
      navigate(redirect, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "AUTH_INVALID_CREDENTIALS") {
          setFormError("用户名或密码错误");
          adminMsg.error("用户名或密码错误");
        } else if (err.code === "ACCOUNT_DISABLED") {
          setFormError("账号已被禁用，请联系超级管理员");
          adminMsg.error("账号已被禁用，请联系超级管理员");
        } else if (err.code === "RATE_LIMITED") {
          setFormError("连续失败次数过多，请 10 分钟后再试");
          adminMsg.error("连续失败次数过多，请 10 分钟后再试");
        } else {
          const details = fieldErrorsFromDetails(err.details);
          if (Object.keys(details).length > 0) {
            setErrors(details);
          } else {
            setFormError(err.message || "登录失败，请稍后重试");
            adminMsg.error(err.message || "登录失败，请稍后重试");
          }
        }
      } else {
        setFormError("登录失败，请稍后重试");
        adminMsg.error("登录失败，请稍后重试");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="adm-login">
      <div className="adm-login-left">
        <div className="adm-login-deco d1" aria-hidden="true" />
        <div className="adm-login-deco d2" aria-hidden="true" />
        <div className="adm-login-deco d3" aria-hidden="true" />
        <div className="adm-login-brand">
          <span className="adm-logo-mark">次</span>
          <span>次元小铺 · 管理后台</span>
        </div>
        <div className="adm-login-main">
          <h1>
            把每一件周边
            <br />
            送到喜欢它的人手里
          </h1>
          <p>
            面向校园与二次元爱好者的周边商城后台：管理分类、商品与预售截单，处理订单发货与退款审核，查看经营数据。
          </p>
          <div className="adm-login-feats">
            <span>数据看板</span>
            <span>分类管理</span>
            <span>商品与 SKU</span>
            <span>订单履约</span>
            <span>用户管理</span>
            <span>首页轮播</span>
          </div>
        </div>
        <div className="adm-login-foot">
          课程设计演示后台 · 全部商品、社团与订单均为虚构示例
          <br />
          不接入真实支付与物流 · 图片为程序生成的占位图
        </div>
      </div>

      <div className="adm-login-right">
        <div className="adm-login-box">
          <h2>管理员登录</h2>
          <p className="lb-sub">后台账号与前台用户账号隔离，前台令牌不可访问后台接口</p>

          {formError && (
            <div
              role="alert"
              style={{
                marginBottom: 14,
                padding: "8px 12px",
                borderRadius: 6,
                background: "#fff2f0",
                border: "1px solid #ffccc7",
                color: "#cf1322",
                fontSize: 13,
              }}
            >
              {formError}
            </div>
          )}

          <Form
            form={form}
            layout="vertical"
            requiredMark={false}
            onFinish={(values) => void submit(values)}
            autoComplete="off"
          >
            <Form.Item
              label="用户名"
              name="username"
              validateStatus={errors.username ? "error" : undefined}
              help={errors.username}
              rules={[
                { required: true, whitespace: true, message: "请输入用户名" },
                { max: 32, message: "用户名最长 32 位" },
              ]}
            >
              <Input
                size="large"
                prefix={<UserOutlined style={{ color: "rgba(0,0,0,.35)" }} />}
                placeholder="请输入用户名"
                autoComplete="username"
              />
            </Form.Item>
            <Form.Item
              label="密码"
              name="password"
              validateStatus={errors.password ? "error" : undefined}
              help={errors.password}
              rules={[{ required: true, message: "请输入密码" }]}
            >
              <Input.Password
                size="large"
                prefix={<LockOutlined style={{ color: "rgba(0,0,0,.35)" }} />}
                placeholder="请输入密码"
                autoComplete="current-password"
              />
            </Form.Item>

            <div className="adm-login-row">
              <Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)}>
                记住登录状态
              </Checkbox>
              <span>连续失败 5 次锁定 10 分钟</span>
            </div>

            <Button type="primary" size="large" htmlType="submit" block loading={loading}>
              登 录
            </Button>
          </Form>

          <div className="adm-login-tip">
            演示环境账号：
            <br />
            <b>admin / Admin@123456</b>（超级管理员）
            <button type="button" onClick={() => fillDemo("admin")}>
              填入超管
            </button>
            <br />
            <b>operator / Operator@123456</b>（运营）
            <button type="button" onClick={() => fillDemo("operator")}>
              填入运营
            </button>
          </div>

          <div className="adm-login-back">
            <Link to="/">← 返回商城前台</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdminLoginPage() {
  return (
    <AdminRoot>
      <AdminLoginInner />
    </AdminRoot>
  );
}
