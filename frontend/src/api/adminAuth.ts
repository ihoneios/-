import { api } from "@/api/http";
import type { AdminTokenPair, AdminUser } from "@/types/admin";

export const adminAuthApi = {
  login: (payload: { username: string; password: string }) =>
    api.post<AdminTokenPair>("/admin/auth/login", payload, { skipRefresh: true }),
  me: () => api.get<AdminUser>("/admin/auth/me", { auth: "admin" }),
  changePassword: (payload: { old_password: string; new_password: string }) =>
    api.put<void>("/admin/auth/password", payload, { auth: "admin" }),
};
