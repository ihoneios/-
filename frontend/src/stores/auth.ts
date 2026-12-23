import { create } from "zustand";
import { registerAuthProvider } from "@/api/http";
import type { TokenPair, User } from "@/types";

const STORAGE_KEY = "acg_auth";

interface PersistedAuth {
  accessToken: string | null;
  refreshToken: string | null;
  user: User | null;
}

function load(): PersistedAuth {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { accessToken: null, refreshToken: null, user: null };
    const parsed = JSON.parse(raw) as Partial<PersistedAuth>;
    if (!parsed || typeof parsed !== "object") return { accessToken: null, refreshToken: null, user: null };
    return {
      accessToken: typeof parsed.accessToken === "string" ? parsed.accessToken : null,
      refreshToken: typeof parsed.refreshToken === "string" ? parsed.refreshToken : null,
      user: parsed.user && typeof parsed.user === "object" ? (parsed.user as User) : null,
    };
  } catch {
    return { accessToken: null, refreshToken: null, user: null };
  }
}

function persist(state: PersistedAuth): void {
  try {
    if (!state.accessToken || !state.refreshToken || !state.user) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // 存储不可用时忽略
  }
}

interface AuthState extends PersistedAuth {
  setAuth: (pair: TokenPair) => void;
  setUser: (user: User) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  ...load(),
  setAuth: (pair) => {
    const next: PersistedAuth = {
      accessToken: pair.access_token,
      refreshToken: pair.refresh_token,
      user: pair.user,
    };
    persist(next);
    set(next);
  },
  setUser: (user) => {
    const cur = get();
    const next: PersistedAuth = { accessToken: cur.accessToken, refreshToken: cur.refreshToken, user };
    persist(next);
    set({ user });
  },
  logout: () => {
    const next: PersistedAuth = { accessToken: null, refreshToken: null, user: null };
    persist(next);
    set(next);
  },
}));

registerAuthProvider("user", {
  getAccess: () => useAuthStore.getState().accessToken,
  getRefresh: () => useAuthStore.getState().refreshToken,
  setTokens: (access, refresh) => {
    const cur = useAuthStore.getState();
    const next = { accessToken: access, refreshToken: refresh, user: cur.user };
    persist(next);
    useAuthStore.setState(next);
  },
  onAuthFailure: () => useAuthStore.getState().logout(),
});
