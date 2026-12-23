import { Link } from "react-router-dom";
import { ShieldAlert } from "lucide-react";

export function AdminForbiddenPage() {
  return (
    <div className="flex flex-col items-center justify-center rounded-card bg-white px-6 py-20 text-center shadow-soft">
      <span className="flex h-20 w-20 items-center justify-center rounded-full bg-red-50 text-danger">
        <ShieldAlert className="h-10 w-10" />
      </span>
      <h1 className="mt-4 text-xl font-bold">当前账号无权访问该页面</h1>
      <p className="mt-1.5 text-sm text-ink-muted">该功能仅超级管理员可用，如需访问请联系超级管理员调整权限。</p>
      <Link to="/admin/dashboard" className="btn-primary mt-6">
        返回仪表盘
      </Link>
    </div>
  );
}

export function AdminNotFoundPage() {
  return (
    <div className="flex flex-col items-center justify-center rounded-card bg-white px-6 py-20 text-center shadow-soft">
      <div className="text-6xl font-black tracking-wider text-brand/70">404</div>
      <h1 className="mt-3 text-xl font-bold">页面不存在</h1>
      <p className="mt-1.5 text-sm text-ink-muted">你访问的后台页面不存在或已被移除。</p>
      <Link to="/admin/dashboard" className="btn-primary mt-6">
        返回仪表盘
      </Link>
    </div>
  );
}
