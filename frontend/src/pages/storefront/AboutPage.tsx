import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Mail, ShieldAlert } from "lucide-react";
import { catalogApi } from "@/api/catalog";
import { ErrorBlock, MarkdownView, Skeleton } from "@/components/ui";
import { assetUrl } from "@/lib/asset";

export function AboutPage() {
  const { data: settings, isLoading, isError, refetch } = useQuery({
    queryKey: ["public-settings"],
    queryFn: catalogApi.publicSettings,
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 px-4 py-5 sm:px-6">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (isError || !settings) return <ErrorBlock message="页面加载失败" onRetry={() => void refetch()} />;

  return (
    <div className="mx-auto max-w-3xl px-4 py-4 sm:px-6 sm:py-6">
      <section className="card flex items-center gap-4 p-5">
        {settings.logo_url ? (
          <img src={assetUrl(settings.logo_url)} alt={settings.site_name} className="h-14 w-14 rounded-full object-cover" />
        ) : (
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand to-accent text-xl font-bold text-white">
            次
          </span>
        )}
        <div>
          <h1 className="text-xl font-bold">{settings.site_name}</h1>
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            一家专注于动漫周边与同人制品的小店。同人制品为爱好者二创，正版周边会明确标注；现货与预售都有，感谢你的喜欢与支持。
          </p>
        </div>
      </section>

      <section className="card mt-3 p-5">
        <h2 className="mb-2 flex items-center gap-1.5 text-base font-bold">
          <Mail className="h-4 w-4 text-brand" />
          客服联系方式
        </h2>
        <p className="whitespace-pre-line text-sm leading-6 text-ink-muted">
          {settings.contact || "客服邮箱：support@example.com"}
        </p>
        <p className="mt-2 text-xs text-ink-muted">
          订单相关问题请先查看 <Link to="/orders" className="text-accent hover:underline">我的订单</Link>{" "}
          或 <Link to="/announcements" className="text-accent hover:underline">店铺公告</Link>。
        </p>
      </section>

      <section className="card mt-3 p-5">
        <h2 className="mb-3 flex items-center gap-1.5 text-base font-bold">
          <ShieldAlert className="h-4 w-4 text-brand" />
          免责声明与购买须知
        </h2>
        <MarkdownView content={settings.disclaimer} />
      </section>

      <section className="card mt-3 p-5 text-sm leading-6 text-ink-muted">
        <h2 className="mb-2 text-base font-bold text-ink">售后说明</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>未发货订单可在订单详情页申请退款，由商家审核处理。</li>
          <li>同人制品拆封后不支持无理由退换；商品存在质量问题时请联系客服。</li>
          <li>预售商品工期可能调整，请以商品页说明与店铺公告为准。</li>
        </ul>
        {settings.icp_no && <p className="mt-4 text-xs">{settings.icp_no}</p>}
      </section>
    </div>
  );
}
