import { API_BASE } from "@/lib/asset";

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
  get isAuthError(): boolean {
    return this.status === 401 || this.code === "AUTH_UNAUTHORIZED" || this.code === "AUTH_TOKEN_INVALID";
  }
}

export type AuthDomain = "user" | "admin";

export interface AuthProvider {
  getAccess(): string | null;
  getRefresh(): string | null;
  setTokens(access: string, refresh: string): void;
  onAuthFailure(): void;
}

const providers: Partial<Record<AuthDomain, AuthProvider>> = {};

export function registerAuthProvider(domain: AuthDomain, provider: AuthProvider): void {
  providers[domain] = provider;
}

type QueryValue = string | number | boolean | null | undefined | (string | number)[];
export type QueryParams = Record<string, QueryValue>;

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: QueryParams;
  auth?: AuthDomain;
  /** 不触发自动刷新（用于登录等公开接口） */
  skipRefresh?: boolean;
}

function buildQuery(query?: QueryParams): string {
  if (!query) return "";
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      value.forEach((v) => usp.append(key, String(v)));
    } else {
      usp.append(key, String(value));
    }
  }
  const s = usp.toString();
  return s ? `?${s}` : "";
}

function extractError(status: number, payload: unknown, fallback: string): ApiError {
  if (payload && typeof payload === "object") {
    const rec = payload as Record<string, unknown>;
    const code = typeof rec.code === "string" ? rec.code : `HTTP_${status}`;
    const message =
      typeof rec.message === "string" && rec.message
        ? rec.message
        : typeof rec.detail === "string"
          ? rec.detail
          : fallback;
    return new ApiError(status, code, message, rec.details ?? rec.detail);
  }
  return new ApiError(status, `HTTP_${status}`, fallback);
}

const refreshing: Partial<Record<AuthDomain, Promise<boolean>>> = {};

async function refreshDomain(domain: AuthDomain): Promise<boolean> {
  const existing = refreshing[domain];
  if (existing) return existing;
  const provider = providers[domain];
  if (!provider) return false;
  const refreshToken = provider.getRefresh();
  if (!refreshToken) {
    provider.onAuthFailure();
    return false;
  }
  const path = domain === "admin" ? "/admin/auth/refresh" : "/auth/refresh";
  const task = (async () => {
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        provider.onAuthFailure();
        return false;
      }
      const data = (await res.json()) as { access_token?: string; refresh_token?: string };
      if (!data.access_token || !data.refresh_token) {
        provider.onAuthFailure();
        return false;
      }
      provider.setTokens(data.access_token, data.refresh_token);
      return true;
    } catch {
      provider.onAuthFailure();
      return false;
    } finally {
      delete refreshing[domain];
    }
  })();
  refreshing[domain] = task;
  return task;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, query, auth, skipRefresh } = options;
  const url = `${API_BASE}${path}${buildQuery(query)}`;

  const doFetch = async (): Promise<Response> => {
    const headers: Record<string, string> = {};
    const provider = auth ? providers[auth] : undefined;
    const token = provider?.getAccess();
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload: BodyInit | undefined;
    if (body !== undefined) {
      if (body instanceof FormData) {
        payload = body;
      } else {
        headers["Content-Type"] = "application/json";
        payload = JSON.stringify(body);
      }
    }
    return fetch(url, { method, headers, body: payload });
  };

  let res: Response;
  try {
    res = await doFetch();
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "网络异常，请检查网络后重试");
  }

  if (res.status === 401 && auth && !skipRefresh) {
    const ok = await refreshDomain(auth);
    if (ok) {
      try {
        res = await doFetch();
      } catch {
        throw new ApiError(0, "NETWORK_ERROR", "网络异常，请检查网络后重试");
      }
    }
    if (res.status === 401) {
      providers[auth]?.onAuthFailure();
    }
  }

  if (res.status === 204) {
    return undefined as T;
  }

  let payload: unknown = undefined;
  const text = await res.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = undefined;
    }
  }

  if (!res.ok) {
    const err = extractError(res.status, payload, res.statusText || "请求失败");
    if (auth && (err.code === "ACCOUNT_DISABLED" || (res.status === 401 && err.isAuthError))) {
      if (res.status === 403 && err.code === "ACCOUNT_DISABLED") {
        providers[auth]?.onAuthFailure();
      }
    }
    throw err;
  }

  return payload as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "POST", body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "PUT", body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "PATCH", body }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    request<T>(path, { ...options, method: "DELETE" }),
};
