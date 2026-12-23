import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Home, LayoutGrid, LogOut, Search, ShoppingCart, User as UserIcon } from "lucide-react";
import clsx from "clsx";
import { catalogApi } from "@/api/catalog";
import { assetUrl } from "@/lib/asset";
import { useCartCount } from "@/hooks/useCartCount";
import { useAuthStore } from "@/stores/auth";
import { toast } from "@/stores/toast";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname]);
  return null;
}

function LogoMark({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  if (logoUrl && assetUrl(logoUrl)) {
    return <img src={assetUrl(logoUrl)} alt={name} className="h-8 w-8 rounded-full object-cover" />;
  }
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-brand to-accent text-sm font-bold text-white">
      次
    </span>
  );
}

export function StorefrontLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const cartCount = useCartCount();
  const [keyword, setKeyword] = useState("");

  const { data: settings } = useQuery({
    queryKey: ["public-settings"],
    queryFn: catalogApi.publicSettings,
    staleTime: 5 * 60 * 1000,
  });
  const siteName = settings?.site_name || "次元小铺";

  useEffect(() => {
    if (location.pathname === "/products") {
      const sp = new URLSearchParams(location.search);
      setKeyword(sp.get("keyword") ?? "");
    }
  }, [location.pathname, location.search]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const kw = keyword.trim();
    navigate(kw ? `/products?keyword=${encodeURIComponent(kw)}` : "/products");
  };

  const handleLogout = () => {
    logout();
    toast.success("已退出登录");
    navigate("/");
  };

  const navCls = ({ isActive }: { isActive: boolean }) =>
    clsx(
      "rounded-full px-3 py-1.5 text-sm font-medium transition",
      isActive ? "bg-brand-soft text-brand" : "text-ink hover:text-brand",
    );

  const tabItemCls = (active: boolean) =>
    clsx(
      "flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px]",
      active ? "text-brand" : "text-ink-muted",
    );

  const mineActive = location.pathname.startsWith("/account") || location.pathname.startsWith("/orders");

  return (
    <div className="flex min-h-screen flex-col">
      <ScrollToTop />
      <header className="sticky top-0 z-30 border-b border-line/70 bg-white/90 backdrop-blur">
        {/* 移动端顶栏 */}
        <div className="flex h-14 items-center justify-between px-4 md:hidden">
          <Link to="/" className="flex min-w-0 items-center gap-2">
            <LogoMark name={siteName} logoUrl={settings?.logo_url} />
            <span className="truncate text-base font-bold">{siteName}</span>
          </Link>
          <button
            type="button"
            aria-label="搜索商品"
            className="flex h-10 w-10 items-center justify-center rounded-full text-ink hover:bg-brand-soft"
            onClick={() => navigate("/products?focus=search")}
          >
            <Search className="h-5 w-5" />
          </button>
        </div>

        {/* 桌面端顶栏 */}
        <div className="mx-auto hidden h-16 max-w-[1200px] items-center gap-6 px-6 md:flex">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <LogoMark name={siteName} logoUrl={settings?.logo_url} />
            <span className="text-lg font-bold">{siteName}</span>
          </Link>
          <nav className="flex items-center gap-1">
            <NavLink to="/" end className={navCls}>
              首页
            </NavLink>
            <NavLink to="/products" className={navCls}>
              全部商品
            </NavLink>
            <NavLink to="/announcements" className={navCls}>
              公告
            </NavLink>
            <NavLink to="/about" className={navCls}>
              关于
            </NavLink>
          </nav>
          <form onSubmit={submitSearch} className="ml-auto hidden min-w-0 flex-1 max-w-xs items-center md:flex">
            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                className="input h-10 rounded-full pl-9 pr-3"
                placeholder="搜索标题、IP、角色…"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </div>
          </form>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/cart"
              className="relative flex h-10 w-10 items-center justify-center rounded-full text-ink hover:bg-brand-soft"
              aria-label="购物车"
            >
              <ShoppingCart className="h-5 w-5" />
              {cartCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-[11px] font-semibold text-white">
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              )}
            </Link>
            {user ? (
              <>
                <Link to="/account" className="flex items-center gap-1.5 rounded-full px-2 py-1 text-sm hover:bg-brand-soft">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
                    {(user.nickname || user.email).slice(0, 1).toUpperCase()}
                  </span>
                  <span className="max-w-[96px] truncate">{user.nickname || user.email}</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex h-9 items-center gap-1 rounded-full px-2.5 text-sm text-ink-muted hover:bg-page hover:text-ink"
                  title="退出登录"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <Link to="/login" className="btn-primary h-10 px-5">
                登录
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 pb-safe-tab md:pb-0">
        <Outlet />
      </main>

      <footer className="hidden border-t border-line bg-white md:block">
        <div className="mx-auto grid max-w-[1200px] grid-cols-3 gap-8 px-6 py-8 text-sm text-ink-muted">
          <div>
            <div className="mb-2 flex items-center gap-2 text-base font-bold text-ink">
              <LogoMark name={siteName} logoUrl={settings?.logo_url} />
              {siteName}
            </div>
            <p className="leading-6">动漫周边与同人制品的小店，现货与预售都有。</p>
            {settings?.icp_no && <p className="mt-2 text-xs">{settings.icp_no}</p>}
          </div>
          <div>
            <div className="mb-2 font-semibold text-ink">逛一逛</div>
            <div className="flex flex-col gap-1.5">
              <Link to="/products" className="hover:text-brand">
                全部商品
              </Link>
              <Link to="/announcements" className="hover:text-brand">
                店铺公告
              </Link>
              <Link to="/about" className="hover:text-brand">
                关于与售后
              </Link>
            </div>
          </div>
          <div>
            <div className="mb-2 font-semibold text-ink">联系与帮助</div>
            <p className="whitespace-pre-line leading-6">{settings?.contact || "客服邮箱：support@example.com"}</p>
            <Link to="/about" className="mt-2 inline-block text-brand hover:underline">
              免责声明与购买须知
            </Link>
          </div>
        </div>
      </footer>

      {/* 移动端底部 Tab Bar */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-white/95 backdrop-blur md:hidden">
        <Link to="/" className={tabItemCls(location.pathname === "/")}>
          <Home className="h-5 w-5" />
          首页
        </Link>
        <Link to="/products" className={tabItemCls(location.pathname.startsWith("/products"))}>
          <LayoutGrid className="h-5 w-5" />
          分类
        </Link>
        <Link to="/cart" className={clsx(tabItemCls(location.pathname === "/cart"), "relative")}>
          <span className="relative">
            <ShoppingCart className="h-5 w-5" />
            {cartCount > 0 && (
              <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </span>
          购物车
        </Link>
        <Link to={user ? "/account" : "/login"} className={tabItemCls(mineActive)}>
          <UserIcon className="h-5 w-5" />
          我的
        </Link>
      </nav>
    </div>
  );
}
