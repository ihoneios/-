import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Home, Package, Search, ShoppingCart, Timer, User as UserIcon } from "lucide-react";
import clsx from "clsx";
import { catalogApi } from "@/api/catalog";
import { useCartCount } from "@/hooks/useCartCount";
import { useAuthStore } from "@/stores/auth";

export type NavKey = "home" | "products" | "presale" | "cart" | "account";

const NAV: { key: NavKey; label: string; path: string; icon: typeof Home }[] = [
  { key: "home", label: "首页", path: "/", icon: Home },
  { key: "products", label: "周边商城", path: "/products", icon: Package },
  { key: "presale", label: "预售专区", path: "/presale", icon: Timer },
  { key: "cart", label: "购物车", path: "/cart", icon: ShoppingCart },
  { key: "account", label: "我的", path: "/account", icon: UserIcon },
];

/** 导航高亮：与原型 activeNav 一致（结算/支付/支付结果归入购物车，订单/地址/收藏归入我的） */
export function activeNavKey(pathname: string): NavKey {
  if (pathname === "/") return "home";
  if (pathname.startsWith("/products")) return "products";
  if (pathname.startsWith("/presale")) return "presale";
  if (
    pathname.startsWith("/cart") ||
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/pay/") ||
    pathname.startsWith("/pay-result")
  ) {
    return "cart";
  }
  return "account";
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function StorefrontLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const cartCount = useCartCount();
  const active = activeNavKey(location.pathname);
  const [keyword, setKeyword] = useState("");

  const { data: settings } = useQuery({
    queryKey: ["public-settings"],
    queryFn: catalogApi.publicSettings,
    staleTime: 5 * 60 * 1000,
  });
  const siteName = settings?.site_name || "次元小铺";
  const initial = (user?.nickname || user?.email || "星").slice(0, 1).toUpperCase();

  useEffect(() => {
    if (location.pathname === "/products") {
      const sp = new URLSearchParams(location.search);
      setKeyword(sp.get("q") ?? "");
    }
  }, [location.pathname, location.search]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const kw = keyword.trim();
    if (kw) navigate(`/products?q=${encodeURIComponent(kw)}`);
    else navigate("/products");
  };

  const cartBadge = cartCount > 0 ? (
    <span className="badge">{cartCount > 99 ? "99+" : cartCount}</span>
  ) : null;

  return (
    <div className="sf">
      <ScrollToTop />
      <header className="site-header">
        <div className="container header-inner">
          <Link className="logo" to="/" aria-label={`${siteName}首页`}>
            <span className="logo-mark">次</span>
            {siteName}
          </Link>
          <nav className="main-nav" aria-label="主导航">
            {NAV.map((n) => (
              <Link
                key={n.key}
                to={n.path}
                className={active === n.key ? "active" : undefined}
                aria-current={active === n.key ? "page" : undefined}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <form className="header-search" onSubmit={submitSearch} role="search">
            <Search size={17} className="ico" aria-hidden="true" />
            <input
              type="search"
              placeholder="搜索周边、社团…"
              aria-label="搜索商品"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </form>
          <Link className="icon-btn mobile-only" to="/products" aria-label="搜索商品">
            <Search size={19} />
          </Link>
          <Link className="icon-btn header-user" to="/account" aria-label="我的账号">
            {user ? (
              <span className="avatar-mini">{initial}</span>
            ) : (
              <UserIcon size={19} />
            )}
          </Link>
          <Link className="icon-btn" to="/cart" aria-label={`购物车，共 ${cartCount} 件`}>
            <ShoppingCart size={19} />
            {cartBadge}
          </Link>
        </div>
      </header>

      <main className="sf-main">
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <div className="logo" style={{ color: "#fff", marginBottom: 10 }}>
                <span className="logo-mark">次</span>
                {siteName}
              </div>
              <p>面向学生与二次元爱好者的动漫周边与同人制品展示商城，支持现货与预售两种售卖方式。</p>
            </div>
            <div>
              <h4>逛一逛</h4>
              <ul>
                <li><Link to="/products">周边商城</Link></li>
                <li><Link to="/presale">预售专区</Link></li>
                <li><Link to="/cart">购物车</Link></li>
                <li><Link to="/account/favorites">我的收藏</Link></li>
              </ul>
            </div>
            <div>
              <h4>帮助</h4>
              <ul>
                <li><Link to="/presale?tab=notice">预售说明</Link></li>
                <li><Link to="/account/addresses">收货地址</Link></li>
                <li><Link to="/orders">我的订单</Link></li>
                <li><Link to="/account">账户设置</Link></li>
              </ul>
            </div>
            <div>
              <h4>演示声明</h4>
              <p className="footer-disclaimer">
                {settings?.disclaimer ||
                  "站内商品名称、社团、角色与图片均为虚构示例，仅用于课程设计演示，不使用任何未经授权的动漫 IP 素材。支付、物流均为模拟流程。"}
              </p>
              <p style={{ marginTop: 6 }}>客服：{settings?.contact || "demo@example.com"}</p>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© 2026 {siteName} · 课程设计演示站</span>
            <span>本站不提供真实交易 · 模拟支付 / 模拟发货</span>
          </div>
        </div>
      </footer>

      <nav className="tabbar" aria-label="主导航">
        {NAV.map((n) => {
          const Icon = n.icon;
          return (
            <Link
              key={n.key}
              to={n.path}
              className={clsx(active === n.key && "active")}
              aria-current={active === n.key ? "page" : undefined}
            >
              <span className="tab-ico">
                <Icon size={21} />
                {n.key === "cart" && cartBadge}
              </span>
              <span>{n.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

