import { create } from "zustand";
import { registerAuthProvider } from "@/api/http";
import type { AdminTokenPair, AdminUser } from "@/types/admin";

const STORAGE_KEY = "acg_admin_auth";

interface PersistedAdminAuth {
  accessToken: string | null;
  refreshToken: string | null;
  admin: AdminUser | null;
}

function load(): PersistedAdminAuth {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { accessToken: null, refreshToken: null, admin: null };
    const parsed = JSON.parse(raw) as Partial<PersistedAdminAuth>;
    if (!parsed || typeof parsed !== "object") return { accessToken: null, refreshToken: null, admin: null };
    return {
      accessToken: typeof parsed.accessToken === "string" ? parsed.accessToken : null,
      refreshToken: typeof parsed.refreshToken === "string" ? parsed.refreshToken : null,
      admin: parsed.admin && typeof parsed.admin === "object" ? (parsed.admin as AdminUser) : null,
    };
  } catch {
    return { accessToken: null, refreshToken: null, admin: null };
  }
}

function persist(state: PersistedAdminAuth): void {
  try {
    if (!state.accessToken || !state.refreshToken || !state.admin) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // 忽略
  }
}

interface AdminAuthState extends PersistedAdminAuth {
  setAuth: (pair: AdminTokenPair) => void;
  setAdmin: (admin: AdminUser) => void;
  logout: () => void;
}

export const useAdminAuthStore = create<AdminAuthState>((set, get) => ({
  ...load(),
  setAuth: (pair) => {
    const next: PersistedAdminAuth = {
      accessToken: pair.access_token,
      refreshToken: pair.refresh_token,
      admin: pair.admin,
    };
    persist(next);
    set(next);
  },
  setAdmin: (admin) => {
    const cur = get();
    const next: PersistedAdminAuth = { accessToken: cur.accessToken, refreshToken: cur.refreshToken, admin };
    persist(next);
    set({ admin });
  },
  logout: () => {
    const next: PersistedAdminAuth = { accessToken: null, refreshToken: null, admin: null };
    persist(next);
    set(next);
  },
}));

registerAuthProvider("admin", {
  getAccess: () => useAdminAuthStore.getState().accessToken,
  getRefresh: () => useAdminAuthStore.getState().refreshToken,
  setTokens: (access, refresh) => {
    const cur = useAdminAuthStore.getState();
    const next = { accessToken: access, refreshToken: refresh, admin: cur.admin };
    persist(next);
    useAdminAuthStore.setState(next);
  },
  onAuthFailure: () => useAdminAuthStore.getState().logout(),
});
