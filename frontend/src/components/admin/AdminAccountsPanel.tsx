import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  App as AntdApp,
  Button,
  Input,
  Modal,
  Select,
  Switch,
  Table,
  Tag,
  type TableProps,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { ApiError } from "@/api/http";
import { adminOpsApi } from "@/api/adminOps";
import { adminMsg } from "@/app/admin";
import {
  RoleTag,
  UserStatusText,
  errorText,
  validationErrors,
} from "@/components/admin/AdminShared";
import { formatDateTime } from "@/lib/time";
import { checkPassword, USERNAME_RE } from "@/lib/validation";
import { useAdminAuthStore } from "@/stores/adminAuth";
import type { AdminAccount, AdminRole, UserStatus } from "@/types";

interface AccountForm {
  username: string;
  display_name: string;
  password: string;
  role: AdminRole;
  status: UserStatus;
}

const EMPTY_FORM: AccountForm = {
  username: "",
  display_name: "",
  password: "",
  role: "operator",
  status: "active",
};

/** 管理员账号管理面板：A08 管理员账号 Tab 与独立「管理员账号」页共用 */
export function AdminAccountsPanel() {
  const queryClient = useQueryClient();
  const { modal } = AntdApp.useApp();
  const currentAdmin = useAdminAuthStore((s) => s.admin);
  const setAdmin = useAdminAuthStore((s) => s.setAdmin);
  const logout = useAdminAuthStore((s) => s.logout);

  const accountsQuery = useQuery({
    queryKey: ["admin", "accounts"],
    queryFn: adminOpsApi.accounts,
  });
  const accounts = accountsQuery.data ?? [];

  const [togglingId, setTogglingId] = useState<number | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin", "accounts"] });
  };

  // ------------------------------ 新增 / 编辑 ------------------------------
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminAccount | null>(null);
  const [form, setForm] = useState<AccountForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const isSelf = !!editing && editing.id === currentAdmin?.id;

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setFormOpen(true);
  };

  const openEdit = (acc: AdminAccount) => {
    setEditing(acc);
    setForm({
      username: acc.username,
      display_name: acc.display_name,
      password: "",
      role: acc.role,
      status: acc.status,
    });
    setErrors({});
    setFormOpen(true);
  };

  const submitAccount = async () => {
    if (saving) return;
    const fe: Record<string, string> = {};
    const displayName = form.display_name.trim();
    if (!displayName) fe.display_name = "请填写显示名";
    else if (displayName.length > 30) fe.display_name = "显示名最多 30 个字";
    if (!editing) {
      const username = form.username.trim();
      if (!USERNAME_RE.test(username) || username.length < 4 || username.length > 20) {
        fe.username = "用户名为 4–20 位字母、数字或下划线";
      }
      const pwdMsg = checkPassword(form.password);
      if (pwdMsg) fe.password = pwdMsg;
    }
    setErrors(fe);
    if (Object.keys(fe).length > 0) return;

    setSaving(true);
    try {
      if (editing) {
        const payload: { display_name: string; role?: AdminRole } = {
          display_name: displayName,
        };
        if (!isSelf && form.role !== editing.role) payload.role = form.role;
        const updated = await adminOpsApi.updateAccount(editing.id, payload);
        if (editing.id === currentAdmin?.id && currentAdmin) {
          setAdmin({ ...currentAdmin, display_name: updated.display_name });
        }
        adminMsg.success("管理员信息已更新");
      } else {
        await adminOpsApi.createAccount({
          username: form.username.trim(),
          display_name: displayName,
          password: form.password,
          role: form.role,
          status: form.status,
        });
        adminMsg.success("管理员已创建");
      }
      setFormOpen(false);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "ADMIN_USERNAME_EXISTS") {
          setErrors({ username: "用户名已被使用，请换一个" });
        } else if (e.code === "CANNOT_MODIFY_SELF") {
          adminMsg.error("不能修改自己的角色或状态，请由其他超级管理员操作");
        } else if (e.code === "LAST_SUPER_ADMIN") {
          adminMsg.error("至少保留一个启用的超级管理员：不能把最后一个启用的超级管理员降级为运营");
        } else if (e.code === "VALIDATION_ERROR") {
          const map = validationErrors(e);
          if (Object.keys(map).length > 0) setErrors(map);
          else adminMsg.error(errorText(e, "保存失败，请检查填写内容"));
        } else {
          adminMsg.error(errorText(e, "保存失败，请稍后重试"));
        }
      } else {
        adminMsg.error("保存失败，请稍后重试");
      }
    } finally {
      setSaving(false);
    }
  };

  // ------------------------------ 启用 / 禁用 ------------------------------
  const requestToggle = (acc: AdminAccount) => {
    if (acc.id === currentAdmin?.id) {
      adminMsg.warning(
        "不能修改自己：不能禁用或降级当前登录的管理员账号，请使用其他超管账号操作。",
      );
      return;
    }
    const disabling = acc.status === "active";
    modal.confirm({
      title: disabling ? "禁用管理员" : "启用管理员",
      content: disabling
        ? `禁用后「${acc.display_name}（${acc.username}）」的旧登录令牌立即失效，且无法再登录后台。确定禁用吗？`
        : `启用后「${acc.display_name}（${acc.username}）」可以重新登录后台。确定启用吗？`,
      okText: disabling ? "确认禁用" : "确认启用",
      okButtonProps: disabling ? { danger: true } : undefined,
      cancelText: "取消",
      onOk: async () => {
        setTogglingId(acc.id);
        try {
          await adminOpsApi.updateAccount(acc.id, {
            status: disabling ? "disabled" : "active",
          });
          adminMsg.success(
            disabling ? "管理员已禁用，旧令牌已失效" : "管理员已启用",
          );
          await refresh();
        } catch (e) {
          if (e instanceof ApiError) {
            if (e.code === "LAST_SUPER_ADMIN") {
              adminMsg.error(
                "至少保留一个启用的超级管理员：系统必须保留至少一个启用的超级管理员，无法禁用最后一个启用的超级管理员",
              );
            } else if (e.code === "CANNOT_MODIFY_SELF") {
              adminMsg.error(
                "不能修改自己：不能禁用或降级当前登录的管理员账号，请使用其他超管账号操作。",
              );
            } else {
              adminMsg.error(errorText(e, "操作失败，请稍后重试"));
            }
          } else {
            adminMsg.error("操作失败，请稍后重试");
          }
          await refresh();
        } finally {
          setTogglingId(null);
        }
      },
    });
  };

  // ------------------------------ 重置密码 ------------------------------
  const [pwdTarget, setPwdTarget] = useState<AdminAccount | null>(null);
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [pwdErrors, setPwdErrors] = useState<Record<string, string>>({});

  const openResetPwd = (acc: AdminAccount) => {
    setPwdTarget(acc);
    setNewPwd("");
    setConfirmPwd("");
    setPwdErrors({});
  };

  const submitResetPwd = async () => {
    if (!pwdTarget || saving) return;
    const fe: Record<string, string> = {};
    const msg = checkPassword(newPwd);
    if (msg) fe.new_password = msg;
    if (!confirmPwd) fe.confirm = "请再次输入新密码";
    else if (confirmPwd !== newPwd) fe.confirm = "两次输入的密码不一致";
    setPwdErrors(fe);
    if (Object.keys(fe).length > 0) return;
    const target = pwdTarget;
    setSaving(true);
    try {
      await adminOpsApi.resetAccountPassword(target.id, newPwd);
      setPwdTarget(null);
      if (target.id === currentAdmin?.id) {
        adminMsg.success("密码已重置，请重新登录");
        logout();
        queryClient.clear();
        window.location.assign("/admin/login");
        return;
      }
      adminMsg.success(`已重置「${target.display_name}」的密码，旧令牌已失效`);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        const map = validationErrors(e);
        if (Object.keys(map).length > 0) setPwdErrors(map);
        else setPwdErrors({ form: errorText(e, "重置失败，请稍后重试") });
      } else {
        setPwdErrors({ form: "重置失败，请稍后重试" });
      }
    } finally {
      setSaving(false);
    }
  };

  const columns: TableProps<AdminAccount>["columns"] = [
    {
      title: "用户名",
      dataIndex: "username",
      width: 190,
      render: (v: string, acc) => (
        <span>
          <span className="adm-mono" style={{ fontWeight: 500 }}>
            {v}
          </span>
          {acc.id === currentAdmin?.id ? (
            <Tag color="blue" style={{ marginInlineStart: 8 }}>
              当前登录
            </Tag>
          ) : null}
        </span>
      ),
    },
    {
      title: "显示名",
      dataIndex: "display_name",
    },
    {
      title: "角色",
      dataIndex: "role",
      width: 130,
      render: (v: AdminRole) => <RoleTag role={v} />,
    },
    {
      title: "状态",
      dataIndex: "status",
      width: 150,
      render: (_: unknown, acc) => {
        const self = acc.id === currentAdmin?.id;
        return (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Switch
              size="small"
              checked={acc.status === "active"}
              disabled={self}
              loading={togglingId === acc.id}
              onChange={() => requestToggle(acc)}
              aria-label={`切换 ${acc.username} 的启用状态`}
            />
            <UserStatusText status={acc.status} />
          </div>
        );
      },
    },
    {
      title: "最近登录",
      dataIndex: "last_login_at",
      width: 150,
      render: (v: string | null) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "创建时间",
      dataIndex: "created_at",
      width: 150,
      render: (v: string) => (
        <span style={{ fontSize: 12.5, color: "rgba(0,0,0,.45)", whiteSpace: "nowrap" }}>
          {formatDateTime(v)}
        </span>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 150,
      render: (_: unknown, acc) => (
        <div className="adm-ops">
          <Button type="link" size="small" onClick={() => openEdit(acc)}>
            编辑
          </Button>
          <Button type="link" size="small" onClick={() => openResetPwd(acc)}>
            重置密码
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 14 }}
        message="仅超级管理员可管理管理员账号"
        description="不能修改自己的角色或启停状态；系统必须保留至少一个启用的超级管理员；重置密码或禁用后，目标账号的旧令牌立即失效。"
      />

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 12,
          flexWrap: "wrap",
        }}
      >
        <span style={{ fontSize: 13, color: "rgba(0,0,0,.45)" }}>
          共 {accounts.length} 个管理员账号
        </span>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新增管理员
        </Button>
      </div>

      {accountsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message="管理员账号加载失败"
          description={errorText(accountsQuery.error, "请稍后重试")}
          action={
            <Button size="small" onClick={() => void accountsQuery.refetch()}>
              重试
            </Button>
          }
        />
      ) : null}

      <Table<AdminAccount>
        rowKey="id"
        size="middle"
        loading={accountsQuery.isLoading}
        columns={columns}
        dataSource={accounts}
        pagination={false}
        scroll={{ x: 960 }}
        locale={{ emptyText: "暂无管理员账号" }}
      />

      {/* 新增 / 编辑管理员 */}
      <Modal
        open={formOpen}
        title={editing ? "编辑管理员" : "新增管理员"}
        onCancel={() => {
          if (!saving) setFormOpen(false);
        }}
        maskClosable={!saving}
        footer={[
          <Button key="cancel" onClick={() => setFormOpen(false)} disabled={saving}>
            取消
          </Button>,
          <Button key="ok" type="primary" loading={saving} onClick={() => void submitAccount()}>
            保存
          </Button>,
        ]}
      >
        <div className="adm-form-item" style={{ marginBottom: 14 }}>
          <label>用户名</label>
          {editing ? (
            <Input value={editing.username} disabled className="adm-mono" />
          ) : (
            <>
              <Input
                maxLength={20}
                placeholder="4–20 位字母、数字或下划线，如 operator2"
                value={form.username}
                className="adm-mono"
                status={errors.username ? "error" : undefined}
                onChange={(e) => {
                  setForm((f) => ({
                    ...f,
                    username: e.target.value.replace(/[^A-Za-z0-9_]/g, ""),
                  }));
                  setErrors((p) => ({ ...p, username: "" }));
                }}
              />
              {errors.username ? (
                <div className="err-msg">{errors.username}</div>
              ) : (
                <div className="hint" style={{ marginTop: 4, fontSize: 12, color: "rgba(0,0,0,.45)" }}>
                  创建后不可修改用户名。
                </div>
              )}
            </>
          )}
        </div>
        <div className="adm-form-item" style={{ marginBottom: 14 }}>
          <label>
            <span className="req">*</span>显示名
          </label>
          <Input
            maxLength={30}
            placeholder="在后台右上角显示的名称"
            value={form.display_name}
            status={errors.display_name ? "error" : undefined}
            onChange={(e) => {
              setForm((f) => ({ ...f, display_name: e.target.value }));
              setErrors((p) => ({ ...p, display_name: "" }));
            }}
          />
          {errors.display_name ? <div className="err-msg">{errors.display_name}</div> : null}
        </div>
        {!editing ? (
          <div className="adm-form-item" style={{ marginBottom: 14 }}>
            <label>
              <span className="req">*</span>初始密码
            </label>
            <Input.Password
              maxLength={32}
              autoComplete="new-password"
              placeholder="8–32 位，需同时包含字母和数字"
              value={form.password}
              status={errors.password ? "error" : undefined}
              onChange={(e) => {
                setForm((f) => ({ ...f, password: e.target.value }));
                setErrors((p) => ({ ...p, password: "" }));
              }}
            />
            {errors.password ? (
              <div className="err-msg">{errors.password}</div>
            ) : (
              <div className="hint" style={{ marginTop: 4, fontSize: 12, color: "rgba(0,0,0,.45)" }}>
                8–32 位，需同时包含字母和数字；请妥善告知对方并提醒登录后修改。
              </div>
            )}
          </div>
        ) : null}
        <div className="adm-form-grid">
          <div className="adm-form-item">
            <label>角色</label>
            <Select
              style={{ width: "100%" }}
              value={form.role}
              disabled={isSelf}
              status={errors.role ? "error" : undefined}
              onChange={(v) => {
                setForm((f) => ({ ...f, role: v as AdminRole }));
                setErrors((p) => ({ ...p, role: "" }));
              }}
              options={[
                { value: "operator", label: "运营" },
                { value: "super_admin", label: "超级管理员" },
              ]}
            />
            {isSelf ? (
              <div className="hint" style={{ marginTop: 4, fontSize: 12, color: "rgba(0,0,0,.45)" }}>
                不能修改自己的角色，请由其他超管操作。
              </div>
            ) : errors.role ? (
              <div className="err-msg">{errors.role}</div>
            ) : null}
          </div>
          {!editing ? (
            <div className="adm-form-item">
              <label>初始状态</label>
              <Select
                style={{ width: "100%" }}
                value={form.status}
                onChange={(v) => setForm((f) => ({ ...f, status: v as UserStatus }))}
                options={[
                  { value: "active", label: "启用" },
                  { value: "disabled", label: "禁用" },
                ]}
              />
            </div>
          ) : null}
        </div>
        {isSelf ? (
          <div
            style={{
              marginTop: 12,
              padding: "8px 10px",
              borderRadius: 6,
              background: "#fff7e6",
              fontSize: 12.5,
              color: "#ad6800",
            }}
          >
            当前登录的账号不能修改自己的角色与启停状态；如需调整请使用其他超级管理员账号操作。
          </div>
        ) : null}
      </Modal>

      {/* 重置密码 */}
      <Modal
        open={!!pwdTarget}
        title="重置管理员密码"
        onCancel={() => {
          if (!saving) setPwdTarget(null);
        }}
        maskClosable={!saving}
        footer={[
          <Button key="cancel" onClick={() => setPwdTarget(null)} disabled={saving}>
            取消
          </Button>,
          <Button key="ok" type="primary" loading={saving} onClick={() => void submitResetPwd()}>
            确认重置
          </Button>,
        ]}
      >
        {pwdTarget ? (
          <>
            <div
              style={{
                marginBottom: 14,
                padding: "10px 12px",
                borderRadius: 8,
                background: "#fff7e6",
                fontSize: 12.5,
                lineHeight: 1.9,
                color: "#ad6800",
              }}
            >
              即将重置管理员「{pwdTarget.display_name}（{pwdTarget.username}）」的后台密码，成功后其旧令牌立即失效，需用新密码重新登录。
            </div>
            {pwdErrors.form ? (
              <div
                style={{
                  marginBottom: 12,
                  padding: "8px 10px",
                  borderRadius: 6,
                  background: "#fff2f0",
                  color: "#cf1322",
                  fontSize: 13,
                }}
              >
                {pwdErrors.form}
              </div>
            ) : null}
            <div className="adm-form-item" style={{ marginBottom: 14 }}>
              <label>
                <span className="req">*</span>新密码
              </label>
              <Input.Password
                maxLength={32}
                autoComplete="new-password"
                placeholder="8–32 位，需同时包含字母和数字"
                value={newPwd}
                status={pwdErrors.new_password ? "error" : undefined}
                onChange={(e) => {
                  setNewPwd(e.target.value);
                  setPwdErrors((p) => ({ ...p, new_password: "", form: "" }));
                }}
              />
              {pwdErrors.new_password ? (
                <div className="err-msg">{pwdErrors.new_password}</div>
              ) : null}
            </div>
            <div className="adm-form-item">
              <label>
                <span className="req">*</span>确认新密码
              </label>
              <Input.Password
                maxLength={32}
                autoComplete="new-password"
                placeholder="请再次输入新密码"
                value={confirmPwd}
                status={pwdErrors.confirm ? "error" : undefined}
                onChange={(e) => {
                  setConfirmPwd(e.target.value);
                  setPwdErrors((p) => ({ ...p, confirm: "", form: "" }));
                }}
              />
              {pwdErrors.confirm ? <div className="err-msg">{pwdErrors.confirm}</div> : null}
            </div>
          </>
        ) : null}
      </Modal>
    </div>
  );
}
