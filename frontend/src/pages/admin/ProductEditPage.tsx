import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Check, ImagePlus, Plus, Trash2, X } from "lucide-react";
import { Link, useBlocker, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "@/api/http";
import { adminCatalogApi } from "@/api/adminCatalog";
import { adminOpsApi } from "@/api/adminOps";
import { adminProductApi } from "@/api/adminProducts";
import {
  ConfirmDialog,
  ErrorBlock,
  Field,
  ImageWithFallback,
  Skeleton,
  Spinner,
  Switch,
} from "@/components/ui";
import {
  AdminCard,
  MarkdownEditor,
  MultiImageUploader,
  PageHeader,
} from "@/components/admin/AdminUI";
import {
  PRODUCT_STATUS_LABEL,
  PRODUCT_STATUS_STYLE,
  PRODUCT_TYPE_LABEL,
  SALE_MODE_LABEL,
} from "@/lib/constants";
import { fenToYuanInput, yuanToFen } from "@/lib/money";
import { formatDateTime, todayLocal } from "@/lib/time";
import { toast } from "@/stores/toast";
import type {
  AdminProductDetail,
  ProductStatus,
  ProductType,
  ProductUpsertPayload,
  SaleMode,
  SkuAdmin,
} from "@/types/admin";

// ---------------------------------------------------------------------------
// 草稿模型
// ---------------------------------------------------------------------------
interface SpecDraft {
  id?: number | null;
  name: string;
  values: string[];
  input: string;
  /** 维度名被清空时保留的原名称，用于继续匹配旧 SKU 行 */
  legacyName?: string;
}

interface SkuDraft {
  key: string;
  id?: number | null;
  spec_values: Record<string, string>;
  price: string;
  original_price: string;
  stock: string;
  unlimited_stock: boolean;
  image_url: string;
  sku_code: string;
  is_active: boolean;
}

interface ProductForm {
  title: string;
  subtitle: string;
  product_type: ProductType;
  sale_mode: SaleMode;
  category_id: string;
  ip_id: string;
  character_id: string;
  studio_name: string;
  images: string[];
  description: string;
  purchase_notice: string;
  estimated_ship_at: string;
  is_featured: boolean;
  sort_weight: string;
  tag_ids: number[];
}

const EMPTY_FORM: ProductForm = {
  title: "",
  subtitle: "",
  product_type: "doujin",
  sale_mode: "in_stock",
  category_id: "",
  ip_id: "",
  character_id: "",
  studio_name: "",
  images: [],
  description: "",
  purchase_notice: "",
  estimated_ship_at: "",
  is_featured: false,
  sort_weight: "0",
  tag_ids: [],
};

let skuSeq = 0;
function nextSkuKey(): string {
  skuSeq += 1;
  return `draft-sku-${skuSeq}`;
}

function blankSku(spec_values: Record<string, string>, price = "", stock = "0"): SkuDraft {
  return {
    key: nextSkuKey(),
    id: null,
    spec_values,
    price,
    original_price: "",
    stock,
    unlimited_stock: false,
    image_url: "",
    sku_code: "",
    is_active: true,
  };
}

function cartesian(lists: string[][]): string[][] {
  return lists.reduce<string[][]>((acc, list) => acc.flatMap((prev) => list.map((v) => [...prev, v])), [[]]);
}

function serializeDraft(form: ProductForm, specs: SpecDraft[], skus: SkuDraft[]): string {
  return JSON.stringify({
    form,
    specs: specs.map((s) => ({ id: s.id ?? null, name: s.name.trim(), values: s.values })),
    skus: skus.map((s) => ({
      id: s.id ?? null,
      spec_values: s.spec_values,
      price: s.price.trim(),
      original_price: s.original_price.trim(),
      stock: s.stock.trim(),
      unlimited_stock: s.unlimited_stock,
      image_url: s.image_url,
      sku_code: s.sku_code.trim(),
      is_active: s.is_active,
    })),
  });
}

function allowedImage(file: File): string | null {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "仅支持 JPG / PNG / WEBP 图片";
  if (file.size > 5 * 1024 * 1024) return "图片不能超过 5 MB";
  return null;
}

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

// ---------------------------------------------------------------------------
// SKU 图上传单元格
// ---------------------------------------------------------------------------
function SkuImageCell({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const pick = async (file: File) => {
    const msg = allowedImage(file);
    if (msg) {
      toast.error(msg);
      return;
    }
    setUploading(true);
    try {
      const res = await adminOpsApi.uploadImage(file);
      onChange(res.url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "上传失败");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="relative h-10 w-10 shrink-0">
      {value ? (
        <>
          <ImageWithFallback src={value} alt="SKU 图" className="h-10 w-10 rounded-lg border border-line" />
          <button
            type="button"
            title="更换图片"
            className="absolute inset-0 rounded-lg"
            onClick={() => inputRef.current?.click()}
          />
          <button
            type="button"
            title="清除图片"
            className="absolute -right-1.5 -top-1.5 rounded-full border border-line bg-white p-0.5 text-danger shadow-sm"
            onClick={() => onChange("")}
          >
            <X className="h-3 w-3" />
          </button>
        </>
      ) : (
        <button
          type="button"
          title="上传 SKU 图（选填）"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-dashed border-line bg-page text-ink-muted hover:border-brand hover:text-brand"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}
        </button>
      )}
      {uploading && value && (
        <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/40 text-white">
          <Spinner className="h-4 w-4" />
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void pick(f);
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 页面
// ---------------------------------------------------------------------------
export function ProductEditPage() {
  const { id: idParam } = useParams<{ id: string }>();
  const isEdit = !!idParam;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<ProductForm>(EMPTY_FORM);
  const [specs, setSpecs] = useState<SpecDraft[]>([]);
  const [skus, setSkus] = useState<SkuDraft[]>(() => [blankSku({}, "", "0")]);
  const [hiddenCombos, setHiddenCombos] = useState<Set<string>>(new Set());
  const [productStatus, setProductStatus] = useState<ProductStatus>("draft");
  const [meta, setMeta] = useState<{ updated_at: string | null; published_at: string | null }>({
    updated_at: null,
    published_at: null,
  });
  const [baseline, setBaseline] = useState<string>(() => serializeDraft(EMPTY_FORM, [], [blankSku({}, "", "0")]));
  const [loaded, setLoaded] = useState(!isEdit);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<null | "draft" | "publish" | "save">(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<"on_sale" | "off_sale" | null>(null);
  const [removeSpecIdx, setRemoveSpecIdx] = useState<number | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);

  const [batchPrice, setBatchPrice] = useState("");
  const [batchStock, setBatchStock] = useState("");
  const [batchUnlimited, setBatchUnlimited] = useState<"keep" | "on" | "off">("keep");

  const initializedRef = useRef<string | null>(null);
  const originalShipAtRef = useRef<string | null>(null);
  const skipBlockRef = useRef(false);

  const basicRef = useRef<HTMLDivElement>(null);
  const imagesRef = useRef<HTMLDivElement>(null);
  const descRef = useRef<HTMLDivElement>(null);
  const skuRef = useRef<HTMLDivElement>(null);
  const displayRef = useRef<HTMLDivElement>(null);

  // ------------------------------ 数据加载 ------------------------------
  const productQuery = useQuery({
    queryKey: ["admin-product", idParam],
    queryFn: () => adminProductApi.get(idParam as string),
    enabled: isEdit,
    retry: false,
  });

  const { data: categories } = useQuery({ queryKey: ["admin-categories"], queryFn: adminCatalogApi.categories });
  const { data: ips } = useQuery({ queryKey: ["admin-ips"], queryFn: () => adminCatalogApi.ips() });
  const { data: tags } = useQuery({ queryKey: ["admin-tags"], queryFn: adminCatalogApi.tags });

  const applyProduct = (p: AdminProductDetail) => {
    const nextForm: ProductForm = {
      title: p.title,
      subtitle: p.subtitle ?? "",
      product_type: p.product_type,
      sale_mode: p.sale_mode,
      category_id: String(p.category?.id ?? ""),
      ip_id: p.ip ? String(p.ip.id) : "",
      character_id: p.character ? String(p.character.id) : "",
      studio_name: p.studio_name ?? "",
      images: [...p.images],
      description: p.description ?? "",
      purchase_notice: p.purchase_notice ?? "",
      estimated_ship_at: p.estimated_ship_at ?? "",
      is_featured: p.is_featured,
      sort_weight: String(p.sort_weight ?? 0),
      tag_ids: p.tags.map((t) => t.id),
    };
    const nextSpecs: SpecDraft[] = [...p.specs]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => ({ id: s.id, name: s.name, values: [...s.values], input: "" }));
    const combos =
      nextSpecs.length > 0 && nextSpecs.every((s) => s.values.length > 0)
        ? cartesian(nextSpecs.map((s) => s.values))
        : [[]];

    const byKey = new Map<string, SkuAdmin>();
    for (const sku of p.skus) {
      const vals = nextSpecs.map((s) => sku.spec_values[s.name]);
      if (vals.some((v) => v === undefined)) continue;
      const key = JSON.stringify(vals);
      const prev = byKey.get(key);
      if (!prev || (!prev.is_active && sku.is_active)) byKey.set(key, sku);
    }

    const nextSkus: SkuDraft[] = combos.map((vals) => {
      const key = JSON.stringify(vals);
      const found = byKey.get(key);
      const spec_values = Object.fromEntries(nextSpecs.map((s, i) => [s.name, vals[i]]));
      if (!found) return blankSku(spec_values, "", "0");
      return {
        key: `db-${found.id}`,
        id: found.id,
        spec_values,
        price: fenToYuanInput(found.price),
        original_price: found.original_price != null ? fenToYuanInput(found.original_price) : "",
        stock: String(found.stock),
        unlimited_stock: found.unlimited_stock,
        image_url: found.image_url ?? "",
        sku_code: found.sku_code ?? "",
        is_active: found.is_active,
      };
    });
    if (nextSkus.length === 0) nextSkus.push(blankSku({}, "", "0"));

    originalShipAtRef.current = p.estimated_ship_at ?? null;
    setForm(nextForm);
    setSpecs(nextSpecs);
    setSkus(nextSkus);
    setHiddenCombos(new Set());
    setProductStatus(p.status);
    setMeta({ updated_at: p.updated_at, published_at: p.published_at });
    setBaseline(serializeDraft(nextForm, nextSpecs, nextSkus));
    setErrors({});
    setLoaded(true);
  };

  useEffect(() => {
    const p = productQuery.data;
    if (!p) return;
    if (initializedRef.current === String(p.id)) return;
    initializedRef.current = String(p.id);
    applyProduct(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productQuery.data]);

  const snapshot = useMemo(() => serializeDraft(form, specs, skus), [form, specs, skus]);
  const dirty = loaded && snapshot !== baseline;

  // 离开页面确认
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !skipBlockRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state === "blocked") setLeaveOpen(true);
  }, [blocker.state]);

  // ------------------------------ 派生数据 ------------------------------
  const categoryOptions = useMemo(() => {
    const list = categories ?? [];
    const tops = list.filter((c) => c.parent_id === null).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const opts: { id: number; label: string; inactive: boolean }[] = [];
    const used = new Set<number>();
    for (const t of tops) {
      opts.push({ id: t.id, label: t.name, inactive: !t.is_active });
      used.add(t.id);
      const children = list
        .filter((c) => c.parent_id === t.id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
      for (const ch of children) {
        const parentInactive = !t.is_active;
        opts.push({
          id: ch.id,
          label: `　└ ${ch.name}${ch.is_active ? "" : "（已停用）"}${parentInactive ? "（上级已停用）" : ""}`,
          inactive: !ch.is_active || parentInactive,
        });
        used.add(ch.id);
      }
    }
    for (const c of list) {
      if (!used.has(c.id)) opts.push({ id: c.id, label: c.name, inactive: !c.is_active });
    }
    return opts;
  }, [categories]);

  const selectedCategory = useMemo(
    () => (categories ?? []).find((c) => String(c.id) === form.category_id) ?? null,
    [categories, form.category_id],
  );

  const selectedIp = useMemo(
    () => (ips ?? []).find((ip) => String(ip.id) === form.ip_id) ?? null,
    [ips, form.ip_id],
  );

  const characterOptions = useMemo(() => {
    const list = selectedIp?.characters ?? [];
    return list.filter((c) => c.is_active || String(c.id) === form.character_id);
  }, [selectedIp, form.character_id]);

  const activeSkuCount = skus.filter((s) => s.is_active).length;
  const checklist = [
    { label: "已填写商品标题与所属分类", ok: !!form.title.trim() && !!form.category_id },
    { label: "至少上传 1 张商品图", ok: form.images.length > 0 },
    { label: "已生成至少 1 个 SKU", ok: skus.length > 0 },
    { label: "至少 1 个启用的 SKU 且价格有效", ok: skus.some((s) => s.is_active && (yuanToFen(s.price) ?? 0) > 0) },
    {
      label: "预售商品已填写预计发货日期",
      ok: form.sale_mode !== "presale" || !!form.estimated_ship_at,
    },
  ];
  const canPublishNow = checklist.every((c) => c.ok);

  // ------------------------------ 规格与 SKU 联动 ------------------------------
  const applySpecs = (nextSpecs: SpecDraft[], nextRows: SkuDraft[]) => {
    const trimmed = nextSpecs.map((s) => ({ ...s, name: s.name.trim() }));
    if (trimmed.length === 0) {
      const first = nextRows[0];
      const single: SkuDraft = first ? { ...first, spec_values: {} } : blankSku({}, "", "0");
      setSpecs([]);
      setSkus([single]);
      setHiddenCombos(new Set());
      return;
    }
    const names = trimmed.map((s) => s.name);
    const complete =
      names.every((n) => n.length > 0) &&
      trimmed.every((s) => s.values.length > 0) &&
      new Set(names).size === names.length;
    setSpecs(nextSpecs);
    if (!complete) return;

    const allCombos = cartesian(trimmed.map((s) => s.values));
    const combos = allCombos.filter((vals) => !hiddenCombos.has(JSON.stringify(vals)));
    const pool = new Map<string, SkuDraft>();
    for (const r of nextRows) {
      const key = JSON.stringify(
        trimmed.map((s) => r.spec_values[s.name] ?? (s.legacyName ? (r.spec_values[s.legacyName] ?? "") : "")),
      );
      if (!pool.has(key)) pool.set(key, r);
    }
    const basePrice = nextRows.find((r) => r.price.trim() !== "")?.price ?? "";
    const baseStock = nextRows.find((r) => r.stock.trim() !== "")?.stock ?? "0";
    const out = combos.map((vals) => {
      const key = JSON.stringify(vals);
      const found = pool.get(key);
      const spec_values = Object.fromEntries(names.map((n, i) => [n, vals[i]]));
      if (found) return { ...found, spec_values };
      return blankSku(spec_values, basePrice, baseStock);
    });
    setSkus(out.length > 0 ? out : [blankSku(Object.fromEntries(names.map((n, i) => [n, allCombos[0]?.[i] ?? ""])), basePrice, baseStock)]);

    if (hiddenCombos.size > 0) {
      const valid = new Set(allCombos.map((v) => JSON.stringify(v)));
      setHiddenCombos(new Set([...hiddenCombos].filter((k) => valid.has(k))));
    }
  };

  const addSpec = () => {
    if (specs.length >= 2) {
      toast.info("最多添加 2 个规格维度");
      return;
    }
    applySpecs([...specs, { id: null, name: "", values: [], input: "" }], skus);
  };

  const renameSpec = (idx: number, rawName: string) => {
    const spec = specs[idx];
    const prevName = spec.name.trim();
    const newName = rawName.trim();
    const nameTaken = newName !== "" && specs.some((s, i) => i !== idx && s.name.trim() === newName);
    let nextRows = skus;
    let legacyName = spec.legacyName;
    if (newName === "") {
      legacyName = prevName || spec.legacyName;
    } else if (!nameTaken && prevName !== newName) {
      const source = prevName || spec.legacyName || "";
      if (source) {
        nextRows = skus.map((r) => {
          if (!(source in r.spec_values)) return r;
          const rec = { ...r.spec_values };
          const v = rec[source];
          delete rec[source];
          rec[newName] = v;
          return { ...r, spec_values: rec };
        });
      }
      legacyName = undefined;
    }
    const nextSpecs = specs.map((s, i) => (i === idx ? { ...s, name: rawName, legacyName } : s));
    applySpecs(nextSpecs, nextRows);
  };

  const addSpecValue = (idx: number) => {
    const spec = specs[idx];
    if (!spec.name.trim()) {
      toast.error("请先填写规格维度名称");
      return;
    }
    const value = spec.input.trim();
    if (!value) return;
    if (value.length > 20) {
      toast.error("规格值最多 20 个字");
      return;
    }
    if (spec.values.includes(value)) {
      toast.error("该规格值已存在");
      return;
    }
    if (spec.values.length >= 10) {
      toast.error("每个规格维度最多 10 个规格值");
      return;
    }
    const nextSpecs = specs.map((s, i) => (i === idx ? { ...s, values: [...s.values, value], input: "" } : s));
    applySpecs(nextSpecs, skus);
  };

  const removeSpecValue = (idx: number, value: string) => {
    const nextSpecs = specs.map((s, i) => (i === idx ? { ...s, values: s.values.filter((v) => v !== value) } : s));
    applySpecs(nextSpecs, skus);
  };

  const confirmRemoveSpec = () => {
    if (removeSpecIdx === null) return;
    const spec = specs[removeSpecIdx];
    const key1 = spec.name.trim();
    const key2 = spec.legacyName;
    const nextRows = skus.map((r) => {
      const rec = { ...r.spec_values };
      if (key1) delete rec[key1];
      if (key2) delete rec[key2];
      return { ...r, spec_values: rec };
    });
    applySpecs(
      specs.filter((_, i) => i !== removeSpecIdx),
      nextRows,
    );
    setRemoveSpecIdx(null);
  };

  const updateSku = (idx: number, patch: Partial<SkuDraft>) => {
    setSkus((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const removeSkuRow = (idx: number) => {
    if (skus.length <= 1) {
      toast.info("至少保留 1 个 SKU");
      return;
    }
    const row = skus[idx];
    if (specs.length > 0) {
      const vals = specs.map((s) => {
        const n = s.name.trim();
        return row.spec_values[n] ?? (s.legacyName ? row.spec_values[s.legacyName] : undefined);
      });
      if (vals.every((v) => v !== undefined)) {
        const k = JSON.stringify(vals);
        setHiddenCombos((prev) => new Set(prev).add(k));
      }
    }
    setSkus((prev) => prev.filter((_, i) => i !== idx));
  };

  const applyBatch = () => {
    if (!batchPrice.trim() && !batchStock.trim() && batchUnlimited === "keep") {
      toast.info("请填写要批量应用的价格、库存或不限库存");
      return;
    }
    let priceFen: number | null = null;
    if (batchPrice.trim()) {
      priceFen = yuanToFen(batchPrice);
      if (priceFen === null || priceFen < 1 || priceFen > 9_999_999) {
        toast.error("批量价格需为 0.01–99999.99 元，最多两位小数");
        return;
      }
    }
    let stockNum: number | null = null;
    if (batchStock.trim()) {
      stockNum = Number(batchStock.trim());
      if (!Number.isInteger(stockNum) || stockNum < 0 || stockNum > 999_999) {
        toast.error("批量库存需为 0–999999 的整数");
        return;
      }
    }
    setSkus((prev) =>
      prev.map((s) => ({
        ...s,
        price: priceFen !== null ? fenToYuanInput(priceFen) : s.price,
        stock: stockNum !== null ? String(stockNum) : s.stock,
        unlimited_stock: batchUnlimited === "on" ? true : batchUnlimited === "off" ? false : s.unlimited_stock,
      })),
    );
    toast.success("已批量应用到全部 SKU");
  };

  // ------------------------------ 校验与保存 ------------------------------
  const validate = (publish: boolean): Record<string, string> => {
    const fe: Record<string, string> = {};
    if (!form.title.trim()) fe.title = "请填写商品标题";
    else if (form.title.trim().length > 60) fe.title = "标题最多 60 个字";
    if (form.subtitle.trim().length > 100) fe.subtitle = "副标题最多 100 个字";
    if (form.studio_name.trim().length > 50) fe.studio_name = "社团 / 画师最多 50 个字";
    if (!form.category_id) fe.category_id = "请选择所属分类";
    else if (selectedCategory && !selectedCategory.is_active && (publish || productStatus === "on_sale")) {
      fe.category_id = "所属分类已停用，请先启用分类";
    }
    if (form.character_id && !form.ip_id) fe.character_id = "选择角色前需先选择所属 IP";
    if (form.description.length > 20000) fe.description = "商品描述最多 20000 字";
    if (form.purchase_notice.length > 2000) fe.purchase_notice = "购买须知最多 2000 字";
    const weight = Number(form.sort_weight);
    if (!form.sort_weight.trim() || !Number.isInteger(weight) || weight < 0 || weight > 9999) {
      fe.sort_weight = "排序权重需为 0–9999 的整数";
    }
    if (form.images.length > 10) fe.images = "最多上传 10 张图片";
    if ((publish || productStatus === "on_sale") && form.images.length === 0) {
      fe.images = "上架商品至少需要 1 张商品图";
    }
    if (form.sale_mode === "presale") {
      if (!form.estimated_ship_at) {
        fe.estimated_ship_at = "预售商品必须填写预计发货日期";
      } else {
        const minDate = todayLocal(1);
        const unchanged = isEdit && originalShipAtRef.current !== null && form.estimated_ship_at === originalShipAtRef.current;
        if (!unchanged && form.estimated_ship_at < minDate) {
          fe.estimated_ship_at = "预计发货日期不能早于明天";
        }
      }
    }

    if (specs.length > 2) fe.specs = "最多添加 2 个规格维度";
    const specNames: string[] = [];
    specs.forEach((s, i) => {
      const name = s.name.trim();
      if (!name) fe[`specs.${i}.name`] = "请填写规格维度名称";
      else if (name.length > 20) fe[`specs.${i}.name`] = "维度名称最多 20 个字";
      else if (specNames.includes(name)) fe[`specs.${i}.name`] = "规格维度名称不能重复";
      else specNames.push(name);
      if (s.values.length === 0) fe[`specs.${i}.values`] = "请至少添加 1 个规格值";
      else if (s.values.length > 10) fe[`specs.${i}.values`] = "每个维度最多 10 个规格值";
      else if (s.values.some((v) => !v.trim() || v.length > 20)) fe[`specs.${i}.values`] = "规格值需为 1–20 个字";
    });

    if (skus.length === 0) fe.skus = "至少需要 1 个 SKU";
    else if (skus.length > 100) fe.skus = "SKU 数量不能超过 100 个";
    const seen = new Set<string>();
    skus.forEach((s, i) => {
      const priceFen = yuanToFen(s.price);
      if (s.price.trim() === "") fe[`skus.${i}.price`] = "请填写价格";
      else if (priceFen === null || priceFen < 1 || priceFen > 9_999_999) {
        fe[`skus.${i}.price`] = "价格需为 0.01–99999.99 元";
      }
      const origRaw = s.original_price.trim();
      if (origRaw) {
        const origFen = yuanToFen(origRaw);
        if (origFen === null || origFen < 1 || origFen > 99_999_999) {
          fe[`skus.${i}.original_price`] = "划线价格式不正确";
        } else if (priceFen !== null && origFen <= priceFen) {
          fe[`skus.${i}.original_price`] = "划线价需高于价格";
        }
      }
      const stockRaw = s.stock.trim();
      const stockNum = Number(stockRaw);
      if (stockRaw === "" || !Number.isInteger(stockNum) || stockNum < 0 || stockNum > 999_999) {
        fe[`skus.${i}.stock`] = "库存需为 0–999999 的整数";
      }
      if (s.sku_code.trim().length > 50) fe[`skus.${i}.sku_code`] = "商家编码最多 50 个字";
      if (specs.length > 0) {
        const vals = specs.map((sp) => s.spec_values[sp.name.trim()] ?? "");
        if (vals.some((v) => !v)) {
          fe[`skus.${i}.spec_values`] = "规格组合不完整";
        } else {
          const combo = vals.join("|");
          if (seen.has(combo)) fe[`skus.${i}.spec_values`] = "规格组合重复";
          seen.add(combo);
        }
      }
    });
    if ((publish || productStatus === "on_sale") && !skus.some((s) => s.is_active)) {
      fe.skus = fe.skus ?? "上架至少需要 1 个启用的 SKU";
    }
    if (form.tag_ids.length > 20) fe.tags = "最多选择 20 个标签";
    return fe;
  };

  const scrollToError = (errs: Record<string, string>) => {
    const keys = Object.keys(errs);
    if (keys.length === 0) return;
    const sectionOf = (k: string) => {
      if (k === "images") return imagesRef;
      if (k === "description" || k === "purchase_notice") return descRef;
      if (k === "specs" || k.startsWith("specs.") || k === "skus" || k.startsWith("skus.")) return skuRef;
      if (k === "is_featured" || k === "sort_weight" || k === "tags") return displayRef;
      return basicRef;
    };
    const order = [basicRef, imagesRef, descRef, skuRef, displayRef];
    const target = order.find((r) => keys.some((k) => sectionOf(k) === r));
    target?.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleApiError = (e: unknown) => {
    if (e instanceof ApiError) {
      const fe: Record<string, string> = {};
      if (Array.isArray(e.details)) {
        for (const item of e.details) {
          if (item && typeof item === "object") {
            const rec = item as Record<string, unknown>;
            const raw = String(rec.field ?? rec.key ?? "");
            const msg = String(rec.msg ?? "");
            if (!raw || !msg) continue;
            const field = raw.replace(/^body\./, "");
            fe[field] = fe[field] ? `${fe[field]}；${msg}` : msg;
          }
        }
      }
      if (Object.keys(fe).length > 0) {
        setErrors(fe);
        scrollToError(fe);
        toast.error(e.message || "保存失败，请检查表单");
      } else {
        toast.error(e.message || "保存失败，请稍后重试");
      }
      return;
    }
    toast.error("保存失败，请稍后重试");
  };

  const buildPayload = (status?: "draft" | "on_sale"): ProductUpsertPayload => ({
    title: form.title.trim(),
    subtitle: form.subtitle.trim() || null,
    product_type: form.product_type,
    sale_mode: form.sale_mode,
    category_id: Number(form.category_id),
    ip_id: form.ip_id ? Number(form.ip_id) : null,
    character_id: form.character_id ? Number(form.character_id) : null,
    studio_name: form.studio_name.trim() || null,
    images: form.images.map((url, idx) => ({ url, sort_order: idx })),
    description: form.description.trim() ? form.description : null,
    purchase_notice: form.purchase_notice.trim() || null,
    estimated_ship_at: form.sale_mode === "presale" ? form.estimated_ship_at || null : null,
    is_featured: form.is_featured,
    sort_weight: Number(form.sort_weight) || 0,
    specs: specs.map((s, idx) => ({
      id: s.id ?? null,
      name: s.name.trim(),
      values: s.values,
      sort_order: idx,
    })),
    skus: skus.map((s, idx) => ({
      id: s.id ?? null,
      spec_values: s.spec_values,
      price: yuanToFen(s.price) ?? 0,
      original_price: s.original_price.trim() ? yuanToFen(s.original_price) : null,
      stock: Number(s.stock) || 0,
      unlimited_stock: s.unlimited_stock,
      image_url: s.image_url || null,
      sku_code: s.sku_code.trim() || null,
      is_active: s.is_active,
      sort_order: idx,
    })),
    tag_ids: form.tag_ids,
    ...(status ? { status } : {}),
  });

  const invalidateProductCaches = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-products"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["home"] }),
    ]);
  };

  const save = async (mode: "draft" | "publish" | "save") => {
    if (saving) return;
    const publishNew = mode === "publish" && !isEdit;
    const fe = validate(publishNew);
    setErrors(fe);
    if (Object.keys(fe).length > 0) {
      scrollToError(fe);
      toast.error("请检查标红的字段后再保存");
      return;
    }
    setSaving(mode);
    try {
      if (isEdit) {
        const updated = await adminProductApi.update(idParam as string, buildPayload());
        initializedRef.current = String(updated.id);
        applyProduct(updated);
        setProductStatus(updated.status);
        toast.success("商品已保存");
        void invalidateProductCaches();
      } else {
        const created = await adminProductApi.create(buildPayload(mode === "publish" ? "on_sale" : "draft"));
        toast.success(mode === "publish" ? "商品已创建并上架" : "草稿已保存");
        skipBlockRef.current = true;
        setBaseline(snapshot);
        initializedRef.current = String(created.id);
        applyProduct(created);
        void invalidateProductCaches();
        navigate(`/admin/products/${created.id}/edit`, { replace: true });
        skipBlockRef.current = false;
      }
    } catch (e) {
      handleApiError(e);
    } finally {
      setSaving(null);
    }
  };

  const changeStatus = async () => {
    if (!pendingStatus || !isEdit) return;
    setStatusBusy(true);
    try {
      const updated = await adminProductApi.updateStatus(idParam as string, pendingStatus);
      initializedRef.current = String(updated.id);
      applyProduct(updated);
      toast.success(pendingStatus === "on_sale" ? "商品已上架" : "商品已下架");
      setPendingStatus(null);
      void invalidateProductCaches();
    } catch (e) {
      setPendingStatus(null);
      if (e instanceof ApiError && Array.isArray(e.details) && e.details.length > 0) {
        const fe: Record<string, string> = {};
        for (const item of e.details) {
          if (item && typeof item === "object") {
            const rec = item as Record<string, unknown>;
            const field = String(rec.field ?? rec.key ?? "").replace(/^body\./, "");
            const msg = String(rec.msg ?? "");
            if (field && msg) fe[field] = fe[field] ? `${fe[field]}；${msg}` : msg;
          }
        }
        setErrors(fe);
        scrollToError(fe);
        toast.error(e.message || "上架失败，请检查商品信息");
      } else {
        toast.error(e instanceof ApiError ? e.message : "操作失败，请稍后重试");
      }
    } finally {
      setStatusBusy(false);
    }
  };

  // ------------------------------ 渲染：异常 / 加载 ------------------------------
  if (isEdit && productQuery.isError) {
    const notFound = productQuery.error instanceof ApiError && productQuery.error.status === 404;
    return (
      <div>
        <PageHeader title="编辑商品" backTo={{ to: "/admin/products", label: "返回商品列表" }} />
        <AdminCard>
          <ErrorBlock
            message={notFound ? "商品不存在或已被删除" : "商品加载失败"}
            onRetry={notFound ? undefined : () => void productQuery.refetch()}
          />
        </AdminCard>
      </div>
    );
  }

  if (!loaded) {
    return (
      <div>
        <PageHeader title="编辑商品" backTo={{ to: "/admin/products", label: "返回商品列表" }} />
        <div className="grid grid-cols-[minmax(0,1fr)_280px] items-start gap-4">
          <div className="space-y-4">
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-96 w-full" />
          </div>
          <Skeleton className="h-80 w-full" />
        </div>
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;

  const updateForm = <K extends keyof ProductForm>(key: K, value: ProductForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const toggleTag = (tagId: number) => {
    setForm((prev) => ({
      ...prev,
      tag_ids: prev.tag_ids.includes(tagId) ? prev.tag_ids.filter((t) => t !== tagId) : [...prev.tag_ids, tagId],
    }));
  };

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {isEdit ? "编辑商品" : "新建商品"}
            <span className={`chip ${PRODUCT_STATUS_STYLE[productStatus]}`}>{PRODUCT_STATUS_LABEL[productStatus]}</span>
          </span>
        }
        backTo={{ to: "/admin/products", label: "返回商品列表" }}
      />

      {errorCount > 0 && (
        <div className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
          表单还有 {errorCount} 处需要修正，请查看下方标红提示。
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)_280px] items-start gap-4">
        {/* 左侧主表单 */}
        <div className="space-y-4">
          {/* 分组 1 基本信息 */}
          <div ref={basicRef} className="scroll-mt-24">
            <AdminCard title="基本信息">
              <div className="grid grid-cols-2 gap-4">
                <Field
                  label="商品标题"
                  required
                  error={errors.title}
                  hint={`${form.title.trim().length}/60`}
                  className="col-span-2"
                >
                  <input
                    className={clsx("input", errors.title && "border-danger")}
                    maxLength={60}
                    placeholder="如：星野爱 亚克力立牌 限定版"
                    value={form.title}
                    onChange={(e) => updateForm("title", e.target.value)}
                  />
                </Field>
                <Field label="副标题" error={errors.subtitle} hint={`${form.subtitle.trim().length}/100（选填）`} className="col-span-2">
                  <input
                    className={clsx("input", errors.subtitle && "border-danger")}
                    maxLength={100}
                    placeholder="用于列表与详情页的补充说明"
                    value={form.subtitle}
                    onChange={(e) => updateForm("subtitle", e.target.value)}
                  />
                </Field>

                <Field label="所属分类" required error={errors.category_id}>
                  <select
                    className={clsx("input", errors.category_id && "border-danger")}
                    value={form.category_id}
                    onChange={(e) => updateForm("category_id", e.target.value)}
                  >
                    <option value="">请选择分类</option>
                    {categoryOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                        {c.inactive ? "（已停用）" : ""}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="所属 IP" error={errors.ip_id} hint="选填；选择后可进一步选择角色">
                  <select
                    className={clsx("input", errors.ip_id && "border-danger")}
                    value={form.ip_id}
                    onChange={(e) => {
                      const nextIp = e.target.value;
                      const ip = (ips ?? []).find((x) => String(x.id) === nextIp);
                      const keepChar = ip?.characters.some((c) => String(c.id) === form.character_id) ?? false;
                      setForm((prev) => ({
                        ...prev,
                        ip_id: nextIp,
                        character_id: keepChar ? prev.character_id : "",
                      }));
                    }}
                  >
                    <option value="">不关联 IP</option>
                    {(ips ?? []).map((ip) => (
                      <option key={ip.id} value={ip.id}>
                        {ip.name}
                        {ip.is_active ? "" : "（已停用）"}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="角色" error={errors.character_id} hint={form.ip_id ? undefined : "请先选择所属 IP"}>
                  <select
                    className={clsx("input", errors.character_id && "border-danger")}
                    value={form.character_id}
                    disabled={!form.ip_id}
                    onChange={(e) => updateForm("character_id", e.target.value)}
                  >
                    <option value="">不关联角色</option>
                    {characterOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.is_active ? "" : "（已停用）"}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="社团 / 画师" error={errors.studio_name}>
                  <input
                    className={clsx("input", errors.studio_name && "border-danger")}
                    maxLength={50}
                    placeholder="选填，如：某某工作室"
                    value={form.studio_name}
                    onChange={(e) => updateForm("studio_name", e.target.value)}
                  />
                </Field>

                <Field label="商品类型" required>
                  <div className="flex gap-2">
                    {(Object.keys(PRODUCT_TYPE_LABEL) as ProductType[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => updateForm("product_type", t)}
                        className={clsx(
                          "flex-1 rounded-xl border px-3 py-2 text-sm transition",
                          form.product_type === t
                            ? "border-brand bg-brand-soft font-medium text-brand"
                            : "border-line bg-white text-ink-muted hover:border-brand/50",
                        )}
                      >
                        {PRODUCT_TYPE_LABEL[t]}
                      </button>
                    ))}
                  </div>
                </Field>

                <Field label="售卖方式" required>
                  <div className="flex gap-2">
                    {(Object.keys(SALE_MODE_LABEL) as SaleMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateForm("sale_mode", m)}
                        className={clsx(
                          "flex-1 rounded-xl border px-3 py-2 text-sm transition",
                          form.sale_mode === m
                            ? "border-brand bg-brand-soft font-medium text-brand"
                            : "border-line bg-white text-ink-muted hover:border-brand/50",
                        )}
                      >
                        {SALE_MODE_LABEL[m]}
                      </button>
                    ))}
                  </div>
                </Field>

                {form.sale_mode === "presale" && (
                  <Field
                    label="预计发货日期"
                    required
                    error={errors.estimated_ship_at}
                    hint="最早可选明天；前台会据此展示「预计 X 月发货」"
                    className="col-span-2"
                  >
                    <input
                      type="date"
                      className={clsx("input max-w-[220px]", errors.estimated_ship_at && "border-danger")}
                      min={todayLocal(1)}
                      value={form.estimated_ship_at}
                      onChange={(e) => updateForm("estimated_ship_at", e.target.value)}
                    />
                  </Field>
                )}

                <Field label="商品标签" error={errors.tags} hint={`已选 ${form.tag_ids.length}/20（选填）`} className="col-span-2">
                  {tags && tags.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {tags.map((t) => {
                        const active = form.tag_ids.includes(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => toggleTag(t.id)}
                            className={clsx(
                              "rounded-full border px-3 py-1 text-xs transition",
                              active
                                ? "border-brand bg-brand-soft font-medium text-brand"
                                : "border-line bg-white text-ink-muted hover:border-brand/50",
                            )}
                          >
                            {t.name}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-sm text-ink-muted">暂无标签，可在「标签管理」中新增</div>
                  )}
                </Field>
              </div>
            </AdminCard>
          </div>

          {/* 分组 2 图片 */}
          <div ref={imagesRef} className="scroll-mt-24">
            <AdminCard title="商品图片">
              <MultiImageUploader value={form.images} onChange={(urls) => updateForm("images", urls)} max={10} />
              {errors.images && <div className="field-error">{errors.images}</div>}
            </AdminCard>
          </div>

          {/* 分组 3 描述与须知 */}
          <div ref={descRef} className="scroll-mt-24">
            <AdminCard title="描述与须知">
              <div className="space-y-4">
                <Field label="商品描述（支持 Markdown）" error={errors.description}>
                  <MarkdownEditor
                    value={form.description}
                    onChange={(v) => updateForm("description", v)}
                    maxLength={20000}
                    rows={12}
                    placeholder="介绍商品材质、尺寸、工艺、版权信息等，支持 Markdown 语法"
                  />
                </Field>
                <Field
                  label="购买须知"
                  error={errors.purchase_notice}
                  hint={`${form.purchase_notice.length}/2000（纯文本，展示在详情页「购买须知」区域）`}
                >
                  <textarea
                    className={clsx("input min-h-[120px]", errors.purchase_notice && "border-danger")}
                    rows={5}
                    maxLength={2000}
                    placeholder="如：预售商品预计发货时间、同人制品色差说明、售后规则等"
                    value={form.purchase_notice}
                    onChange={(e) => updateForm("purchase_notice", e.target.value)}
                  />
                </Field>
              </div>
            </AdminCard>
          </div>

          {/* 分组 4 规格与 SKU */}
          <div ref={skuRef} className="scroll-mt-24">
            <AdminCard
              title="规格与 SKU"
              actions={
                <button type="button" className="btn-outline min-h-[34px] px-3 text-xs" onClick={addSpec} disabled={specs.length >= 2}>
                  <Plus className="h-3.5 w-3.5" />
                  添加规格
                </button>
              }
            >
              <div className="space-y-4">
                {errors.specs && <div className="field-error">{errors.specs}</div>}

                {/* 规格维度 */}
                {specs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-line bg-page/60 px-4 py-3 text-sm text-ink-muted">
                    当前商品没有规格维度（仅 1 个默认 SKU）。如需区分角色、尺寸、版本等，点击右上角「添加规格」。
                  </div>
                ) : (
                  <div className="space-y-3">
                    {specs.map((spec, idx) => (
                      <div key={idx} className="rounded-xl border border-line p-3">
                        <div className="flex items-center gap-2">
                          <span className="shrink-0 text-xs font-semibold text-ink-muted">规格维度 {idx + 1}</span>
                          <input
                            className={clsx("input h-9 max-w-[220px] py-1", errors[`specs.${idx}.name`] && "border-danger")}
                            maxLength={20}
                            placeholder="如：角色 / 尺寸 / 版本"
                            value={spec.name}
                            onChange={(e) => renameSpec(idx, e.target.value)}
                          />
                          <button
                            type="button"
                            className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs text-danger hover:bg-red-50"
                            onClick={() => setRemoveSpecIdx(idx)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除维度
                          </button>
                        </div>
                        {errors[`specs.${idx}.name`] && <div className="field-error">{errors[`specs.${idx}.name`]}</div>}

                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {spec.values.map((v) => (
                            <span key={v} className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 text-xs text-brand">
                              {v}
                              <button
                                type="button"
                                className="rounded-full hover:bg-white/70"
                                aria-label={`删除规格值 ${v}`}
                                onClick={() => removeSpecValue(idx, v)}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                          {spec.values.length === 0 && <span className="text-xs text-ink-muted">还没有规格值</span>}
                        </div>
                        {errors[`specs.${idx}.values`] && <div className="field-error">{errors[`specs.${idx}.values`]}</div>}

                        <div className="mt-2 flex gap-2">
                          <input
                            className="input h-9 max-w-[220px] py-1"
                            maxLength={20}
                            placeholder="输入规格值后回车添加"
                            value={spec.input}
                            onChange={(e) => {
                              const value = e.target.value;
                              setSpecs((prev) => prev.map((s, i) => (i === idx ? { ...s, input: value } : s)));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addSpecValue(idx);
                              }
                            }}
                          />
                          <button type="button" className="btn-outline min-h-[36px] px-3 text-xs" onClick={() => addSpecValue(idx)}>
                            添加值
                          </button>
                          <span className="self-center text-xs text-ink-muted">{spec.values.length}/10</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* SKU 表 */}
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold">
                      SKU 列表
                      <span className="ml-2 text-xs font-normal text-ink-muted">
                        共 {skus.length} 个，启用 {activeSkuCount} 个
                        {specs.length > 0 ? "（由规格组合自动生成）" : "（无规格，仅 1 行）"}
                      </span>
                    </div>
                  </div>
                  {errors.skus && <div className="field-error mb-2">{errors.skus}</div>}

                  {/* 批量填充 */}
                  <div className="mb-3 flex flex-wrap items-end gap-2 rounded-xl bg-page/70 p-3">
                    <div>
                      <label className="label text-[11px]">批量价格（元）</label>
                      <input
                        className="input h-9 w-28 py-1"
                        placeholder="如 35.00"
                        value={batchPrice}
                        onChange={(e) => setBatchPrice(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label text-[11px]">批量库存</label>
                      <input
                        className="input h-9 w-24 py-1"
                        placeholder="如 100"
                        value={batchStock}
                        onChange={(e) => setBatchStock(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label text-[11px]">不限库存</label>
                      <select
                        className="input h-9 w-28 py-1"
                        value={batchUnlimited}
                        onChange={(e) => setBatchUnlimited(e.target.value as "keep" | "on" | "off")}
                      >
                        <option value="keep">不修改</option>
                        <option value="on">全部开启</option>
                        <option value="off">全部关闭</option>
                      </select>
                    </div>
                    <button type="button" className="btn-outline min-h-[36px] px-3 text-xs" onClick={applyBatch}>
                      应用到全部 SKU
                    </button>
                    <span className="self-center text-xs text-ink-muted">留空的项保持各自原值</span>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-line">
                    <table className="w-full min-w-[1080px] text-left text-xs">
                      <thead>
                        <tr className="bg-[#fffafc] text-[11px] text-ink-muted">
                          {specs.length > 0 ? (
                            specs.map((s, i) => (
                              <th key={i} className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">
                                {s.name.trim() || `规格 ${i + 1}`}
                              </th>
                            ))
                          ) : (
                            <th className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">规格</th>
                          )}
                          <th className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">
                            价格（元）<span className="text-danger">*</span>
                          </th>
                          <th className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">划线价（元）</th>
                          <th className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">
                            库存<span className="text-danger">*</span>
                          </th>
                          <th className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">不限库存</th>
                          <th className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">SKU 图</th>
                          <th className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">商家编码</th>
                          <th className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">启用</th>
                          <th className="whitespace-nowrap border-b border-line px-3 py-2.5 font-semibold">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {skus.map((row, idx) => (
                          <tr key={row.key} className="border-b border-line/70 align-top last:border-b-0">
                            {specs.length > 0 ? (
                              specs.map((s, si) => (
                                <td key={si} className="whitespace-nowrap px-3 py-2.5 font-medium text-ink">
                                  {row.spec_values[s.name.trim()] ?? "—"}
                                </td>
                              ))
                            ) : (
                              <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted">
                                默认规格
                                {row.id ? <span className="ml-1 text-[10px] text-ink-muted/70">#{row.id}</span> : null}
                              </td>
                            )}
                            <td className="px-3 py-2">
                              <input
                                className={clsx("input h-9 w-[92px] py-1 text-right tabular-nums", errors[`skus.${idx}.price`] && "border-danger")}
                                inputMode="decimal"
                                placeholder="0.00"
                                value={row.price}
                                onChange={(e) => updateSku(idx, { price: e.target.value })}
                              />
                              {errors[`skus.${idx}.price`] && (
                                <div className="mt-1 max-w-[120px] text-[11px] leading-4 text-danger">{errors[`skus.${idx}.price`]}</div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                className={clsx(
                                  "input h-9 w-[92px] py-1 text-right tabular-nums",
                                  errors[`skus.${idx}.original_price`] && "border-danger",
                                )}
                                inputMode="decimal"
                                placeholder="选填"
                                value={row.original_price}
                                onChange={(e) => updateSku(idx, { original_price: e.target.value })}
                              />
                              {errors[`skus.${idx}.original_price`] && (
                                <div className="mt-1 max-w-[120px] text-[11px] leading-4 text-danger">{errors[`skus.${idx}.original_price`]}</div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                className={clsx(
                                  "input h-9 w-[80px] py-1 text-right tabular-nums",
                                  row.unlimited_stock && "bg-gray-50 text-ink-muted",
                                  errors[`skus.${idx}.stock`] && "border-danger",
                                )}
                                inputMode="numeric"
                                placeholder="0"
                                disabled={row.unlimited_stock}
                                value={row.stock}
                                onChange={(e) => updateSku(idx, { stock: e.target.value })}
                              />
                              {errors[`skus.${idx}.stock`] && (
                                <div className="mt-1 max-w-[110px] text-[11px] leading-4 text-danger">{errors[`skus.${idx}.stock`]}</div>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <Switch checked={row.unlimited_stock} onChange={(v) => updateSku(idx, { unlimited_stock: v })} />
                            </td>
                            <td className="px-3 py-2">
                              <SkuImageCell value={row.image_url} onChange={(url) => updateSku(idx, { image_url: url })} />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                className={clsx("input h-9 w-[96px] py-1", errors[`skus.${idx}.sku_code`] && "border-danger")}
                                maxLength={50}
                                placeholder="选填"
                                value={row.sku_code}
                                onChange={(e) => updateSku(idx, { sku_code: e.target.value })}
                              />
                              {errors[`skus.${idx}.sku_code`] && (
                                <div className="mt-1 max-w-[120px] text-[11px] leading-4 text-danger">{errors[`skus.${idx}.sku_code`]}</div>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <Switch checked={row.is_active} onChange={(v) => updateSku(idx, { is_active: v })} />
                            </td>
                            <td className="px-3 py-2.5">
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-danger hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                                disabled={skus.length <= 1}
                                title={skus.length <= 1 ? "至少保留 1 个 SKU" : "移除该 SKU"}
                                onClick={() => removeSkuRow(idx)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                移除
                              </button>
                              {errors[`skus.${idx}.spec_values`] && (
                                <div className="mt-1 max-w-[110px] text-[11px] leading-4 text-danger">{errors[`skus.${idx}.spec_values`]}</div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-ink-muted">
                    价格与划线价以元输入、最多两位小数，保存时按分存储；开启「不限库存」后库存输入框禁用。移除已有 SKU
                    行后，保存时后端会自动停用（已被订单引用）或删除（未被引用）；删除规格维度或规格值会按新组合重新生成 SKU 表，并尽量保留同组合的价格与库存。
                  </p>
                </div>
              </div>
            </AdminCard>
          </div>

          {/* 分组 5 展示设置 */}
          <div ref={displayRef} className="scroll-mt-24">
            <AdminCard title="展示设置">
              <div className="grid grid-cols-2 items-end gap-4">
                <div className="flex items-center justify-between rounded-xl bg-page px-3.5 py-3">
                  <div>
                    <div className="text-sm font-medium">首页推荐</div>
                    <div className="text-xs text-ink-muted">开启后优先展示在首页「编辑推荐」</div>
                  </div>
                  <Switch checked={form.is_featured} onChange={(v) => updateForm("is_featured", v)} />
                </div>
                <Field label="排序权重" error={errors.sort_weight} hint="0–9999，数值越大越靠前">
                  <input
                    className={clsx("input", errors.sort_weight && "border-danger")}
                    type="number"
                    min={0}
                    max={9999}
                    value={form.sort_weight}
                    onChange={(e) => updateForm("sort_weight", e.target.value)}
                  />
                </Field>
              </div>
            </AdminCard>
          </div>
        </div>

        {/* 右侧保存操作卡 */}
        <div className="sticky top-24 space-y-3">
          <AdminCard title="保存操作">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-ink-muted">当前状态</span>
                <span className={`chip ${PRODUCT_STATUS_STYLE[productStatus]}`}>{PRODUCT_STATUS_LABEL[productStatus]}</span>
              </div>
              {isEdit && meta.updated_at && (
                <div className="flex items-center justify-between text-xs text-ink-muted">
                  <span>最近更新</span>
                  <span>{formatDateTime(meta.updated_at)}</span>
                </div>
              )}
              {isEdit && meta.published_at && (
                <div className="flex items-center justify-between text-xs text-ink-muted">
                  <span>首次上架</span>
                  <span>{formatDateTime(meta.published_at)}</span>
                </div>
              )}

              {!isEdit && (
                <>
                  <button
                    type="button"
                    className="btn-primary w-full"
                    disabled={!!saving}
                    onClick={() => void save("publish")}
                  >
                    {saving === "publish" && <Spinner className="h-4 w-4" />}
                    保存并上架
                  </button>
                  <button
                    type="button"
                    className="btn-outline w-full"
                    disabled={!!saving}
                    onClick={() => void save("draft")}
                  >
                    {saving === "draft" && <Spinner className="h-4 w-4" />}
                    保存草稿
                  </button>
                </>
              )}

              {isEdit && (
                <>
                  <button
                    type="button"
                    className="btn-primary w-full"
                    disabled={!!saving || !dirty}
                    onClick={() => void save("save")}
                    title={dirty ? undefined : "当前没有未保存的修改"}
                  >
                    {saving === "save" && <Spinner className="h-4 w-4" />}
                    保存修改
                  </button>
                  {productStatus === "on_sale" ? (
                    <button
                      type="button"
                      className="btn w-full border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                      disabled={!!saving || statusBusy || dirty}
                      title={dirty ? "请先保存修改后再下架" : undefined}
                      onClick={() => setPendingStatus("off_sale")}
                    >
                      下架商品
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn w-full border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      disabled={!!saving || statusBusy || dirty}
                      title={dirty ? "请先保存修改后再上架" : undefined}
                      onClick={() => setPendingStatus("on_sale")}
                    >
                      上架商品
                    </button>
                  )}
                  {dirty && <p className="text-xs text-amber-600">有未保存的修改，保存后可上架 / 下架。</p>}
                </>
              )}

              {/* 必填项检查清单 */}
              <div className="rounded-xl bg-page/70 p-3">
                <div className="mb-2 text-xs font-semibold text-ink">上架前检查</div>
                <ul className="space-y-1.5">
                  {checklist.map((c) => (
                    <li key={c.label} className="flex items-start gap-1.5 text-xs leading-5">
                      <span
                        className={clsx(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full",
                          c.ok ? "bg-emerald-100 text-emerald-600" : "bg-gray-100 text-gray-400",
                        )}
                      >
                        {c.ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                      </span>
                      <span className={c.ok ? "text-ink-muted" : "text-ink"}>{c.label}</span>
                    </li>
                  ))}
                </ul>
                {!canPublishNow && isEdit && productStatus !== "on_sale" && (
                  <p className="mt-2 text-[11px] leading-4 text-ink-muted">未全部满足时上架会被后端拦截并提示原因。</p>
                )}
              </div>

              <Link to="/admin/products" className="block text-center text-xs text-ink-muted hover:text-brand">
                返回商品列表
              </Link>
            </div>
          </AdminCard>
        </div>
      </div>

      {/* 上架 / 下架确认 */}
      <ConfirmDialog
        open={pendingStatus !== null}
        title={pendingStatus === "on_sale" ? "上架商品" : "下架商品"}
        description={
          pendingStatus === "on_sale"
            ? "确定上架该商品吗？上架后前台可见并可购买。"
            : "确定下架该商品吗？下架后前台不可见，购物车中对应商品会失效。"
        }
        confirmText={pendingStatus === "on_sale" ? "确认上架" : "确认下架"}
        danger={pendingStatus === "off_sale"}
        loading={statusBusy}
        onCancel={() => {
          if (!statusBusy) setPendingStatus(null);
        }}
        onConfirm={() => void changeStatus()}
      />

      {/* 删除规格维度确认 */}
      <ConfirmDialog
        open={removeSpecIdx !== null}
        title="删除规格维度"
        description={
          removeSpecIdx !== null
            ? `确定删除规格维度「${specs[removeSpecIdx]?.name.trim() || `规格 ${removeSpecIdx + 1}`}」吗？SKU 表会按剩余规格重新生成，已移除组合的价格与库存不会保留。`
            : ""
        }
        confirmText="删除并重算 SKU"
        danger
        onCancel={() => setRemoveSpecIdx(null)}
        onConfirm={confirmRemoveSpec}
      />

      {/* 离开页面确认 */}
      <ConfirmDialog
        open={leaveOpen}
        title="离开当前页面？"
        description="当前商品有未保存的修改，离开后将丢失这些修改。"
        confirmText="放弃修改并离开"
        danger
        onCancel={() => {
          setLeaveOpen(false);
          if (blocker.state === "blocked") blocker.reset();
        }}
        onConfirm={() => {
          setLeaveOpen(false);
          if (blocker.state === "blocked") blocker.proceed();
        }}
      />
    </div>
  );
}
