const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || "/api/v1";
const EXPLICIT_ASSET_BASE = (import.meta.env.VITE_ASSET_BASE_URL as string | undefined)?.trim();

function resolveAssetBase(): string {
  if (EXPLICIT_ASSET_BASE !== undefined && EXPLICIT_ASSET_BASE !== "") {
    return EXPLICIT_ASSET_BASE.replace(/\/+$/, "");
  }
  if (/^https?:\/\//.test(API_BASE)) {
    try {
      return new URL(API_BASE).origin;
    } catch {
      return "";
    }
  }
  return "";
}

export const ASSET_BASE = resolveAssetBase();

/** 把后端返回的相对资源地址（/uploads/..）补全为可访问 URL */
export function assetUrl(url: string | null | undefined): string {
  if (!url) return "";
  if (/^(https?:)?\/\//.test(url) || url.startsWith("data:") || url.startsWith("blob:")) return url;
  if (url.startsWith("/")) return `${ASSET_BASE}${url}`;
  return `${ASSET_BASE}/${url}`;
}

export { API_BASE };
