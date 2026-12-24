import { AdminAccountsPanel } from "@/components/admin/AdminAccountsPanel";
import { AdminPageHead } from "@/components/admin/AdminShared";

export function AccountsPage() {
  return (
    <div>
      <AdminPageHead
        title="管理员账号"
        sub="仅超级管理员可用：新增管理员、调整角色、重置密码与启停；禁用或重置密码后旧令牌立即失效"
      />
      <AdminAccountsPanel />
    </div>
  );
}
