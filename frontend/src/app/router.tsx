import { createBrowserRouter, Navigate } from "react-router-dom";
import { RequireAdmin, RequireSuperAdmin, RequireUser } from "@/app/guards";
import { AdminLayout } from "@/layouts/AdminLayout";
import { StorefrontLayout } from "@/layouts/StorefrontLayout";

// 前台
import { HomePage } from "@/pages/storefront/HomePage";
import { ProductListPage } from "@/pages/storefront/ProductListPage";
import { ProductDetailPage } from "@/pages/storefront/ProductDetailPage";
import { CartPage } from "@/pages/storefront/CartPage";
import { CheckoutPage } from "@/pages/storefront/CheckoutPage";
import { PayPage } from "@/pages/storefront/PayPage";
import { PayResultPage } from "@/pages/storefront/PayResultPage";
import { OrdersPage as StoreOrdersPage } from "@/pages/storefront/OrdersPage";
import { OrderDetailPage as StoreOrderDetailPage } from "@/pages/storefront/OrderDetailPage";
import { LoginPage } from "@/pages/storefront/LoginPage";
import { RegisterPage } from "@/pages/storefront/RegisterPage";
import { AccountPage } from "@/pages/storefront/AccountPage";
import { AddressesPage } from "@/pages/storefront/AddressesPage";
import { FavoritesPage } from "@/pages/storefront/FavoritesPage";
import { PresalePage } from "@/pages/storefront/PresalePage";
import { NotFoundPage } from "@/pages/storefront/NotFoundPage";

// 后台
import { AdminLoginPage } from "@/pages/admin/AdminLoginPage";
import { AdminForbiddenPage, AdminNotFoundPage } from "@/pages/admin/AdminErrorPages";
import { DashboardPage } from "@/pages/admin/DashboardPage";
import { ProductsPage } from "@/pages/admin/ProductsPage";
import { ProductEditPage } from "@/pages/admin/ProductEditPage";
import { CategoriesPage } from "@/pages/admin/CategoriesPage";
import { IpsPage } from "@/pages/admin/IpsPage";
import { TagsPage } from "@/pages/admin/TagsPage";
import { OrdersPage as AdminOrdersPage } from "@/pages/admin/OrdersPage";
import { AdminOrderDetailPage } from "@/pages/admin/OrderDetailPage";
import { InventoryPage } from "@/pages/admin/InventoryPage";
import { CustomersPage } from "@/pages/admin/CustomersPage";
import { BannersPage } from "@/pages/admin/BannersPage";
import { AdminAnnouncementsPage } from "@/pages/admin/AdminAnnouncementsPage";
import { SettingsPage } from "@/pages/admin/SettingsPage";
import { AccountsPage } from "@/pages/admin/AccountsPage";
import { AuditLogsPage } from "@/pages/admin/AuditLogsPage";

export const router = createBrowserRouter([
  // ------------------------------ 前台 ------------------------------
  // 登录 / 注册为独立全屏页（无顶栏、页脚与 TabBar）
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  {
    element: <StorefrontLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "products", element: <ProductListPage /> },
      { path: "products/:id", element: <ProductDetailPage /> },
      { path: "presale", element: <PresalePage /> },
      { path: "cart", element: <CartPage /> },
      {
        path: "checkout",
        element: (
          <RequireUser>
            <CheckoutPage />
          </RequireUser>
        ),
      },
      {
        path: "pay/:orderNo",
        element: (
          <RequireUser>
            <PayPage />
          </RequireUser>
        ),
      },
      {
        path: "pay-result/:orderNo",
        element: (
          <RequireUser>
            <PayResultPage />
          </RequireUser>
        ),
      },
      {
        path: "orders",
        element: (
          <RequireUser>
            <StoreOrdersPage />
          </RequireUser>
        ),
      },
      {
        path: "orders/:orderNo",
        element: (
          <RequireUser>
            <StoreOrderDetailPage />
          </RequireUser>
        ),
      },
      {
        path: "account",
        element: (
          <RequireUser>
            <AccountPage />
          </RequireUser>
        ),
      },
      {
        path: "account/addresses",
        element: (
          <RequireUser>
            <AddressesPage />
          </RequireUser>
        ),
      },
      {
        path: "account/favorites",
        element: (
          <RequireUser>
            <FavoritesPage />
          </RequireUser>
        ),
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },

  // ------------------------------ 后台 ------------------------------
  { path: "/admin/login", element: <AdminLoginPage /> },
  {
    path: "/admin",
    element: (
      <RequireAdmin>
        <AdminLayout />
      </RequireAdmin>
    ),
    children: [
      { index: true, element: <Navigate to="/admin/dashboard" replace /> },
      { path: "dashboard", element: <DashboardPage /> },
      { path: "products", element: <ProductsPage /> },
      { path: "products/new", element: <ProductEditPage /> },
      { path: "products/:id/edit", element: <ProductEditPage /> },
      { path: "categories", element: <CategoriesPage /> },
      { path: "ips", element: <IpsPage /> },
      { path: "tags", element: <TagsPage /> },
      { path: "orders", element: <AdminOrdersPage /> },
      { path: "orders/:orderNo", element: <AdminOrderDetailPage /> },
      { path: "inventory", element: <InventoryPage /> },
      { path: "customers", element: <CustomersPage /> },
      { path: "banners", element: <BannersPage /> },
      { path: "announcements", element: <AdminAnnouncementsPage /> },
      { path: "settings", element: <SettingsPage /> },
      {
        path: "accounts",
        element: (
          <RequireSuperAdmin>
            <AccountsPage />
          </RequireSuperAdmin>
        ),
      },
      {
        path: "audit-logs",
        element: (
          <RequireSuperAdmin>
            <AuditLogsPage />
          </RequireSuperAdmin>
        ),
      },
      { path: "forbidden", element: <AdminForbiddenPage /> },
      { path: "*", element: <AdminNotFoundPage /> },
    ],
  },
]);
