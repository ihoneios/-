import { api } from "@/api/http";
import type { TokenPair, User } from "@/types";

export const authApi = {
  register: (payload: { email: string; password: string; nickname?: string }) =>
    api.post<TokenPair>("/auth/register", payload, { skipRefresh: true }),
  login: (payload: { email: string; password: string }) =>
    api.post<TokenPair>("/auth/login", payload, { skipRefresh: true }),
  me: () => api.get<User>("/auth/me", { auth: "user" }),
  updateMe: (payload: { nickname: string }) => api.patch<User>("/users/me", payload, { auth: "user" }),
  // 旧密码错误会返回 401 AUTH_INVALID_CREDENTIALS，不能触发令牌刷新/登出
  changePassword: (payload: { old_password: string; new_password: string }) =>
    api.put<void>("/users/me/password", payload, { auth: "user", skipRefresh: true }),
};
