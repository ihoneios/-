import { api } from "@/api/http";
import type { AdminTokenPair, AdminUser } from "@/types";

export const adminAuthApi = {
  login: (payload: { username: string; password: string }) =>
    api.post<AdminTokenPair>("/admin/auth/login", payload, { skipRefresh: true }),
  me: () => api.get<AdminUser>("/admin/auth/me", { auth: "admin" }),
  /** 旧密码错误返回 401 AUTH_INVALID_CREDENTIALS，不能触发刷新/登出 */
  changePassword: (payload: { old_password: string; new_password: string }) =>
    api.put<void>("/admin/auth/password", payload, { auth: "admin", skipRefresh: true }),
};
