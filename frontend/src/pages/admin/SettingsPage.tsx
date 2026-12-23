import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Lock, Save } from "lucide-react";
import { ApiError } from "@/api/http";
import { adminOpsApi } from "@/api/adminOps";
import { ErrorBlock, Field, ImageWithFallback, Skeleton, Spinner } from "@/components/ui";
import { AdminCard, PageHeader, SingleImageUploader } from "@/components/admin/AdminUI";
import { fenToYuanInput, yuanToFen } from "@/lib/money";
import { useAdminAuthStore } from "@/stores/adminAuth";
import { toast } from "@/stores/toast";
import { assetUrl } from "@/lib/asset";

interface FormState {
  siteName: string;
  logoUrl: string;
  contact: string;
  icpNo: string;
  shippingFee: string;
  freeThreshold: string;
  timeoutMinutes: string;
  lowStockThreshold: string;
  disclaimer: string;
}

const EMPTY_FORM: FormState = {
  siteName: "",
  logoUrl: "",
  contact: "",
  icpNo: "",
  shippingFee: "0.00",
  freeThreshold: "0.00",
  timeoutMinutes: "15",
  lowStockThreshold: "5",
  disclaimer: "",
};

const KEY_TO_FIELD: Record<string, keyof FormState> = {
  "site.name": "siteName",
  "site.logo_url": "logoUrl",
  "shop.shipping_fee": "shippingFee",
  "shop.free_shipping_threshold": "freeThreshold",
  "shop.order_timeout_minutes": "timeoutMinutes",
  "shop.low_stock_threshold": "lowStockThreshold",
  "shop.disclaimer": "disclaimer",
  "shop.contact": "contact",
  "shop.icp_no": "icpNo",
};

function buildForm(data: Record<string, unknown>): FormState {
  const str = (key: string, fallback = "") => (typeof data[key] === "string" ? (data[key] as string) : fallback);
  const cents = (key: string) => {
    const v = data[key];
    return typeof v === "number" ? fenToYuanInput(v) : "0.00";
  };
  const int = (key: string, fallback: number) => {
    const v = data[key];
    return typeof v === "number" ? String(v) : String(fallback);
  };
  return {
    siteName: str("site.name"),
    logoUrl: str("site.logo_url"),
    contact: str("shop.contact"),
    icpNo: str("shop.icp_no"),
    shippingFee: cents("shop.shipping_fee"),
    freeThreshold: cents("shop.free_shipping_threshold"),
    timeoutMinutes: int("shop.order_timeout_minutes", 15),
    lowStockThreshold: int("shop.low_stock_threshold", 5),
    disclaimer: str("shop.disclaimer"),
  };
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const isSuper = admin?.role === "super_admin";

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-settings"],
    queryFn: adminOpsApi.settings,
  });

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [baseline, setBaseline] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    const next = buildForm(data);
    setForm(next);
    setBaseline(next);
  }, [data]);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(baseline), [form, baseline]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  };

  const save = async () => {
    if (!isSuper) return;
    const fe: Record<string, string> = {};
    if (!form.siteName.trim()) fe.siteName = "请填写站点名称";
    else if (form.siteName.trim().length > 30) fe.siteName = "站点名称最多 30 个字";

    const feeFen = yuanToFen(form.shippingFee);
    if (feeFen === null || feeFen < 0 || feeFen > 50000) fe.shippingFee = "统一运费需为 0–500 元，最多两位小数";
    const thresholdFen = yuanToFen(form.freeThreshold);
    if (thresholdFen === null || thresholdFen < 0 || thresholdFen > 5_000_000) fe.freeThreshold = "包邮门槛需为 0–50000 元，最多两位小数";

    const timeout = Number(form.timeoutMinutes);
    if (!Number.isInteger(timeout) || timeout < 5 || timeout > 120) fe.timeoutMinutes = "支付超时时长需为 5–120 的整数";
    const lowStock = Number(form.lowStockThreshold);
    if (!Number.isInteger(lowStock) || lowStock < 0 || lowStock > 999) fe.lowStockThreshold = "低库存阈值需为 0–999 的整数";

    if (form.disclaimer.length > 2000) fe.disclaimer = "免责声明最多 2000 字";
    if (form.contact.trim().length > 200) fe.contact = "客服联系方式最多 200 字";
    if (form.icpNo.trim().length > 50) fe.icpNo = "备案号最多 50 个字";

    setErrors(fe);
    if (Object.keys(fe).length > 0) {
      toast.error("请检查表单中标红的字段");
      return;
    }

    const payload: Record<string, unknown> = {
      "site.name": form.siteName.trim(),
      "site.logo_url": form.logoUrl || "",
      "shop.shipping_fee": feeFen,
      "shop.free_shipping_threshold": thresholdFen,
      "shop.order_timeout_minutes": timeout,
      "shop.low_stock_threshold": lowStock,
      "shop.disclaimer": form.disclaimer,
      "shop.contact": form.contact.trim(),
      "shop.icp_no": form.icpNo.trim(),
    };
    setSaving(true);
    try {
      const saved = await adminOpsApi.updateSettings(payload);
      const next = buildForm(saved);
      setForm(next);
      setBaseline(next);
      setErrors({});
      toast.success("设置已保存，新规则对新订单生效");
      void queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["public-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["home"] });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === "SETTING_INVALID" && Array.isArray(e.details)) {
          const map: Record<string, string> = {};
          for (const d of e.details as { key?: string; msg?: string }[]) {
            const field = d.key ? KEY_TO_FIELD[d.key] : undefined;
            if (field && d.msg) map[field] = d.msg;
          }
          if (Object.keys(map).length > 0) setErrors(map);
          toast.error("保存失败，请检查填写内容");
        } else {
          toast.error(e.message);
        }
      } else {
        toast.error("保存失败，请稍后重试");
      }
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return <Skeleton className="h-[560px] w-full" />;
  if (isError || !data) return <ErrorBlock message="站点设置加载失败" onRetry={() => void refetch()} />;

  const disabled = !isSuper;
  const timeoutNum = Number(form.timeoutMinutes);

  return (
    <div className="pb-20">
      <PageHeader
        title="站点设置"
        subtitle="基础信息、交易规则与前台文案；修改运费 / 包邮门槛后新订单立即按新规则计算，旧订单不受影响"
        actions={
          isSuper ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn-ghost border border-line"
                disabled={!dirty || saving}
                onClick={() => {
                  setForm(baseline);
                  setErrors({});
                }}
              >
                放弃修改
              </button>
              <button type="button" className="btn-primary min-w-[112px]" disabled={!dirty || saving} onClick={() => void save()}>
                {saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                保存设置
              </button>
            </div>
          ) : undefined
        }
      />

      {!isSuper && (
        <div className="mb-4 flex items-center gap-2 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <Lock className="h-4 w-4 shrink-0" />
          仅超级管理员可修改，当前为只读视图。
        </div>
      )}

      <div className="space-y-4">
        <AdminCard title="基础信息">
          <div className="grid grid-cols-2 gap-4">
            <Field label="站点名称" required error={errors.siteName} hint="显示在浏览器标题、前台顶部与页脚（1–30 字）">
              <input className="input" maxLength={30} disabled={disabled} value={form.siteName} onChange={(e) => set("siteName", e.target.value)} />
            </Field>
            <Field label="站点 Logo" error={errors.logoUrl} hint="选填，建议 1:1 正方形图片">
              {isSuper ? (
                <SingleImageUploader value={form.logoUrl} onChange={(url) => set("logoUrl", url)} hint="建议 200×200，≤5 MB，支持 JPG / PNG / WEBP" />
              ) : (
                <div className="flex items-center gap-3">
                  <div className="h-16 w-16 overflow-hidden rounded-xl bg-brand-soft">
                    <ImageWithFallback src={form.logoUrl} alt="Logo" className="h-full w-full" />
                  </div>
                  <span className="text-xs text-ink-muted">{form.logoUrl ? assetUrl(form.logoUrl) : "未设置"}</span>
                </div>
              )}
            </Field>
            <Field label="客服联系方式" error={errors.contact} hint="显示在「关于与售后」与前台页脚，可换行（≤200 字）">
              <textarea
                className="input min-h-[80px]"
                maxLength={200}
                disabled={disabled}
                value={form.contact}
                onChange={(e) => set("contact", e.target.value)}
              />
            </Field>
            <Field label="备案号" error={errors.icpNo} hint="选填，显示在页脚与关于页（≤50 字）">
              <input className="input" maxLength={50} disabled={disabled} value={form.icpNo} onChange={(e) => set("icpNo", e.target.value)} />
            </Field>
          </div>
        </AdminCard>

        <AdminCard title="交易规则">
          <div className="grid grid-cols-4 gap-4">
            <Field label="统一运费（元）" required error={errors.shippingFee} hint="0–500 元，最多两位小数，如 8.00">
              <input
                className="input"
                inputMode="decimal"
                disabled={disabled}
                value={form.shippingFee}
                onChange={(e) => set("shippingFee", e.target.value)}
              />
            </Field>
            <Field label="包邮门槛（元）" required error={errors.freeThreshold} hint="设为 0 关闭包邮；满额后运费为 0">
              <input
                className="input"
                inputMode="decimal"
                disabled={disabled}
                value={form.freeThreshold}
                onChange={(e) => set("freeThreshold", e.target.value)}
              />
            </Field>
            <Field label="支付超时时长（分钟）" required error={errors.timeoutMinutes} hint={`5–120 的整数；当前 ${Number.isFinite(timeoutNum) ? timeoutNum : "-"} 分钟，不影响已创建订单`}>
              <input
                className="input"
                type="number"
                min={5}
                max={120}
                disabled={disabled}
                value={form.timeoutMinutes}
                onChange={(e) => set("timeoutMinutes", e.target.value)}
              />
            </Field>
            <Field label="低库存阈值（件）" required error={errors.lowStockThreshold} hint="0–999 的整数；库存 ≤ 阈值时提示低库存">
              <input
                className="input"
                type="number"
                min={0}
                max={999}
                disabled={disabled}
                value={form.lowStockThreshold}
                onChange={(e) => set("lowStockThreshold", e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-page px-3.5 py-2.5 text-xs leading-5 text-ink-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
            运费与包邮门槛以「元」输入，保存时换算为分存储；修改后新提交的订单按新规则计算，已创建订单的金额与支付截止时间保持不变。
          </div>
        </AdminCard>

        <AdminCard title="文案">
          <Field label="免责声明与购买须知" error={errors.disclaimer} hint="支持纯文本与简单 Markdown，显示在「关于与售后」页面；最多 2000 字">
            <textarea
              className="input min-h-[180px] leading-6"
              maxLength={2000}
              disabled={disabled}
              value={form.disclaimer}
              onChange={(e) => set("disclaimer", e.target.value)}
            />
            <div className="mt-1 text-right text-xs text-ink-muted">{form.disclaimer.length}/2000</div>
          </Field>
        </AdminCard>
      </div>

      {isSuper && (
        <div className="fixed inset-x-0 bottom-0 z-20 ml-[220px] border-t border-line bg-white/95 px-6 py-3 backdrop-blur">
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-muted">
              {dirty ? "有未保存的修改" : "当前内容已保存"}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn-ghost border border-line"
                disabled={!dirty || saving}
                onClick={() => {
                  setForm(baseline);
                  setErrors({});
                }}
              >
                放弃修改
              </button>
              <button type="button" className="btn-primary min-w-[112px]" disabled={!dirty || saving} onClick={() => void save()}>
                {saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}
                保存设置
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
