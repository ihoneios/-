import { useEffect, useState } from "react";
import { ApiError } from "@/api/http";
import { addressApi } from "@/api/addresses";
import { Field, Modal, Spinner, Switch } from "@/components/ui";
import { fieldErrorsFromDetails, PHONE_RE, POSTAL_RE } from "@/lib/validation";
import { toast } from "@/stores/toast";
import type { Address, AddressInput } from "@/types";

const EMPTY: AddressInput = {
  receiver_name: "",
  phone: "",
  province: "",
  city: "",
  district: "",
  detail: "",
  postal_code: "",
  is_default: false,
};

export function AddressFormSheet({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial?: Address | null;
  onClose: () => void;
  onSaved: (address: Address) => void;
}) {
  const [form, setForm] = useState<AddressInput>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initial) {
      setForm({
        receiver_name: initial.receiver_name,
        phone: initial.phone,
        province: initial.province,
        city: initial.city,
        district: initial.district,
        detail: initial.detail,
        postal_code: initial.postal_code ?? "",
        is_default: initial.is_default,
      });
    } else {
      setForm(EMPTY);
    }
    setErrors({});
  }, [open, initial]);

  const set = <K extends keyof AddressInput>(key: K, value: AddressInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  };

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    const name = (form.receiver_name || "").trim();
    if (!name) e.receiver_name = "请填写收货人";
    else if (name.length > 30) e.receiver_name = "收货人最多 30 个字";
    if (!PHONE_RE.test((form.phone || "").trim())) e.phone = "请填写正确的 11 位手机号";
    for (const key of ["province", "city", "district"] as const) {
      const v = (form[key] || "").trim();
      if (!v) e[key] = "必填";
      else if (v.length > 30) e[key] = "最多 30 个字";
    }
    const detail = (form.detail || "").trim();
    if (!detail) e.detail = "请填写详细地址";
    else if (detail.length > 120) e.detail = "详细地址最多 120 个字";
    const postal = (form.postal_code || "").trim();
    if (postal && !POSTAL_RE.test(postal)) e.postal_code = "邮编为 6 位数字";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setLoading(true);
    const payload: AddressInput = {
      receiver_name: form.receiver_name.trim(),
      phone: form.phone.trim(),
      province: form.province.trim(),
      city: form.city.trim(),
      district: form.district.trim(),
      detail: form.detail.trim(),
      postal_code: (form.postal_code || "").trim() || null,
      is_default: !!form.is_default,
    };
    try {
      const saved = initial ? await addressApi.update(initial.id, payload) : await addressApi.create(payload);
      toast.success(initial ? "地址已更新" : "地址已添加");
      onSaved(saved);
    } catch (e) {
      if (e instanceof ApiError) {
        const fe = fieldErrorsFromDetails(e.details);
        if (Object.keys(fe).length > 0) setErrors(fe);
        else toast.error(e.message);
      } else {
        toast.error("保存失败，请稍后重试");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "编辑收货地址" : "新增收货地址"}
      variant="sheet"
      footer={
        <>
          <button type="button" className="btn-ghost border border-line" onClick={onClose} disabled={loading}>
            取消
          </button>
          <button type="button" className="btn-primary min-w-[108px]" onClick={() => void submit()} disabled={loading}>
            {loading ? <Spinner className="h-4 w-4" /> : "保存地址"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="收货人" required error={errors.receiver_name}>
            <input
              className="input"
              placeholder="姓名"
              maxLength={30}
              value={form.receiver_name}
              onChange={(e) => set("receiver_name", e.target.value)}
            />
          </Field>
          <Field label="手机号" required error={errors.phone}>
            <input
              className="input"
              inputMode="numeric"
              placeholder="11 位手机号"
              maxLength={11}
              value={form.phone}
              onChange={(e) => set("phone", e.target.value.replace(/\D/g, ""))}
            />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Field label="省" required error={errors.province}>
            <input
              className="input px-2.5"
              placeholder="省 / 直辖市"
              maxLength={30}
              value={form.province}
              onChange={(e) => set("province", e.target.value)}
            />
          </Field>
          <Field label="市" required error={errors.city}>
            <input
              className="input px-2.5"
              placeholder="市"
              maxLength={30}
              value={form.city}
              onChange={(e) => set("city", e.target.value)}
            />
          </Field>
          <Field label="区 / 县" required error={errors.district}>
            <input
              className="input px-2.5"
              placeholder="区 / 县"
              maxLength={30}
              value={form.district}
              onChange={(e) => set("district", e.target.value)}
            />
          </Field>
        </div>
        <Field label="详细地址" required error={errors.detail}>
          <textarea
            className="input min-h-[72px]"
            placeholder="街道、门牌号、楼层房间号等"
            maxLength={120}
            value={form.detail}
            onChange={(e) => set("detail", e.target.value)}
          />
        </Field>
        <Field label="邮政编码" error={errors.postal_code} hint="选填，6 位数字">
          <input
            className="input"
            inputMode="numeric"
            maxLength={6}
            value={form.postal_code ?? ""}
            onChange={(e) => set("postal_code", e.target.value.replace(/\D/g, ""))}
          />
        </Field>
        <div className="flex items-center justify-between rounded-xl bg-page px-3.5 py-3">
          <div>
            <div className="text-sm font-medium">设为默认地址</div>
            <div className="text-xs text-ink-muted">结算时优先使用该地址</div>
          </div>
          <Switch checked={!!form.is_default} onChange={(v) => set("is_default", v)} label="设为默认地址" />
        </div>
      </div>
    </Modal>
  );
}
