import { useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { ArrowLeft, GripVertical, ImagePlus, Plus, Star, Trash2, X } from "lucide-react";
import { Link } from "react-router-dom";
import { adminOpsApi } from "@/api/adminOps";
import { ImageWithFallback, MarkdownView, Spinner } from "@/components/ui";
import { toast } from "@/stores/toast";

// ---------------------------------------------------------------------------
// 页头 / 筛选区 / 表格
// ---------------------------------------------------------------------------
export function PageHeader({
  title,
  subtitle,
  actions,
  backTo,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  backTo?: { to: string; label: string };
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {backTo && (
          <Link to={backTo.to} className="mb-1 inline-flex items-center gap-0.5 text-xs text-ink-muted hover:text-brand">
            <ArrowLeft className="h-3.5 w-3.5" />
            {backTo.label}
          </Link>
        )}
        <h1 className="text-xl font-bold text-ink">{title}</h1>
        {subtitle && <div className="mt-0.5 text-sm text-ink-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end gap-3 rounded-card bg-white p-4 shadow-soft">{children}</div>
  );
}

export function TableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("overflow-x-auto rounded-card bg-white shadow-soft", className)}>
      <table className="w-full text-left text-sm">{children}</table>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th className={clsx("whitespace-nowrap border-b border-line bg-[#fffafc] px-4 py-3 text-xs font-semibold text-ink-muted", className)}>
      {children}
    </th>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={clsx("border-b border-line/70 px-4 py-3 align-middle", className)}>{children}</td>;
}

export function TableEmpty({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-12 text-center text-sm text-ink-muted">
        {children}
      </td>
    </tr>
  );
}

export function AdminCard({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx("rounded-card bg-white p-4 shadow-soft sm:p-5", className)}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function ToggleButton({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:opacity-50",
        checked ? "bg-brand" : "bg-gray-300",
      )}
    >
      <span
        className={clsx("inline-block rounded-full bg-white shadow transition", checked ? "translate-x-[18px]" : "translate-x-[2px]")}
        style={{ width: 16, height: 16 }}
      />
    </button>
  );
}

// ---------------------------------------------------------------------------
// 图片上传
// ---------------------------------------------------------------------------
const ACCEPT = "image/jpeg,image/png,image/webp";
const MAX_SIZE = 5 * 1024 * 1024;

function validateFile(file: File): string | null {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return `${file.name}：仅支持 JPG / PNG / WEBP 图片`;
  }
  if (file.size > MAX_SIZE) {
    return `${file.name}：图片不能超过 5 MB`;
  }
  return null;
}

export function SingleImageUploader({
  value,
  onChange,
  hint = "建议 1:1，≤5 MB，支持 JPG / PNG / WEBP",
}: {
  value: string;
  onChange: (url: string) => void;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const pick = async (file: File) => {
    const msg = validateFile(file);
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
    <div>
      <div className="flex items-start gap-3">
        <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl border border-dashed border-line bg-page">
          {value ? (
            <ImageWithFallback src={value} alt="预览" className="h-full w-full" />
          ) : (
            <button
              type="button"
              className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-ink-muted hover:text-brand"
              onClick={() => inputRef.current?.click()}
            >
              <ImagePlus className="h-6 w-6" />
              上传图片
            </button>
          )}
          {uploading && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white">
              <Spinner className="h-6 w-6" />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <div className="flex gap-2">
            <button type="button" className="btn-outline min-h-[34px] px-3 text-xs" onClick={() => inputRef.current?.click()} disabled={uploading}>
              {value ? "更换图片" : "选择图片"}
            </button>
            {value && (
              <button type="button" className="btn min-h-[34px] border border-line px-3 text-xs text-danger hover:bg-red-50" onClick={() => onChange("")} disabled={uploading}>
                <X className="h-3.5 w-3.5" />
                清除
              </button>
            )}
          </div>
          <p className="max-w-xs text-xs leading-5 text-ink-muted">{hint}</p>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void pick(f);
        }}
      />
    </div>
  );
}

export function MultiImageUploader({
  value,
  onChange,
  max = 10,
}: {
  value: string[];
  onChange: (urls: string[]) => void;
  max?: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    const remain = max - value.length;
    if (remain <= 0) {
      toast.error(`最多上传 ${max} 张图片`);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    const accepted: File[] = [];
    for (const f of list) {
      const msg = validateFile(f);
      if (msg) toast.error(msg);
      else accepted.push(f);
    }
    if (accepted.length > remain) {
      toast.error(`最多上传 ${max} 张，本次仅上传前 ${remain} 张`);
    }
    const toUpload = accepted.slice(0, remain);
    if (toUpload.length === 0) {
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setUploading(toUpload.length);
    const urls: string[] = [];
    for (const f of toUpload) {
      try {
        const res = await adminOpsApi.uploadImage(f);
        urls.push(res.url);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : `${f.name} 上传失败`);
      } finally {
        setUploading((n) => Math.max(0, n - 1));
      }
    }
    if (inputRef.current) inputRef.current.value = "";
    if (urls.length > 0) onChange([...value, ...urls].slice(0, max));
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length || from === to) return;
    const next = [...value];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };

  return (
    <div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
        {value.map((url, idx) => (
          <div
            key={`${url}-${idx}`}
            className={clsx(
              "group relative aspect-square overflow-hidden rounded-xl border bg-page",
              idx === 0 ? "border-brand" : "border-line",
              dragIndex === idx && "opacity-50",
            )}
            draggable
            onDragStart={() => setDragIndex(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragIndex !== null && dragIndex !== idx) move(dragIndex, idx);
              setDragIndex(null);
            }}
            onDragEnd={() => setDragIndex(null)}
          >
            <ImageWithFallback src={url} alt={`商品图 ${idx + 1}`} className="h-full w-full" />
            <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
              <GripVertical className="h-3 w-3" />
              {idx === 0 ? "封面" : idx + 1}
            </span>
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-black/55 p-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
              {idx !== 0 && (
                <button type="button" className="rounded-full bg-white/90 p-1 text-ink" title="设为首图" onClick={() => move(idx, 0)}>
                  <Star className="h-3.5 w-3.5" />
                </button>
              )}
              <button type="button" className="rounded-full bg-white/90 p-1 text-danger" title="删除" onClick={() => onChange(value.filter((_, i) => i !== idx))}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
        {Array.from({ length: uploading }).map((_, i) => (
          <div key={`up-${i}`} className="flex aspect-square items-center justify-center rounded-xl border border-dashed border-line bg-page text-brand">
            <Spinner className="h-6 w-6" />
          </div>
        ))}
        {value.length + uploading < max && (
          <button
            type="button"
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line bg-page text-xs text-ink-muted hover:border-brand hover:text-brand"
            onClick={() => inputRef.current?.click()}
            disabled={uploading > 0}
          >
            <Plus className="h-5 w-5" />
            上传图片
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        最多 {max} 张，单张 ≤5 MB，支持 JPG / PNG / WEBP；第一张作为封面，可拖拽调整顺序。当前 {value.length}/{max}
      </p>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Markdown 编辑器（编辑 / 预览切换）
// ---------------------------------------------------------------------------
export function MarkdownEditor({
  value,
  onChange,
  maxLength,
  rows = 10,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  maxLength: number;
  rows?: number;
  placeholder?: string;
}) {
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <div className="inline-flex rounded-full bg-page p-1 text-xs">
          <button
            type="button"
            className={clsx("rounded-full px-3 py-1.5", tab === "edit" ? "bg-white font-medium text-brand shadow-sm" : "text-ink-muted")}
            onClick={() => setTab("edit")}
          >
            编辑
          </button>
          <button
            type="button"
            className={clsx("rounded-full px-3 py-1.5", tab === "preview" ? "bg-white font-medium text-brand shadow-sm" : "text-ink-muted")}
            onClick={() => setTab("preview")}
          >
            预览
          </button>
        </div>
        <span className={clsx("text-xs", value.length > maxLength ? "text-danger" : "text-ink-muted")}>
          {value.length}/{maxLength}
        </span>
      </div>
      {tab === "edit" ? (
        <textarea
          className="input min-h-[220px] font-mono text-[13px] leading-6"
          rows={rows}
          maxLength={maxLength}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <div className="min-h-[220px] rounded-xl border border-line bg-page/50 p-4">
          {value.trim() ? <MarkdownView content={value} /> : <p className="text-sm text-ink-muted">暂无内容可预览</p>}
        </div>
      )}
    </div>
  );
}
