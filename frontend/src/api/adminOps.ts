import { api } from "@/api/http";
import type {
  AdminAccount,
  AdminAccountInput,
  AnnouncementAdmin,
  AnnouncementInput,
  AuditAction,
  AuditLog,
  BannerAdmin,
  BannerInput,
  Customer,
  DashboardOverview,
  Page,
  UploadResult,
  UserStatus,
} from "@/types";

export const adminOpsApi = {
  dashboard: (range: "today" | "7d" | "30d") =>
    api.get<DashboardOverview>("/admin/dashboard/overview", { query: { range }, auth: "admin" }),
  uploadImage: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post<UploadResult>("/admin/uploads/images", form, { auth: "admin" });
  },

  customers: (params: { keyword?: string; status?: UserStatus | "all"; page?: number; page_size?: number } = {}) =>
    api.get<Page<Customer>>("/admin/customers", { query: { ...params }, auth: "admin" }),
  customer: (id: number) => api.get<Customer>(`/admin/customers/${id}`, { auth: "admin" }),
  updateCustomerStatus: (id: number, status: UserStatus) =>
    api.put<Customer>(`/admin/customers/${id}/status`, { status }, { auth: "admin" }),

  banners: () => api.get<BannerAdmin[]>("/admin/banners", { auth: "admin" }),
  createBanner: (payload: BannerInput) =>
    api.post<BannerAdmin>("/admin/banners", payload, { auth: "admin" }),
  updateBanner: (id: number, payload: Partial<BannerInput>) =>
    api.patch<BannerAdmin>(`/admin/banners/${id}`, payload, { auth: "admin" }),
  deleteBanner: (id: number) => api.delete<void>(`/admin/banners/${id}`, { auth: "admin" }),

  announcements: (
    params: { keyword?: string; is_active?: boolean; page?: number; page_size?: number } = {},
  ) => api.get<Page<AnnouncementAdmin>>("/admin/announcements", { query: { ...params }, auth: "admin" }),
  announcement: (id: number) => api.get<AnnouncementAdmin>(`/admin/announcements/${id}`, { auth: "admin" }),
  createAnnouncement: (payload: AnnouncementInput & { title: string; content: string }) =>
    api.post<AnnouncementAdmin>("/admin/announcements", payload, { auth: "admin" }),
  updateAnnouncement: (id: number, payload: AnnouncementInput) =>
    api.patch<AnnouncementAdmin>(`/admin/announcements/${id}`, payload, { auth: "admin" }),
  deleteAnnouncement: (id: number) => api.delete<void>(`/admin/announcements/${id}`, { auth: "admin" }),

  settings: () => api.get<Record<string, string | number>>("/admin/settings", { auth: "admin" }),
  updateSettings: (settings: Record<string, string | number>) =>
    api.put<Record<string, string | number>>("/admin/settings", { settings }, { auth: "admin" }),

  accounts: () => api.get<AdminAccount[]>("/admin/accounts", { auth: "admin" }),
  createAccount: (payload: {
    username: string;
    display_name: string;
    password: string;
    role: "super_admin" | "operator";
    status?: UserStatus;
  }) => api.post<AdminAccount>("/admin/accounts", payload, { auth: "admin" }),
  updateAccount: (id: number, payload: AdminAccountInput) =>
    api.patch<AdminAccount>(`/admin/accounts/${id}`, payload, { auth: "admin" }),
  resetAccountPassword: (id: number, new_password: string) =>
    api.put<void>(`/admin/accounts/${id}/password`, { new_password }, { auth: "admin" }),

  auditLogs: (
    params: {
      admin_id?: number;
      action?: string;
      date_from?: string;
      date_to?: string;
      page?: number;
      page_size?: number;
    } = {},
  ) => api.get<Page<AuditLog>>("/admin/audit-logs", { query: { ...params }, auth: "admin" }),
  auditLog: (id: number) => api.get<AuditLog>(`/admin/audit-logs/${id}`, { auth: "admin" }),
  auditActions: () => api.get<AuditAction[]>("/admin/audit-logs/actions", { auth: "admin" }),
};
