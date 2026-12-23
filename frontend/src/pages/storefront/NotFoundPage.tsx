import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16 text-center">
      <div className="text-7xl font-black tracking-wider text-brand/80">404</div>
      <h1 className="mt-3 text-xl font-bold">页面走丢了</h1>
      <p className="mt-1.5 text-sm text-ink-muted">你访问的页面不存在或已被移动，回首页或去逛逛吧。</p>
      <div className="mt-6 flex gap-3">
        <Link to="/" className="btn-primary">
          回首页
        </Link>
        <Link to="/products" className="btn-outline">
          去逛逛
        </Link>
      </div>
    </div>
  );
}
