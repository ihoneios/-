import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Input, InputNumber, Skeleton, Tag } from "antd";
import {
  CloudUploadOutlined,
  InfoCircleOutlined,
  LockOutlined,
  PictureOutlined,
  SaveOutlined,
} from "@ant-design/icons";
import { ApiError } from "@/api/http";
import { adminOpsApi } from "@/api/adminOps";
import { adminMsg } from "@/app/admin";
import { AdminPageHead, FieldErr, errorText } from "@/components/admin/AdminShared";
import { assetUrl } from "@/lib/asset";
import { fenToYuanInput, formatYuan, yuanToFen } from "@/lib/money";
import { useAdminAuthStore } from "@/stores/adminAuth";

interface FormState {
  siteName: string;
  logoUrl: string;
  contact: string;
  icpNo: string;
  shippingFee: string;
  freeThreshold: string;
  timeoutMinutes: number | null;
  lowStockThreshold: number | null;
  disclaimer: string;
  presaleNotice: string;
}

const EMPTY_FORM: FormState = {
  siteName: "",
  logoUrl: "",
  contact: "",
  icpNo: "",
  shippingFee: "0.00",
  freeThreshold: "0.00",
  timeoutMinutes: 15,
  lowStockThreshold: 5,
  disclaimer: "",
  presaleNotice: "",
};

const FIELD_TO_KEY: Record<keyof FormState, string> = {
  siteName: "site.name",
  logoUrl: "site.logo_url",
  contact: "shop.contact",
  icpNo: "shop.icp_no",
  shippingFee: "shop.shipping_fee",
  freeThreshold: "shop.free_shipping_threshold",
  timeoutMinutes: "shop.order_timeout_minutes",
  lowStockThreshold: "shop.low_stock_threshold",
  disclaimer: "shop.disclaimer",
  presaleNotice: "shop.presale_notice",
};

const KEY_TO_FIELD: Record<string, keyof FormState> = {};
(Object.keys(FIELD_TO_KEY) as (keyof FormState)[]).forEach((field) => {
  KEY_TO_FIELD[FIELD_TO_KEY[field]] = field;
});

function buildForm(data: Record<string, string | number>): FormState {
  const str = (key: string): string => (typeof data[key] === "string" ? (data[key] as string) : "");
  const cents = (key: string): string =>
    typeof data[key] === "number" ? fenToYuanInput(data[key] as number) : "0.00";
  const int = (key: string, fallback: number): number | null =>
    typeof data[key] === "number" ? (data[key] as number) : fallback;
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
    presaleNotice: str("shop.presale_notice"),
  };
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const isSuper = admin?.role === "super_admin";

  const settingsQuery = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: adminOpsApi.settings,
  });
  const data = settingsQuery.data;

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [baseline, setBaseline] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!data) return;
    const next = buildForm(data);
    setForm(next);
    setBaseline(next);
  }, [data]);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(baseline), [form, baseline]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  };

  const discard = () => {
    setForm(baseline);
    setErrors({});
  };

  const validLogoUrl = (url: string): boolean =>
    url.startsWith("/") || url.startsWith("http://") || url.startsWith("https://");

  const onPickLogo = async (file: File | undefined) => {
    if (!file || !isSuper) return;
    if (file.size > 5 * 1024 * 1024) {
      adminMsg.error("图片不能超过 5 MB，请压缩后再上传");
      return;
    }
    setUploadingLogo(true);
    try {
      const res = await adminOpsApi.uploadImage(file);
      setField("logoUrl", res.url);
      adminMsg.success("Logo 已上传，保存设置后生效");
    } catch (e) {
      adminMsg.error(errorText(e, "Logo 上传失败，请稍后重试"));
    } finally {
      setUploadingLogo(false);
    }
  };

  const save = async () => {
    if (!isSuper || saving) return;
    const fe: Record<string, string> = {};

    const siteName = form.siteName.trim();
    if (!siteName) fe.siteName = "请填写站点名称";
    else if (siteName.length > 30) fe.siteName = "站点名称需为 1–30 个字符";

    const logoUrl = form.logoUrl.trim();
    if (logoUrl) {
      if (logoUrl.length > 500) fe.logoUrl = "Logo 地址过长";
      else if (!validLogoUrl(logoUrl)) fe.logoUrl = "Logo 地址需为站内绝对路径或 http(s) 链接";
    }

    const contact = form.contact.trim();
    if (contact.length > 200) fe.contact = "客服联系方式需为不超过 200 字的文本";
    const icpNo = form.icpNo.trim();
    if (icpNo.length > 50) fe.icpNo = "备案号需为不超过 50 字的文本";
    if (form.disclaimer.length > 2000) fe.disclaimer = "免责声明需为不超过 2000 字的文本";
    if (form.presaleNotice.length > 2000) fe.presaleNotice = "预售说明需为不超过 2000 字的文本";

    const feeFen = yuanToFen(form.shippingFee.trim());
    if (feeFen === null || feeFen < 0 || feeFen > 50000) {
      fe.shippingFee = "统一运费需为 0–500 元，最多两位小数";
    }
    const thresholdFen = yuanToFen(form.freeThreshold.trim());
    if (thresholdFen === null || thresholdFen < 0 || thresholdFen > 5_000_000) {
      fe.freeThreshold = "包邮门槛需为 0–50000 元，最多两位小数";
    }

    const timeout = form.timeoutMinutes;
    if (timeout === null || !Number.isInteger(timeout) || timeout < 5 || timeout > 120) {
      fe.timeoutMinutes = "支付超时时长需为 5–120 的整数";
    }
    const lowStock = form.lowStockThreshold;
    if (lowStock === null || !Number.isInteger(lowStock) || lowStock < 0 || lowStock > 999) {
      fe.lowStockThreshold = "低库存阈值需为 0–999 的整数";
    }

    setErrors(fe);
    if (Object.keys(fe).length > 0) {
      adminMsg.error("请检查表单中标红的字段");
      return;
    }

    const payload: Record<string, string | number> = {
      "site.name": siteName,
      "site.logo_url": logoUrl,
      "shop.shipping_fee": feeFen ?? 0,
      "shop.free_shipping_threshold": thresholdFen ?? 0,
      "shop.order_timeout_minutes": timeout ?? 15,
      "shop.low_stock_threshold": lowStock ?? 5,
      "shop.disclaimer": form.disclaimer,
      "shop.contact": contact,
      "shop.icp_no": icpNo,
      "shop.presale_notice": form.presaleNotice,
    };

    setSaving(true);
    try {
      const saved = await adminOpsApi.updateSettings(payload);
      const next = buildForm(saved);
      setForm(next);
      setBaseline(next);
      setErrors({});
      adminMsg.success("设置已保存，新订单将按新规则计算");
      void queryClient.invalidateQueries({ queryKey: ["admin", "settings"] });
      void queryClient.invalidateQueries({ queryKey: ["public-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["home"] });
    } catch (e) {
      if (e instanceof ApiError && e.code === "SETTING_INVALID") {
        const map: Record<string, string> = {};
        if (Array.isArray(e.details)) {
          for (const d of e.details as { key?: string; msg?: string }[]) {
            const field = d.key ? KEY_TO_FIELD[d.key] : undefined;
            if (field && d.msg) map[field] = d.msg;
          }
        }
        if (Object.keys(map).length > 0) setErrors(map);
        adminMsg.error("保存失败，请检查填写内容");
      } else {
        adminMsg.error(errorText(e, "保存失败，请稍后重试"));
      }
    } finally {
      setSaving(false);
    }
  };

  const feePreview = yuanToFen(form.shippingFee.trim());
  const thresholdPreview = yuanToFen(form.freeThreshold.trim());

  return (
    <div>
      <AdminPageHead
        title="站点设置"
        sub="基础信息、交易规则与前台文案；修改运费 / 包邮门槛后新订单立即按新规则计算，旧订单不受影响"
        extra={
          isSuper ? (
            <>
              <Button onClick={discard} disabled={!dirty || saving}>
                放弃修改
              </Button>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={saving}
                disabled={!dirty}
                onClick={() => void save()}
              >
                保存设置
              </Button>
            </>
          ) : (
            <Tag>只读视图</Tag>
          )
        }
      />

      {!isSuper ? (
        <Alert
          type="warning"
          showIcon
          icon={<LockOutlined />}
          style={{ marginBottom: 16 }}
          message="仅超级管理员可修改，当前为只读视图。"
          description="运营账号可以查看全部站点设置；如需调整运费、包邮门槛、支付超时或站点文案，请使用超级管理员账号登录。"
        />
      ) : null}

      {settingsQuery.isLoading ? (
        <Card className="adm-card">
          <Skeleton active paragraph={{ rows: 10 }} />
        </Card>
      ) : settingsQuery.isError || !data ? (
        <Card className="adm-card">
          <Alert
            type="error"
            showIcon
            message="站点设置加载失败"
            description={errorText(settingsQuery.error, "请稍后重试")}
            action={
              <Button size="small" onClick={() => void settingsQuery.refetch()}>
                重试
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <Card
            className="adm-card"
            title="基础信息"
            extra={<span className="adm-card-extra-muted">前台名称、Logo 与联系信息</span>}
          >
            <div className="adm-form-grid">
              <div className="adm-form-item">
                <label>
                  <span className="req">*</span>站点名称
                </label>
                <Input
                  maxLength={30}
                  showCount
                  disabled={!isSuper}
                  placeholder="如：次元小铺"
                  value={form.siteName}
                  onChange={(e) => setField("siteName", e.target.value)}
                />
                <FieldErr msg={errors.siteName} />
                <div className="hint">显示在浏览器标题、前台顶部与页脚（1–30 字）。</div>
              </div>

              <div className="adm-form-item">
                <label>站点 Logo</label>
                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <span
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: 10,
                      overflow: "hidden",
                      background: "#f5f5f5",
                      border: "1px solid #f0f0f0",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flex: "none",
                    }}
                  >
                    {form.logoUrl ? (
                      <img
                        src={assetUrl(form.logoUrl)}
                        alt="站点 Logo"
                        style={{ width: "100%", height: "100%", objectFit: "cover" }}
                      />
                    ) : (
                      <PictureOutlined style={{ fontSize: 22, color: "rgba(0,0,0,.35)" }} />
                    )}
                  </span>
                  {isSuper ? (
                    <>
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="adm-upload-hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          void onPickLogo(file);
                        }}
                      />
                      <Button
                        icon={<CloudUploadOutlined />}
                        loading={uploadingLogo}
                        onClick={() => logoInputRef.current?.click()}
                      >
                        上传 Logo
                      </Button>
                      {form.logoUrl ? (
                        <Button type="link" danger onClick={() => setField("logoUrl", "")}>
                          移除
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </div>
                <FieldErr msg={errors.logoUrl} />
                <div className="hint">
                  建议 1:1 正方形图片，≤5 MB，支持 JPG / PNG / WEBP。
                  {form.logoUrl
                    ? "上传或移除后需点击「保存设置」生效。"
                    : "留空时前台使用默认文字标识。"}
                </div>
              </div>

              <div className="adm-form-item">
                <label>客服联系方式</label>
                <Input.TextArea
                  rows={2}
                  maxLength={200}
                  showCount
                  disabled={!isSuper}
                  placeholder="如：客服邮箱：support@example.com（工作日 10:00–18:00）"
                  value={form.contact}
                  onChange={(e) => setField("contact", e.target.value)}
                />
                <FieldErr msg={errors.contact} />
                <div className="hint">显示在「关于与售后」与前台页脚，可换行（≤200 字）。</div>
              </div>

              <div className="adm-form-item">
                <label>备案号</label>
                <Input
                  maxLength={50}
                  disabled={!isSuper}
                  placeholder="选填，如：某ICP备00000000号-1"
                  value={form.icpNo}
                  onChange={(e) => setField("icpNo", e.target.value)}
                />
                <FieldErr msg={errors.icpNo} />
                <div className="hint">选填，显示在页脚与关于页（≤50 字）。</div>
              </div>
            </div>
          </Card>

          <Card
            className="adm-card"
            title="交易规则"
            extra={<span className="adm-card-extra-muted">修改后对新提交的订单生效</span>}
          >
            <div
              className="adm-form-grid"
              style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}
            >
              <div className="adm-form-item">
                <label>
                  <span className="req">*</span>统一运费（元）
                </label>
                <Input
                  inputMode="decimal"
                  prefix="¥"
                  disabled={!isSuper}
                  value={form.shippingFee}
                  onChange={(e) => setField("shippingFee", e.target.value)}
                />
                <FieldErr msg={errors.shippingFee} />
                <div className="hint">
                  0–500 元，最多两位小数（如 8.00）。
                  {feePreview !== null && feePreview >= 0 && feePreview <= 50000
                    ? `当前：${feePreview === 0 ? "免运费" : formatYuan(feePreview)}。`
                    : null}
                </div>
              </div>

              <div className="adm-form-item">
                <label>
                  <span className="req">*</span>包邮门槛（元）
                </label>
                <Input
                  inputMode="decimal"
                  prefix="¥"
                  disabled={!isSuper}
                  value={form.freeThreshold}
                  onChange={(e) => setField("freeThreshold", e.target.value)}
                />
                <FieldErr msg={errors.freeThreshold} />
                <div className="hint">
                  设为 0 关闭包邮；满额后运费为 0。
                  {thresholdPreview !== null && thresholdPreview >= 0 && thresholdPreview <= 5_000_000
                    ? `当前：${thresholdPreview > 0 ? `满 ${formatYuan(thresholdPreview)} 包邮` : "关闭包邮"}。`
                    : null}
                </div>
              </div>

              <div className="adm-form-item">
                <label>
                  <span className="req">*</span>支付超时时长（分钟）
                </label>
                <InputNumber<number>
                  style={{ width: "100%" }}
                  min={5}
                  max={120}
                  step={1}
                  precision={0}
                  disabled={!isSuper}
                  value={form.timeoutMinutes}
                  onChange={(v) => setField("timeoutMinutes", typeof v === "number" ? v : null)}
                />
                <FieldErr msg={errors.timeoutMinutes} />
                <div className="hint">5–120 的整数；创建订单后开始计时，超时自动取消并回补库存。</div>
              </div>

              <div className="adm-form-item">
                <label>
                  <span className="req">*</span>低库存阈值（件）
                </label>
                <InputNumber<number>
                  style={{ width: "100%" }}
                  min={0}
                  max={999}
                  step={1}
                  precision={0}
                  disabled={!isSuper}
                  value={form.lowStockThreshold}
                  onChange={(v) => setField("lowStockThreshold", typeof v === "number" ? v : null)}
                />
                <FieldErr msg={errors.lowStockThreshold} />
                <div className="hint">0–999 的整数；SKU 库存 ≤ 阈值时在商品列表与看板标记低库存。</div>
              </div>
            </div>

            <div
              style={{
                marginTop: 14,
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                padding: "10px 12px",
                borderRadius: 8,
                background: "#fafafa",
                border: "1px solid #f0f0f0",
                fontSize: 12.5,
                color: "rgba(0,0,0,.55)",
                lineHeight: 1.6,
              }}
            >
              <InfoCircleOutlined style={{ marginTop: 3, color: "#1677ff" }} />
              <span>
                运费与包邮门槛以「元」输入，保存时换算为分存储；修改后新提交的订单按新规则计算，已创建订单的金额与支付截止时间保持不变。
              </span>
            </div>
          </Card>

          <Card
            className="adm-card"
            title="前台文案"
            extra={<span className="adm-card-extra-muted">支持纯文本与简单 Markdown</span>}
          >
            <div className="adm-form-item" style={{ marginBottom: 16 }}>
              <label>免责声明与购买须知</label>
              <Input.TextArea
                rows={6}
                maxLength={2000}
                showCount
                disabled={!isSuper}
                placeholder="显示在「关于与售后」页面，最多 2000 字"
                value={form.disclaimer}
                onChange={(e) => setField("disclaimer", e.target.value)}
              />
              <FieldErr msg={errors.disclaimer} />
              <div className="hint">显示在「关于与售后」页面的免责声明与购买须知；最多 2000 字。</div>
            </div>

            <div className="adm-form-item">
              <label>预售专区说明</label>
              <Input.TextArea
                rows={6}
                maxLength={2000}
                showCount
                disabled={!isSuper}
                placeholder="显示在「预售专区」顶部的预售说明，最多 2000 字"
                value={form.presaleNotice}
                onChange={(e) => setField("presaleNotice", e.target.value)}
              />
              <FieldErr msg={errors.presaleNotice} />
              <div className="hint">显示在「预售专区」顶部说明区域，支持 Markdown；最多 2000 字。</div>
            </div>
          </Card>

          {isSuper ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
                marginBottom: 8,
              }}
            >
              <span
                style={{ fontSize: 12.5, color: dirty ? "#d46b08" : "rgba(0,0,0,.45)" }}
              >
                {dirty ? "有未保存的修改" : "当前内容已保存"}
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <Button onClick={discard} disabled={!dirty || saving}>
                  放弃修改
                </Button>
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  disabled={!dirty}
                  onClick={() => void save()}
                >
                  保存设置
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
