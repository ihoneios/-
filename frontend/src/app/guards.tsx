import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAdminAuthStore } from "@/stores/adminAuth";
import { useAuthStore } from "@/stores/auth";
import { AdminForbiddenPage } from "@/pages/admin/AdminErrorPages";

export function RequireUser({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  if (!user) {
    const target = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(target)}`} replace />;
  }
  return <>{children}</>;
}

export function RequireAdmin({ children }: { children: ReactNode }) {
  const admin = useAdminAuthStore((s) => s.admin);
  const location = useLocation();
  if (!admin) {
    const target = `${location.pathname}${location.search}`;
    return <Navigate to={`/admin/login?redirect=${encodeURIComponent(target)}`} replace />;
  }
  return <>{children}</>;
}

export function RequireSuperAdmin({ children }: { children: ReactNode }) {
  const admin = useAdminAuthStore((s) => s.admin);
  if (admin?.role !== "super_admin") return <AdminForbiddenPage />;
  return <>{children}</>;
}
