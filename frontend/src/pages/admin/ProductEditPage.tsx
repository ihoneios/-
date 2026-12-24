import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Input,
  Radio,
  Select,
  Skeleton,
  Table,
  type TableProps,
} from "antd";
import {
  ArrowLeftOutlined,
  ClockCircleOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  EditOutlined,
  InboxOutlined,
  InfoCircleOutlined,
  LoadingOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import { ApiError } from "@/api/http";
import { adminCatalogApi } from "@/api/adminCatalog";
import { adminOpsApi } from "@/api/adminOps";
import { adminProductApi } from "@/api/adminProducts";
import { adminMsg } from "@/app/admin";
import {
  AdminPageHead,
  FieldErr,
  ProductStatusTag,
  errorText,
  validationErrors,
} from "@/components/admin/AdminShared";
import { MarkdownView } from "@/components/ui";
import { assetUrl } from "@/lib/asset";
import { PRODUCT_TYPE_LABEL, SALE_MODE_LABEL } from "@/lib/constants";
import { fenToYuanInput, yuanToFen } from "@/lib/money";
import { formatDateTime, localInputToIso, todayLocal } from "@/lib/time";
import type {
  AdminProductDetail,
  ProductSpecInput,
  ProductStatus,
  ProductSkuInput,
  ProductType,
  ProductUpsertInput,
  SaleMode,
} from "@/types";

let seq = 0;
const uid = (prefix: string) => `${prefix}-${++seq}`;

interface SpecRow {
  key: string;
  name: string;
  valuesText: string;
  sortOrder: number;
}

interface SkuRow {
  key: string;
  id?: number;
  spec_values: Record<string, string>;
  price: string;
  original_price: string;
  stock: string;
  unlimited_stock: boolean;
  image_url?: string | null;
  sku_code?: string | null;
  is_active: boolean;
}

function parseValues(text: string): string[] {
  return text
    .split(/[/,，、\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function newSkuRow(combo: Record<string, string> = {}): SkuRow {
  return {
    key: uid("sku"),
    spec_values: { ...combo },
    price: "",
    original_price: "",
    stock: "0",
    unlimited_stock: false,
    is_active: true,
  };
}

function sameSpecValues(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
}

/** 按规格维度取值组合生成 SKU 行，并保留相同组合下已填写的价格 / 库存 / id */
function buildSkuRows(dims: { name: string; values: string[] }[], prev: SkuRow[]): SkuRow[] {
  if (dims.length === 0) {
    const base =
      prev.find((r) => Object.keys(r.spec_values).length === 0) ?? newSkuRow({});
    return [{ ...base, spec_values: {} }];
  }
  let combos: Record<string, string>[] = [{}];
  for (const d of dims) {
    const next: Record<string, string>[] = [];
    for (const c of combos) {
      for (const v of d.values) next.push({ ...c, [d.name]: v });
    }
    combos = next;
  }
  return combos.slice(0, 100).map((combo) => {
    const found = prev.find((r) => sameSpecValues(r.spec_values, combo));
    return found ? { ...found, spec_values: { ...combo } } : newSkuRow(combo);
  });
}

function detailMsgs(err: ApiError): string[] {
  if (!Array.isArray(err.details)) return [];
  return err.details
    .map((d) => {
      if (d && typeof d === "object") {
        const rec = d as Record<string, unknown>;
        return String(rec.msg ?? "");
      }
      return "";
    })
    .filter(Boolean);
}

function addDaysLocal(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function localDateOfIso(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function ProductEditPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const productQuery = useQuery({
    queryKey: ["admin", "product", id],
    queryFn: () => adminProductApi.get(id as string),
    enabled: !isNew,
    retry: false,
  });
  const categoriesQuery = useQuery({
    queryKey: ["admin", "categories"],
    queryFn: adminCatalogApi.categories,
  });

  // ------------------------------ 表单状态 ------------------------------
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [studioName, setStudioName] = useState("");
  const [productType, setProductType] = useState<ProductType>("doujin");
  const [saleMode, setSaleMode] = useState<SaleMode>("in_stock");
  const [categoryId, setCategoryId] = useState<number | undefined>(undefined);
  const [images, setImages] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [purchaseNotice, setPurchaseNotice] = useState("");
  const [presaleEndAt, setPresaleEndAt] = useState("");
  const [estimatedShipAt, setEstimatedShipAt] = useState("");
  const [origShipAt, setOrigShipAt] = useState("");
  const [specs, setSpecs] = useState<SpecRow[]>([]);
  const [skus, setSkus] = useState<SkuRow[]>([newSkuRow()]);
  const [status, setStatus] = useState<ProductStatus>("draft");
  const [meta, setMeta] = useState<{
    created_at: string;
    updated_at: string;
    published_at: string | null;
  }>({ created_at: "", updated_at: "", published_at: null });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<{ title: string; messages: string[] } | null>(null);
  const [saving, setSaving] = useState<"publish" | "draft" | null>(null);
  const [uploading, setUploading] = useState(false);

  const [specEditorOpen, setSpecEditorOpen] = useState(false);
  const [specDraft, setSpecDraft] = useState<SpecRow[]>([]);
  const [specEditorError, setSpecEditorError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hydratedRef = useRef<string | null>(null);

  const clearError = (...keys: string[]) => {
    setErrors((prev) => {
      if (!keys.some((k) => k in prev)) return prev;
      const next = { ...prev };
      for (const k of keys) delete next[k];
      return next;
    });
  };
  const clearSkuErrors = () => {
    setErrors((prev) => {
      const keys = Object.keys(prev).filter((k) => k === "skus" || k.startsWith("skus."));
      if (keys.length === 0) return prev;
      const next = { ...prev };
      for (const k of keys) delete next[k];
      return next;
    });
  };

  const applyProduct = (p: AdminProductDetail) => {
    setTitle(p.title);
    setSubtitle(p.subtitle ?? "");
    setStudioName(p.studio_name ?? "");
    setProductType(p.product_type);
    setSaleMode(p.sale_mode);
    setCategoryId(p.category?.id);
    setImages(p.images ?? []);
    setDescription(p.description ?? "");
    setPurchaseNotice(p.purchase_notice ?? "");
    setPresaleEndAt(p.presale_end_at ? localInputOfIso(p.presale_end_at) : "");
    setEstimatedShipAt(p.estimated_ship_at ?? "");
    setOrigShipAt(p.estimated_ship_at ?? "");
    setSpecs(
      (p.specs ?? []).map((s, i) => ({
        key: uid("spec"),
        name: s.name,
        valuesText: s.values.join(" / "),
        sortOrder: s.sort_order ?? i,
      })),
    );
    setSkus(
      (p.skus ?? []).map((sku) => ({
        key: uid("sku"),
        id: sku.id,
        spec_values: { ...sku.spec_values },
        price: fenToYuanInput(sku.price),
        original_price: sku.original_price != null ? fenToYuanInput(sku.original_price) : "",
        stock: String(sku.stock ?? 0),
        unlimited_stock: !!sku.unlimited_stock,
        image_url: sku.image_url,
        sku_code: sku.sku_code,
        is_active: sku.is_active ?? true,
      })),
    );
    setStatus(p.status);
    setMeta({
      created_at: p.created_at,
      updated_at: p.updated_at,
      published_at: p.published_at,
    });
    setSpecEditorOpen(false);
    setSpecEditorError(null);
  };

  const resetForm = () => {
    setTitle("");
    setSubtitle("");
    setStudioName("");
    setProductType("doujin");
    setSaleMode("in_stock");
    setCategoryId(undefined);
    setImages([]);
    setDescription("");
    setPurchaseNotice("");
    setPresaleEndAt("");
    setEstimatedShipAt("");
    setOrigShipAt("");
    setSpecs([]);
    setSkus([newSkuRow()]);
    setStatus("draft");
    setMeta({ created_at: "", updated_at: "", published_at: null });
    setErrors({});
    setBanner(null);
    setSpecEditorOpen(false);
    setSpecEditorError(null);
  };

  // 首次加载 / 刷新后填充表单
  useEffect(() => {
    const p = productQuery.data;
    if (!p) return;
    const key = `${p.id}:${p.updated_at}`;
    if (hydratedRef.current === key) return;
    hydratedRef.current = key;
    applyProduct(p);
  }, [productQuery.data]);

  // 从编辑页切换到新增页时重置
  useEffect(() => {
    if (isNew) {
      hydratedRef.current = null;
      resetForm();
    }
  }, [isNew]);

  // ------------------------------ 分类选项 ------------------------------
  const categoryOptions = useMemo(() => {
    const all = categoriesQuery.data ?? [];
    const tops = all
      .filter((c) => c.parent_id === null)
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const opts: { value: number; label: string }[] = [];
    const used = new Set<number>();
    for (const top of tops) {
      const children = all
        .filter((c) => c.parent_id === top.id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
      if (children.length === 0) {
        opts.push({ value: top.id, label: `${top.name}${top.is_active ? "" : "（已停用）"}` });
        used.add(top.id);
      } else {
        for (const ch of children) {
          opts.push({
            value: ch.id,
            label: `${top.name} / ${ch.name}${ch.is_active ? "" : "（已停用）"}`,
          });
          used.add(ch.id);
        }
      }
    }
    for (const c of all) {
      if (!used.has(c.id)) {
        opts.push({ value: c.id, label: `${c.name}${c.is_active ? "" : "（已停用）"}` });
      }
    }
    if (categoryId != null && !opts.some((o) => o.value === categoryId)) {
      const current = all.find((c) => c.id === categoryId);
      if (current) opts.push({ value: current.id, label: `${current.name}（当前分类）` });
    }
    return opts;
  }, [categoriesQuery.data, categoryId]);

  const selectedCategoryName =
    categoryOptions.find((o) => o.value === categoryId)?.label ?? "";

  const parsedSpecs = useMemo(
    () =>
      specs
        .map((s) => ({ name: s.name.trim(), values: parseValues(s.valuesText) }))
        .filter((s) => s.name.length > 0),
    [specs],
  );

  // ------------------------------ 图片上传 ------------------------------
  const onPickFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    clearError("images");
    setUploading(true);
    try {
      const next = [...images];
      for (const file of files) {
        if (next.length >= 10) {
          adminMsg.warning("商品图片最多 10 张");
          break;
        }
        if (file.size > 5 * 1024 * 1024) {
          adminMsg.error(`「${file.name}」超过 5 MB，请压缩后再上传`);
          continue;
        }
        try {
          const res = await adminOpsApi.uploadImage(file);
          if (!next.includes(res.url)) {
            next.push(res.url);
            setImages([...next]);
          }
        } catch (err) {
          adminMsg.error(errorText(err, `「${file.name}」上传失败`));
        }
      }
    } finally {
      setUploading(false);
    }
  };

  const setCover = (idx: number) => {
    if (idx <= 0) return;
    setImages((prev) => {
      const next = [...prev];
      const [pick] = next.splice(idx, 1);
      next.unshift(pick);
      return next;
    });
  };

  const removeImage = (idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  // ------------------------------ 规格编辑器 ------------------------------
  const openSpecEditor = () => {
    setSpecDraft(specs.map((s) => ({ ...s })));
    setSpecEditorError(null);
    setSpecEditorOpen(true);
  };

  const addSpecDraftRow = () => {
    setSpecDraft((prev) => {
      if (prev.length >= 2) return prev;
      return [
        ...prev,
        { key: uid("spec"), name: "", valuesText: "", sortOrder: prev.length },
      ];
    });
  };

  const applySpecs = () => {
    if (specDraft.length > 2) {
      setSpecEditorError("最多只能配置 2 个规格维度");
      return;
    }
    const dims: { name: string; values: string[] }[] = [];
    for (const row of specDraft) {
      const name = row.name.trim();
      const values = parseValues(row.valuesText);
      if (!name) {
        setSpecEditorError("请填写规格维度名称");
        return;
      }
      if (name.length > 20) {
        setSpecEditorError(`规格维度「${name}」名称最多 20 个字`);
        return;
      }
      if (values.length === 0) {
        setSpecEditorError(`规格维度「${name}」至少需要 1 个取值`);
        return;
      }
      if (values.length > 10) {
        setSpecEditorError(`规格维度「${name}」最多 10 个取值`);
        return;
      }
      if (new Set(values).size !== values.length) {
        setSpecEditorError(`规格维度「${name}」的取值不能重复`);
        return;
      }
      if (dims.some((d) => d.name === name)) {
        setSpecEditorError("规格维度名称不能重复");
        return;
      }
      dims.push({ name, values });
    }
    let count = 1;
    for (const d of dims) count *= d.values.length;
    if (count > 100) {
      setSpecEditorError(`规格组合共 ${count} 个，超过 100 个上限，请减少取值`);
      return;
    }
    setSpecs(
      specDraft.map((r, i) => ({
        key: r.key,
        name: r.name.trim(),
        valuesText: parseValues(r.valuesText).join(" / "),
        sortOrder: i,
      })),
    );
    setSkus((prev) => buildSkuRows(dims, prev));
    clearError("specs");
    clearSkuErrors();
    setSpecEditorError(null);
    setSpecEditorOpen(false);
  };

  const skuLabel = (row: SkuRow): string => {
    if (parsedSpecs.length === 0) return "默认规格";
    return parsedSpecs.map((d) => row.spec_values[d.name] ?? "—").join(" / ");
  };

  const patchSku = (key: string, patch: Partial<SkuRow>) => {
    setSkus((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    clearSkuErrors();
  };

  const removeSku = (key: string) => {
    setSkus((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== key)));
    clearSkuErrors();
  };

  // ------------------------------ 校验与提交 ------------------------------
  const buildPayload = (
    publish: boolean,
  ): { payload: ProductUpsertInput | null; fe: Record<string, string>; msgs: string[] } => {
    const fe: Record<string, string> = {};
    const msgs: string[] = [];
    const fail = (field: string, msg: string) => {
      if (!fe[field]) {
        fe[field] = msg;
        msgs.push(msg);
      }
    };

    const t = title.trim();
    if (!t) fail("title", "请填写商品标题");
    else if (t.length > 60) fail("title", "商品标题最多 60 个字");
    if (subtitle.trim().length > 100) fail("subtitle", "副标题最多 100 个字");
    if (studioName.trim().length > 50) fail("studio_name", "所属社团最多 50 个字");
    if (categoryId == null) fail("category_id", "请选择所属分类");
    if (images.length > 10) fail("images", "商品图片最多 10 张");
    if (description.length > 20000) fail("description", "商品详情最多 20000 字");
    if (purchaseNotice.length > 1000) fail("purchase_notice", "购买须知最多 1000 字");

    if (saleMode === "presale") {
      const cutoffIso = presaleEndAt ? localInputToIso(presaleEndAt) : null;
      if (!cutoffIso) {
        fail("presale_end_at", "请填写截单时间");
      } else {
        if (isNew && new Date(cutoffIso).getTime() <= Date.now()) {
          fail("presale_end_at", "截单时间必须晚于当前时间");
        }
        if (estimatedShipAt) {
          const minShip = addDaysLocal(localDateOfIso(cutoffIso), 1);
          if (estimatedShipAt < minShip) {
            fail("estimated_ship_at", "预计发货日期不能早于截单日次日");
          }
        }
      }
      if (!estimatedShipAt) {
        fail("estimated_ship_at", "预售商品必须填写预计发货日期");
      } else if (
        (isNew || publish || estimatedShipAt !== origShipAt) &&
        estimatedShipAt < todayLocal(1)
      ) {
        fail("estimated_ship_at", "预计发货日期不能早于明天");
      }
    }

    if (publish) {
      if (images.length === 0) fail("images", "上架至少需要 1 张商品图");
      if (!description.trim()) fail("description", "上架需要填写商品详情");
    }

    // 规格
    const dims: { name: string; values: string[]; sortOrder: number }[] = [];
    if (specs.length > 2) fail("specs", "最多只能配置 2 个规格维度");
    for (const s of specs) {
      const name = s.name.trim();
      const values = parseValues(s.valuesText);
      if (!name) {
        fail("specs", "规格维度名称不能为空");
        continue;
      }
      if (name.length > 20) fail("specs", `规格维度「${name}」名称最多 20 个字`);
      if (values.length === 0) fail("specs", `规格维度「${name}」至少需要 1 个取值`);
      if (values.length > 10) fail("specs", `规格维度「${name}」最多 10 个取值`);
      if (new Set(values).size !== values.length) {
        fail("specs", `规格维度「${name}」的取值不能重复`);
      }
      if (dims.some((d) => d.name === name)) fail("specs", "规格维度名称不能重复");
      dims.push({ name, values, sortOrder: s.sortOrder });
    }

    // SKU
    const skuPricing: { price: number; original_price: number | null; stock: number }[] = [];
    if (skus.length === 0) fail("skus", "至少需要 1 个 SKU 才能保存");
    if (skus.length > 100) fail("skus", "SKU 数量最多 100 个");
    const seenCombos = new Map<string, number>();
    skus.forEach((row, idx) => {
      const priceFen = yuanToFen(row.price);
      if (priceFen === null) {
        fail(`skus.${idx}.price`, `第 ${idx + 1} 行售价格式不正确（最多两位小数）`);
      } else if (priceFen < 1) {
        fail(`skus.${idx}.price`, `第 ${idx + 1} 行售价不能低于 ¥0.01`);
      } else if (priceFen > 9_999_999) {
        fail(`skus.${idx}.price`, `第 ${idx + 1} 行售价不能超过 ¥99,999.99`);
      }
      let origFen: number | null = null;
      const origRaw = row.original_price.trim();
      if (origRaw) {
        origFen = yuanToFen(origRaw);
        if (origFen === null) {
          fail(`skus.${idx}.original_price`, `第 ${idx + 1} 行划线价格式不正确（最多两位小数）`);
        } else if (origFen > 9_999_999) {
          fail(`skus.${idx}.original_price`, `第 ${idx + 1} 行划线价不能超过 ¥99,999.99`);
        } else if (priceFen !== null && origFen <= priceFen) {
          fail(`skus.${idx}.original_price`, `第 ${idx + 1} 行划线价必须高于售价`);
        }
      }
      let stockNum = 0;
      if (!row.unlimited_stock) {
        const stockRaw = row.stock.trim();
        if (!/^\d+$/.test(stockRaw) || Number(stockRaw) > 999_999) {
          fail(`skus.${idx}.stock`, `第 ${idx + 1} 行库存需为 0–999999 的整数`);
        } else {
          stockNum = Number(stockRaw);
        }
      }
      if (dims.length > 0) {
        let ok = true;
        for (const d of dims) {
          if (!d.name) continue;
          const val = row.spec_values[d.name];
          if (!val) {
            fail(`skus.${idx}.spec_values`, `第 ${idx + 1} 行缺少规格维度「${d.name}」的取值`);
            ok = false;
          } else if (!d.values.includes(val)) {
            fail(
              `skus.${idx}.spec_values`,
              `第 ${idx + 1} 行规格值「${val}」不在维度「${d.name}」的取值范围内`,
            );
            ok = false;
          }
        }
        if (ok) {
          const comboKey = dims.map((d) => row.spec_values[d.name]).join("\u0001");
          const prevIdx = seenCombos.get(comboKey);
          if (prevIdx !== undefined) {
            fail(`skus.${idx}.spec_values`, `第 ${idx + 1} 行规格组合与第 ${prevIdx + 1} 行重复`);
          } else {
            seenCombos.set(comboKey, idx);
          }
        }
      }
      skuPricing.push({
        price: priceFen ?? 0,
        original_price: origFen,
        stock: stockNum,
      });
    });

    if (msgs.length > 0) return { payload: null, fe, msgs };

    const specPayload: ProductSpecInput[] = dims.map((d) => ({
      name: d.name,
      values: d.values,
      sort_order: d.sortOrder,
    }));
    const skuPayload: ProductSkuInput[] = skus.map((row, idx) => {
      const specValues: Record<string, string> = {};
      for (const d of dims) specValues[d.name] = row.spec_values[d.name];
      return {
        ...(row.id != null ? { id: row.id } : {}),
        spec_values: specValues,
        price: skuPricing[idx].price,
        original_price: skuPricing[idx].original_price,
        stock: skuPricing[idx].stock,
        unlimited_stock: row.unlimited_stock,
        image_url: row.image_url ?? null,
        sku_code: row.sku_code ?? null,
        is_active: row.is_active,
        sort_order: idx,
      };
    });

    const payload: ProductUpsertInput = {
      title: t,
      subtitle: subtitle.trim() || null,
      studio_name: studioName.trim() || null,
      product_type: productType,
      sale_mode: saleMode,
      category_id: categoryId as number,
      images: images.map((url, i) => ({ url, sort_order: i })),
      description: description.trim() ? description : null,
      purchase_notice: purchaseNotice.trim() || null,
      presale_end_at: saleMode === "presale" ? localInputToIso(presaleEndAt) : null,
      estimated_ship_at:
        saleMode === "presale" && estimatedShipAt ? estimatedShipAt : null,
      specs: specPayload,
      skus: skuPayload,
    };
    return { payload, fe, msgs };
  };

  const invalidateAll = async (productId?: number) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "products"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] }),
      productId != null
        ? queryClient.invalidateQueries({ queryKey: ["admin", "product", String(productId)] })
        : Promise.resolve(),
    ]);
  };

  const save = async (intent: "publish" | "draft") => {
    if (saving) return;
    const publish = intent === "publish";
    const { payload, fe, msgs } = buildPayload(publish);
    setErrors(fe);
    if (!payload) {
      setBanner({ title: publish ? "上架校验未通过" : "保存失败", messages: msgs });
      adminMsg.error(publish ? "上架校验未通过，请检查填写内容" : "保存失败，请检查填写内容");
      return;
    }
    setBanner(null);
    setSaving(intent);
    try {
      if (isNew) {
        const created = await adminProductApi.create({
          ...payload,
          status: publish ? "on_sale" : "draft",
        });
        hydratedRef.current = `${created.id}:${created.updated_at}`;
        applyProduct(created);
        await invalidateAll(created.id);
        adminMsg.success(publish ? "商品已上架" : "商品已保存为草稿");
        navigate(`/admin/products/${created.id}/edit`, { replace: true });
        return;
      }

      const pid = id as string;
      let updated = await adminProductApi.update(pid, payload);
      let justPublished = false;
      if (publish && updated.status !== "on_sale") {
        try {
          updated = await adminProductApi.updateStatus(updated.id, "on_sale");
          justPublished = true;
        } catch (pe) {
          hydratedRef.current = `${updated.id}:${updated.updated_at}`;
          applyProduct(updated);
          await invalidateAll(updated.id);
          if (pe instanceof ApiError && pe.code === "VALIDATION_ERROR") {
            const list = detailMsgs(pe);
            setBanner({
              title: "上架校验未通过",
              messages: list.length > 0 ? list : [pe.message],
            });
          } else {
            setBanner({
              title: "上架失败",
              messages: [errorText(pe, "上架失败，请稍后重试")],
            });
          }
          adminMsg.error("商品信息已保存，但上架校验未通过");
          return;
        }
      }
      hydratedRef.current = `${updated.id}:${updated.updated_at}`;
      applyProduct(updated);
      await invalidateAll(updated.id);
      adminMsg.success(justPublished ? "商品已保存并上架" : "商品已保存");
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_ERROR") {
        const map = validationErrors(e);
        const list = detailMsgs(e);
        setErrors(map);
        setBanner({
          title: publish ? "上架校验未通过" : "保存失败",
          messages: list.length > 0 ? list : [e.message],
        });
        adminMsg.error(e.message || "保存失败，请检查填写内容");
      } else {
        adminMsg.error(errorText(e, "保存失败，请稍后重试"));
      }
    } finally {
      setSaving(null);
    }
  };

  // ------------------------------ 渲染 ------------------------------
  const backNode = (
    <span className="adm-back" onClick={() => navigate("/admin/products")}>
      <ArrowLeftOutlined /> 返回商品列表
    </span>
  );

  if (!isNew) {
    if (productQuery.isLoading) {
      return (
        <div>
          <AdminPageHead
            back={backNode}
            title="编辑商品"
            sub="修改商品信息、预售截单与规格 SKU；保存后前台同步生效"
          />
          <Card className="adm-card">
            <Skeleton active paragraph={{ rows: 8 }} />
          </Card>
        </div>
      );
    }
    const notFound =
      productQuery.error instanceof ApiError && productQuery.error.status === 404;
    if (notFound) {
      return (
        <div>
          <AdminPageHead back={backNode} title="编辑商品" />
          <Card className="adm-card">
            <div className="adm-empty-box">
              <InboxOutlined style={{ fontSize: 42, color: "rgba(0,0,0,.25)" }} />
              <div style={{ marginTop: 10, fontSize: 15, fontWeight: 600 }}>商品不存在</div>
              <div style={{ marginTop: 4, fontSize: 13, color: "rgba(0,0,0,.45)" }}>
                可能已被删除，请返回商品列表
              </div>
              <Button
                type="primary"
                style={{ marginTop: 16 }}
                onClick={() => navigate("/admin/products")}
              >
                返回商品列表
              </Button>
            </div>
          </Card>
        </div>
      );
    }
    if (productQuery.isError) {
      return (
        <div>
          <AdminPageHead back={backNode} title="编辑商品" />
          <Alert
            type="error"
            showIcon
            message="商品加载失败"
            description={errorText(productQuery.error, "请稍后重试")}
            action={
              <Button size="small" onClick={() => void productQuery.refetch()}>
                重试
              </Button>
            }
          />
        </div>
      );
    }
  }

  const skuColumns: TableProps<SkuRow>["columns"] = [
    {
      title: "规格",
      key: "spec",
      width: 200,
      render: (_: unknown, row) => (
        <div>
          <span style={{ fontWeight: 500 }}>{skuLabel(row)}</span>
          {row.id != null ? (
            <div className="adm-cell-sub">SKU #{row.id}</div>
          ) : (
            <div className="adm-cell-sub">新 SKU</div>
          )}
        </div>
      ),
    },
    {
      title: (
        <span>
          <span className="adm-required">*</span>售价（元）
        </span>
      ),
      key: "price",
      width: 148,
      render: (_: unknown, row, idx) => {
        const err = errors[`skus.${idx}.price`];
        return (
          <div>
            <Input
              prefix="¥"
              inputMode="decimal"
              placeholder="0.00"
              value={row.price}
              status={err ? "error" : undefined}
              onChange={(e) => patchSku(row.key, { price: e.target.value })}
            />
            <FieldErr msg={err} />
          </div>
        );
      },
    },
    {
      title: "划线价（元）",
      key: "original_price",
      width: 148,
      render: (_: unknown, row, idx) => {
        const err = errors[`skus.${idx}.original_price`];
        return (
          <div>
            <Input
              prefix="¥"
              inputMode="decimal"
              placeholder="选填"
              value={row.original_price}
              status={err ? "error" : undefined}
              onChange={(e) => patchSku(row.key, { original_price: e.target.value })}
            />
            <FieldErr msg={err} />
          </div>
        );
      },
    },
    {
      title: "库存",
      key: "stock",
      width: 112,
      render: (_: unknown, row, idx) => {
        const err = errors[`skus.${idx}.stock`];
        return (
          <div>
            <Input
              inputMode="numeric"
              placeholder="0"
              value={row.unlimited_stock ? "不限" : row.stock}
              disabled={row.unlimited_stock}
              status={err ? "error" : undefined}
              onChange={(e) =>
                patchSku(row.key, { stock: e.target.value.replace(/[^\d]/g, "") })
              }
            />
            <FieldErr msg={err} />
          </div>
        );
      },
    },
    {
      title: "不限库存",
      key: "unlimited",
      width: 84,
      render: (_: unknown, row) => (
        <Checkbox
          checked={row.unlimited_stock}
          onChange={(e) => patchSku(row.key, { unlimited_stock: e.target.checked })}
        />
      ),
    },
    {
      title: "操作",
      key: "ops",
      width: 72,
      render: (_: unknown, row, idx) => (
        <div>
          <Button
            type="link"
            size="small"
            danger
            icon={<DeleteOutlined />}
            disabled={skus.length <= 1}
            onClick={() => removeSku(row.key)}
          >
            移除
          </Button>
          {errors[`skus.${idx}.spec_values`] ? (
            <FieldErr msg={errors[`skus.${idx}.spec_values`]} />
          ) : null}
        </div>
      ),
    },
  ];

  const isEditingOnSale = !isNew && status === "on_sale";

  return (
    <div>
      <AdminPageHead
        back={backNode}
        title={isNew ? "新增商品" : "编辑商品"}
        sub={
          isNew
            ? "新建商品默认保存为草稿，补全图片与 SKU 后再上架"
            : "修改商品信息、预售截单与规格 SKU；保存后前台同步生效"
        }
        extra={
          !isNew ? (
            <>
              <ProductStatusTag status={status} />
              <span className="adm-mono" style={{ fontSize: 13, color: "rgba(0,0,0,.45)" }}>
                商品 ID #{id}
              </span>
            </>
          ) : undefined
        }
      />

      {banner ? (
        <Alert
          type="error"
          showIcon
          closable
          style={{ marginBottom: 16 }}
          message={banner.title}
          onClose={() => setBanner(null)}
          description={
            banner.messages.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
                {banner.messages.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            ) : undefined
          }
        />
      ) : null}

      <div className="adm-edit-layout">
        <div style={{ minWidth: 0 }}>
          {/* 基本信息 */}
          <Card className="adm-card" title="基本信息">
            <div className="adm-form-grid">
              <div className="adm-form-item">
                <label>
                  <span className="req">*</span>商品标题
                </label>
                <Input
                  maxLength={60}
                  showCount
                  placeholder="如：星野立牌 · 星夜系列"
                  value={title}
                  status={errors.title ? "error" : undefined}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    clearError("title");
                  }}
                />
                <FieldErr msg={errors.title} />
              </div>
              <div className="adm-form-item">
                <label>副标题</label>
                <Input
                  maxLength={100}
                  placeholder="选填，一句话卖点"
                  value={subtitle}
                  status={errors.subtitle ? "error" : undefined}
                  onChange={(e) => {
                    setSubtitle(e.target.value);
                    clearError("subtitle");
                  }}
                />
                <FieldErr msg={errors.subtitle} />
              </div>
              <div className="adm-form-item">
                <label>所属社团</label>
                <Input
                  maxLength={50}
                  placeholder="如：星夜工坊（选填）"
                  value={studioName}
                  status={errors.studio_name ? "error" : undefined}
                  onChange={(e) => {
                    setStudioName(e.target.value);
                    clearError("studio_name");
                  }}
                />
                <FieldErr msg={errors.studio_name} />
              </div>
              <div className="adm-form-item">
                <label>
                  <span className="req">*</span>所属分类
                </label>
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="请选择所属分类（优先二级分类）"
                  style={{ width: "100%" }}
                  value={categoryId}
                  options={categoryOptions}
                  loading={categoriesQuery.isLoading}
                  status={errors.category_id ? "error" : undefined}
                  onChange={(v) => {
                    setCategoryId(v);
                    clearError("category_id");
                  }}
                />
                <div className="hint">
                  商品只能挂在叶子分类（二级分类，或无子分类的一级分类）。
                </div>
                <FieldErr msg={errors.category_id} />
              </div>
              <div className="adm-form-item">
                <label>商品类型</label>
                <Select
                  style={{ width: "100%" }}
                  value={productType}
                  onChange={(v) => setProductType(v as ProductType)}
                  options={[
                    { value: "doujin", label: PRODUCT_TYPE_LABEL.doujin },
                    { value: "official", label: PRODUCT_TYPE_LABEL.official },
                  ]}
                />
              </div>
              <div className="adm-form-item">
                <label>售卖方式</label>
                <div className="adm-radio-group">
                  <Radio.Group
                    value={saleMode}
                    onChange={(e) => {
                      setSaleMode(e.target.value as SaleMode);
                      clearError("presale_end_at", "estimated_ship_at");
                    }}
                  >
                    <Radio value="in_stock">现货</Radio>
                    <Radio value="presale">预售</Radio>
                  </Radio.Group>
                  <span className="hint" style={{ margin: 0 }}>
                    {saleMode === "presale"
                      ? "全款预售，需填写截单时间与预计发货日期"
                      : "付款后按常规流程发货"}
                  </span>
                </div>
              </div>
            </div>

            {saleMode === "presale" ? (
              <div className="adm-presale-block">
                <div className="adm-presale-title">
                  <ClockCircleOutlined /> 预售设置
                </div>
                <div className="adm-form-grid">
                  <div className="adm-form-item">
                    <label>
                      <span className="req">*</span>截单时间
                    </label>
                    <Input
                      type="datetime-local"
                      value={presaleEndAt}
                      status={errors.presale_end_at ? "error" : undefined}
                      onChange={(e) => {
                        setPresaleEndAt(e.target.value);
                        clearError("presale_end_at", "estimated_ship_at");
                      }}
                    />
                    <div className="hint">
                      截单后前台不可继续下单；新建时须晚于当前时间，编辑时可改为过去时间以提前截单。
                    </div>
                    <FieldErr msg={errors.presale_end_at} />
                  </div>
                  <div className="adm-form-item">
                    <label>
                      <span className="req">*</span>预计发货日期
                    </label>
                    <Input
                      type="date"
                      value={estimatedShipAt}
                      status={errors.estimated_ship_at ? "error" : undefined}
                      onChange={(e) => {
                        setEstimatedShipAt(e.target.value);
                        clearError("estimated_ship_at");
                      }}
                    />
                    <div className="hint">不得早于截单日次日；新建或修改后不得早于明天。</div>
                    <FieldErr msg={errors.estimated_ship_at} />
                  </div>
                </div>
              </div>
            ) : null}
          </Card>

          {/* 商品图片 */}
          <Card
            className="adm-card"
            title="商品图片"
            extra={
              <span className="adm-card-extra-muted">1–10 张 · 首张为封面 · 上架至少 1 张</span>
            }
          >
            <div className="adm-img-grid">
              {images.map((url, idx) => (
                <div key={url} className={`adm-img-item${idx === 0 ? " cover" : ""}`}>
                  <img src={assetUrl(url)} alt={`商品图 ${idx + 1}`} />
                  {idx === 0 ? <span className="adm-img-badge">封面</span> : null}
                  <div className="adm-img-ops">
                    {idx > 0 ? (
                      <button type="button" onClick={() => setCover(idx)}>
                        设为封面
                      </button>
                    ) : (
                      <span style={{ fontSize: 12, color: "rgba(0,0,0,.45)", padding: "2px 4px" }}>
                        当前封面
                      </span>
                    )}
                    <button type="button" className="danger" onClick={() => removeImage(idx)}>
                      移除
                    </button>
                  </div>
                </div>
              ))}
              {images.length < 10 ? (
                <button
                  type="button"
                  className="adm-img-add"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? <LoadingOutlined /> : <PlusOutlined />}
                  <span>{uploading ? "上传中…" : "上传图片"}</span>
                  <span style={{ fontSize: 11 }}>JPG / PNG / WEBP · ≤5MB</span>
                </button>
              ) : null}
            </div>
            <input
              ref={fileInputRef}
              className="adm-upload-hidden"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => void onPickFiles(e)}
            />
            <FieldErr msg={errors.images} />
            <div className="hint" style={{ marginTop: 6 }}>
              支持一次选择多张；首张自动作为封面，可点击「设为封面」调整；单张不超过 5MB，最多 4000 万像素。
            </div>
          </Card>

          {/* 商品详情 */}
          <Card
            className="adm-card"
            title="商品详情"
            extra={<span className="adm-card-extra-muted">Markdown · {description.length}/20000</span>}
          >
            <div className="adm-md-wrap">
              <div style={{ minWidth: 0 }}>
                <Input.TextArea
                  rows={11}
                  maxLength={20000}
                  placeholder={"支持 Markdown 语法，例如：\n## 商品亮点\n- 材质：亚克力\n- 尺寸：15cm"}
                  value={description}
                  status={errors.description ? "error" : undefined}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    clearError("description");
                  }}
                />
                <FieldErr msg={errors.description} />
              </div>
              <div className="adm-md-preview">
                {description.trim() ? (
                  <MarkdownView content={description} />
                ) : (
                  <span className="ph">左侧输入商品详情后，在此实时预览 Markdown 渲染效果。</span>
                )}
              </div>
            </div>
            <div className="adm-form-item" style={{ marginTop: 14 }}>
              <label>购买须知</label>
              <Input.TextArea
                rows={3}
                maxLength={1000}
                showCount
                placeholder="选填，如发货时间、售后说明（≤1000 字）"
                value={purchaseNotice}
                status={errors.purchase_notice ? "error" : undefined}
                onChange={(e) => {
                  setPurchaseNotice(e.target.value);
                  clearError("purchase_notice");
                }}
              />
              <FieldErr msg={errors.purchase_notice} />
            </div>
          </Card>

          {/* 规格与 SKU */}
          <Card
            className="adm-card"
            title="规格与 SKU"
            extra={
              <span className="adm-card-extra-muted">
                当前 {skus.length} 个 SKU · 最多 100 个
              </span>
            }
          >
            <div className="adm-sku-toolbar">
              <div className="adm-spec-chips" style={{ marginBottom: 0 }}>
                {specs.length === 0 ? (
                  <span className="adm-spec-chip" style={{ borderStyle: "dashed" }}>
                    默认规格（无规格维度）
                  </span>
                ) : (
                  specs.map((s) => (
                    <span className="adm-spec-chip" key={s.key}>
                      <b>{s.name}</b>：{parseValues(s.valuesText).join(" / ")}
                    </span>
                  ))
                )}
              </div>
              <Button size="small" icon={<EditOutlined />} onClick={openSpecEditor}>
                {specs.length === 0 ? "添加规格维度" : "编辑规格"}
              </Button>
            </div>
            <FieldErr msg={errors.specs} />

            {specEditorOpen ? (
              <div className="adm-spec-panel">
                {specDraft.length === 0 ? (
                  <div className="adm-cell-sub" style={{ marginBottom: 8 }}>
                    暂无规格维度；直接应用将使用默认规格（单个 SKU）。
                  </div>
                ) : null}
                {specDraft.map((row, i) => (
                  <div className="adm-spec-row" key={row.key}>
                    <Input
                      placeholder={`维度 ${i + 1} 名称（如 角色）`}
                      maxLength={20}
                      value={row.name}
                      onChange={(e) => {
                        setSpecDraft((prev) =>
                          prev.map((r) => (r.key === row.key ? { ...r, name: e.target.value } : r)),
                        );
                        setSpecEditorError(null);
                      }}
                    />
                    <Input
                      placeholder="取值用 / 或逗号分隔，如：星野 / 凛 / 千夏"
                      maxLength={120}
                      value={row.valuesText}
                      onChange={(e) => {
                        setSpecDraft((prev) =>
                          prev.map((r) =>
                            r.key === row.key ? { ...r, valuesText: e.target.value } : r,
                          ),
                        );
                        setSpecEditorError(null);
                      }}
                    />
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => {
                        setSpecDraft((prev) => prev.filter((r) => r.key !== row.key));
                        setSpecEditorError(null);
                      }}
                    />
                  </div>
                ))}
                {specEditorError ? <FieldErr msg={specEditorError} /> : null}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <Button
                    size="small"
                    icon={<PlusOutlined />}
                    disabled={specDraft.length >= 2}
                    onClick={addSpecDraftRow}
                  >
                    添加规格维度
                  </Button>
                  <span style={{ flex: 1 }} />
                  <Button
                    size="small"
                    onClick={() => {
                      setSpecEditorOpen(false);
                      setSpecEditorError(null);
                    }}
                  >
                    取消
                  </Button>
                  <Button size="small" type="primary" onClick={applySpecs}>
                    应用规格
                  </Button>
                </div>
                <div className="hint" style={{ marginTop: 8 }}>
                  最多 2 个规格维度、每个维度最多 10 个取值，SKU 组合最多 100 个；应用后将按组合自动生成
                  SKU 行，并保留已有组合的价格、库存与 SKU ID。
                </div>
              </div>
            ) : null}

            <Table<SkuRow>
              rowKey="key"
              size="small"
              pagination={false}
              dataSource={skus}
              columns={skuColumns}
              scroll={{ x: 760 }}
              locale={{
                emptyText: "暂无 SKU，请先应用规格或点击编辑规格重新生成",
              }}
            />
            <FieldErr msg={errors.skus} />
            <div className="hint" style={{ marginTop: 8 }}>
              {parsedSpecs.length === 0
                ? "无规格维度时仅支持 1 个默认规格 SKU；如需多规格，请添加规格维度并应用。"
                : "SKU 由规格取值组合自动生成；移除行后不会提交该组合，再次应用规格会补回缺失组合。"}
              {" "}不限库存的 SKU 无需填写库存数量；划线价留空表示不展示划线价。
            </div>
          </Card>
        </div>

        {/* 右侧发布卡 */}
        <aside className="adm-edit-side">
          <Card className="adm-card" title="发布">
            <div className="adm-side-row">
              <span>当前状态</span>
              <ProductStatusTag status={status} />
            </div>
            <div className="adm-side-row">
              <span>所属分类</span>
              <b>{selectedCategoryName || "未选择"}</b>
            </div>
            <div className="adm-side-row">
              <span>售卖方式</span>
              <b>{SALE_MODE_LABEL[saleMode]}</b>
            </div>
            <div className="adm-side-actions">
              {isEditingOnSale ? (
                <Button
                  type="primary"
                  size="large"
                  block
                  loading={saving === "publish"}
                  disabled={!!saving}
                  onClick={() => void save("publish")}
                >
                  保存修改
                </Button>
              ) : (
                <>
                  <Button
                    type="primary"
                    size="large"
                    block
                    icon={<CloudUploadOutlined />}
                    loading={saving === "publish"}
                    disabled={!!saving}
                    onClick={() => void save("publish")}
                  >
                    保存并上架
                  </Button>
                  <Button
                    size="large"
                    block
                    loading={saving === "draft"}
                    disabled={!!saving}
                    onClick={() => void save("draft")}
                  >
                    {isNew ? "保存（为草稿）" : "保存（暂不上架）"}
                  </Button>
                </>
              )}
              <Button
                type="text"
                block
                disabled={!!saving}
                onClick={() => navigate("/admin/products")}
              >
                取消
              </Button>
            </div>
            <div className="adm-side-tip">
              <div>
                <InfoCircleOutlined /> 上架需至少 1 张商品图、1 个启用 SKU、商品详情非空，且所属分类处于启用状态。
              </div>
              <div>
                <InfoCircleOutlined /> 预售商品需截单时间（新建时晚于当前时间）与预计发货日期（不早于截单日次日与明天）。
              </div>
              <div>
                <InfoCircleOutlined /> 保存后前台商品列表、详情与预售专区同步生效。
              </div>
            </div>
          </Card>

          {!isNew ? (
            <Card className="adm-card" title="变更记录">
              <div className="adm-side-row">
                <span>最近更新</span>
                <b>{formatDateTime(meta.updated_at)}</b>
              </div>
              <div className="adm-side-row">
                <span>创建时间</span>
                <b>{formatDateTime(meta.created_at)}</b>
              </div>
              <div className="adm-side-row">
                <span>首次发布</span>
                <b>{meta.published_at ? formatDateTime(meta.published_at) : "未发布"}</b>
              </div>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

/** UTC ISO → datetime-local 输入框值（本地时间，精确到分钟） */
function localInputOfIso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
