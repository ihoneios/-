import { useEffect, useMemo, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { App as AntdApp, Button, Form, Input, Layout, Menu, Modal, type MenuProps } from "antd";
import {
  AppstoreOutlined,
  AuditOutlined,
  DashboardOutlined,
  FileTextOutlined,
  KeyOutlined,
  LogoutOutlined,
  PictureOutlined,
  SettingOutlined,
  ShopOutlined,
  ShoppingOutlined,
  TeamOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import { ApiError } from "@/api/http";
import { adminAuthApi } from "@/api/adminAuth";
import { AdminRoot, adminMsg } from "@/app/admin";
import { checkPassword, fieldErrorsFromDetails } from "@/lib/validation";
import { ROLE_LABEL } from "@/lib/constants";
import { useAdminAuthStore } from "@/stores/adminAuth";

const { Header, Sider, Content } = Layout;

interface Crumb {
  path: string;
  label: string;
}

function crumbsOf(pathname: string): Crumb[] {
  const home = { path: "/admin/dashboard", label: "首页" };
  if (pathname === "/admin/dashboard" || pathname === "/admin")
    return [home, { path: pathname, label: "数据看板" }];
  if (pathname.startsWith("/admin/categories")) return [home, { path: pathname, label: "分类管理" }];
  if (pathname === "/admin/products/new")
    return [
      home,
      { path: "/admin/products", label: "商品管理" },
      { path: pathname, label: "新建商品" },
    ];
  if (/^\/admin\/products\/[^/]+\/edit$/.test(pathname))
    return [
      home,
      { path: "/admin/products", label: "商品管理" },
      { path: pathname, label: "编辑商品" },
    ];
  if (pathname.startsWith("/admin/products"))
    return [home, { path: pathname, label: "商品列表" }];
  if (/^\/admin\/orders\/[^/]+$/.test(pathname))
    return [home, { path: "/admin/orders", label: "订单管理" }, { path: pathname, label: "订单详情" }];
  if (pathname.startsWith("/admin/orders")) return [home, { path: pathname, label: "订单列表" }];
  if (pathname.startsWith("/admin/customers")) return [home, { path: pathname, label: "用户管理" }];
  if (pathname.startsWith("/admin/banners")) return [home, { path: pathname, label: "首页轮播管理" }];
  if (pathname.startsWith("/admin/inventory")) return [home, { path: pathname, label: "库存流水" }];
  if (pathname.startsWith("/admin/announcements")) return [home, { path: pathname, label: "公告管理" }];
  if (pathname.startsWith("/admin/settings")) return [home, { path: pathname, label: "站点设置" }];
  if (pathname.startsWith("/admin/accounts")) return [home, { path: pathname, label: "管理员账号" }];
  if (pathname.startsWith("/admin/audit-logs")) return [home, { path: pathname, label: "操作日志" }];
  return [home];
}

function selectedKeyOf(pathname: string): string {
  if (pathname.startsWith("/admin/products")) return "/admin/products";
  if (pathname.startsWith("/admin/orders")) return "/admin/orders";
  if (pathname.startsWith("/admin/categories")) return "/admin/categories";
  if (pathname.startsWith("/admin/customers")) return "/admin/customers";
  if (pathname.startsWith("/admin/banners")) return "/admin/banners";
  if (pathname.startsWith("/admin/inventory")) return "/admin/inventory";
  if (pathname.startsWith("/admin/announcements")) return "/admin/announcements";
  if (pathname.startsWith("/admin/settings")) return "/admin/settings";
  if (pathname.startsWith("/admin/accounts")) return "/admin/accounts";
  if (pathname.startsWith("/admin/audit-logs")) return "/admin/audit-logs";
  return "/admin/dashboard";
}

export function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const logout = useAdminAuthStore((s) => s.logout);
  const { modal } = AntdApp.useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdErrors, setPwdErrors] = useState<Record<string, string>>({});
  const [pwdForm] = Form.useForm<{ old_password: string; new_password: string; confirm: string }>();

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 860px)");
    const sync = () => setCollapsed(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const isSuper = admin?.role === "super_admin";

  const menuItems = useMemo<MenuProps["items"]>(() => {
    const groups: MenuProps["items"] = [
      {
        key: "/admin/dashboard",
        icon: <DashboardOutlined />,
        label: "数据看板",
      },
      {
        type: "group",
        key: "g-main",
        label: "主模块",
        children: [
          { key: "/admin/categories", icon: <AppstoreOutlined />, label: "分类管理" },
          { key: "/admin/products", icon: <ShoppingOutlined />, label: "商品管理" },
          { key: "/admin/orders", icon: <FileTextOutlined />, label: "订单管理" },
          { key: "/admin/customers", icon: <TeamOutlined />, label: "用户管理" },
          { key: "/admin/banners", icon: <PictureOutlined />, label: "首页轮播管理" },
        ],
      },
      {
        type: "group",
        key: "g-ext",
        label: "扩展功能",
        children: [
          { key: "/admin/inventory", icon: <WalletOutlined />, label: "库存流水" },
          { key: "/admin/announcements", icon: <AuditOutlined />, label: "公告管理" },
          { key: "/admin/settings", icon: <SettingOutlined />, label: "站点设置" },
        ],
      },
    ];
    if (isSuper) {
      groups.push({
        type: "group",
        key: "g-sys",
        label: "系统",
        children: [
          { key: "/admin/accounts", icon: <ShopOutlined />, label: "管理员账号" },
          { key: "/admin/audit-logs", icon: <KeyOutlined />, label: "操作日志" },
        ],
      });
    }
    return groups;
  }, [isSuper]);

  if (!admin) return null;

  const crumbs = crumbsOf(location.pathname);
  const selectedKey = selectedKeyOf(location.pathname);

  const openChangePassword = () => {
    setPwdErrors({});
    pwdForm.resetFields();
    setPwdOpen(true);
  };

  const submitPassword = async () => {
    let values: { old_password: string; new_password: string; confirm: string };
    try {
      values = await pwdForm.validateFields();
    } catch {
      return;
    }
    if (pwdSaving) return;
    setPwdSaving(true);
    setPwdErrors({});
    try {
      await adminAuthApi.changePassword({
        old_password: values.old_password,
        new_password: values.new_password,
      });
      setPwdOpen(false);
      logout();
      queryClient.clear();
      adminMsg.success("密码已修改，请重新登录");
      navigate("/admin/login", { replace: true });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "AUTH_INVALID_CREDENTIALS") setPwdErrors({ old_password: "旧密码不正确" });
        else if (e.code === "ACCOUNT_DISABLED") {
          logout();
          queryClient.clear();
          navigate("/admin/login", { replace: true });
        } else {
          const details = fieldErrorsFromDetails(e.details);
          if (Object.keys(details).length > 0) setPwdErrors(details);
          else setPwdErrors({ form: e.message || "修改失败，请稍后重试" });
        }
      } else {
        setPwdErrors({ form: "修改失败，请稍后重试" });
      }
    } finally {
      setPwdSaving(false);
    }
  };

  const confirmLogout = () => {
    modal.confirm({
      title: "退出登录",
      content: "确定退出当前管理员账号并返回登录页吗？",
      okText: "退出登录",
      cancelText: "取消",
      onOk: () => {
        logout();
        queryClient.clear();
        adminMsg.success("已退出登录");
        navigate("/admin/login", { replace: true });
      },
    });
  };

  return (
    <Layout className="adm-shell">
      <Sider className="adm-sider" width={208} collapsedWidth={64} collapsed={collapsed} trigger={null} theme="dark">
        <div className="adm-logo">
          <span className="adm-logo-mark">次</span>
          {!collapsed && <span className="adm-logo-text">次元小铺后台</span>}
        </div>
        <Menu
          className="adm-menu"
          theme="dark"
          mode="inline"
          inlineCollapsed={collapsed}
          selectedKeys={[selectedKey]}
          items={menuItems}
          onClick={({ key }) => {
            if (key !== location.pathname) navigate(key);
          }}
        />
        {!collapsed && (
          <div className="adm-sider-foot">
            课程设计演示后台
            <br />
            全部数据均为虚构示例
          </div>
        )}
      </Sider>
      <Layout className="adm-main">
        <Header className="adm-header">
          <div className="adm-crumb" aria-label="面包屑">
            {crumbs.map((c, i) => (
              <span key={`${c.path}-${i}`} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                {i > 0 && <span className="sep">/</span>}
                {i === crumbs.length - 1 ? (
                  <b>{c.label}</b>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate(c.path)}
                    style={{
                      border: "none",
                      background: "transparent",
                      padding: 0,
                      color: "inherit",
                      cursor: "pointer",
                      font: "inherit",
                    }}
                  >
                    {c.label}
                  </button>
                )}
              </span>
            ))}
          </div>
          <div className="adm-header-right">
            <span className="adm-admin-chip">
              <span className="avatar">{admin.display_name.slice(0, 1).toUpperCase()}</span>
              <span className="chip-text">
                {admin.display_name} · {ROLE_LABEL[admin.role]}
              </span>
            </span>
            <Button type="text" size="small" icon={<KeyOutlined />} onClick={openChangePassword}>
              修改密码
            </Button>
            <Button type="text" size="small" icon={<LogoutOutlined />} onClick={confirmLogout}>
              退出
            </Button>
          </div>
        </Header>
        <Content className="adm-content">
          <Outlet />
        </Content>
      </Layout>

      <Modal
        open={pwdOpen}
        title="修改密码"
        okText="确认修改"
        cancelText="取消"
        confirmLoading={pwdSaving}
        onOk={() => void submitPassword()}
        onCancel={() => {
          if (!pwdSaving) setPwdOpen(false);
        }}
        destroyOnHidden
        width={440}
      >
        {pwdErrors.form && (
          <div
            role="alert"
            style={{
              marginBottom: 12,
              padding: "8px 10px",
              borderRadius: 6,
              background: "#fff2f0",
              border: "1px solid #ffccc7",
              color: "#cf1322",
              fontSize: 13,
            }}
          >
            {pwdErrors.form}
          </div>
        )}
        <Form form={pwdForm} layout="vertical" requiredMark={false}>
          <Form.Item
            label="旧密码"
            name="old_password"
            rules={[{ required: true, message: "请输入旧密码" }]}
            validateStatus={pwdErrors.old_password ? "error" : undefined}
            help={pwdErrors.old_password}
          >
            <Input.Password autoComplete="current-password" maxLength={64} placeholder="请输入当前登录密码" />
          </Form.Item>
          <Form.Item
            label="新密码"
            name="new_password"
            extra="8–32 位，需同时包含字母和数字"
            validateStatus={pwdErrors.new_password ? "error" : undefined}
            help={pwdErrors.new_password}
            rules={[
              { required: true, message: "请输入新密码" },
              {
                validator: (_, value: string) => {
                  if (!value) return Promise.resolve();
                  const msg = checkPassword(value);
                  if (msg) return Promise.reject(new Error(msg));
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input.Password autoComplete="new-password" maxLength={32} placeholder="请输入新密码" />
          </Form.Item>
          <Form.Item
            label="确认新密码"
            name="confirm"
            dependencies={["new_password"]}
            rules={[
              { required: true, message: "请再次输入新密码" },
              ({ getFieldValue }) => ({
                validator: (_, value: string) => {
                  if (!value || getFieldValue("new_password") === value) return Promise.resolve();
                  return Promise.reject(new Error("两次输入的新密码不一致"));
                },
              }),
            ]}
          >
            <Input.Password autoComplete="new-password" maxLength={32} placeholder="再次输入新密码" />
          </Form.Item>
        </Form>
        <p style={{ fontSize: 12, color: "rgba(0,0,0,.45)", margin: 0 }}>
          修改成功后当前登录会失效，需要重新登录。
        </p>
      </Modal>
    </Layout>
  );
}

/** 供路由使用的带根容器的布局导出 */
export function AdminLayoutRoot() {
  return (
    <AdminRoot>
      <AdminLayout />
    </AdminRoot>
  );
}

