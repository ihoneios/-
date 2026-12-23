export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^1[3-9]\d{9}$/;
export const POSTAL_RE = /^\d{6}$/;
export const TRACKING_NO_RE = /^[A-Za-z0-9-]+$/;
export const USERNAME_RE = /^[A-Za-z0-9_]+$/;

export function checkPassword(pwd: string): string | null {
  if (pwd.length < 8 || pwd.length > 32) return "密码长度需为 8–32 位";
  if (new TextEncoder().encode(pwd).length > 72) return "密码过长，请减少字符数";
  if (!/[A-Za-z]/.test(pwd) || !/\d/.test(pwd)) return "密码需同时包含字母和数字";
  return null;
}

/** 仅允许站内相对路径，防开放重定向；非法时返回 fallback */
export function safeRedirect(raw: string | null | undefined, fallback = "/"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  return raw;
}

/** 从异常响应 details 中提取字段级错误列表 */
export function fieldErrorsFromDetails(details: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(details)) return map;
  for (const item of details) {
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const field = String(rec.field ?? rec.key ?? "");
      const msg = String(rec.msg ?? "");
      if (field && msg && !map[field]) map[field] = msg;
    }
  }
  return map;
}
