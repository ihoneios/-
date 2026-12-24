import { useEffect, useRef, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import clsx from "clsx";
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, ImageOff, Info, Loader2, X } from "lucide-react";
import { assetUrl } from "@/lib/asset";
import { formatYuan } from "@/lib/money";
import { useToastStore } from "@/stores/toast";

// ---------------------------------------------------------------------------
// 基础
// ---------------------------------------------------------------------------
export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return <Loader2 className={clsx("animate-spin", className)} />;
}

export function PageLoading({ label = "加载中…" }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-20 text-ink-muted">
      <Spinner className="h-7 w-7 text-brand" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-xl bg-[#EEECF7]", className)} />;
}

export function PriceText({
  value,
  className = "",
  size = "md",
  strike = false,
}: {
  value: number | null | undefined;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
  strike?: boolean;
}) {
  const sizeCls = {
    sm: "text-sm",
    md: "text-base",
    lg: "text-xl",
    xl: "text-3xl",
  }[size];
  return (
    <span
      className={clsx(
        "font-bold tabular-nums",
        strike ? "text-ink-muted line-through font-normal text-xs" : "text-[#E02D5B]",
        sizeCls,
        className,
      )}
    >
      {formatYuan(value)}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      <div className="mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-brand-soft text-4xl text-brand">
        {icon ?? "✧"}
      </div>
      <div className="text-base font-semibold text-ink">{title}</div>
      {description && <p className="mt-1.5 max-w-xs text-sm leading-6 text-ink-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <AlertCircle className="h-10 w-10 text-danger" />
      <p className="text-sm text-ink-muted">{message || "加载失败，请稍后重试"}</p>
      {onRetry && (
        <button type="button" className="btn-outline" onClick={onRetry}>
          重试
        </button>
      )}
    </div>
  );
}

export function Badge({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <span className={clsx("chip", className ?? "bg-brand-soft text-brand")}>{children}</span>;
}

export function MarkdownView({ content, className }: { content: string | null | undefined; className?: string }) {
  if (!content) return <p className="text-sm text-ink-muted">暂无内容</p>;
  return (
    <div className={clsx("markdown-body", className)}>
      <ReactMarkdown
        rehypePlugins={[rehypeSanitize]}
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export function ImageWithFallback({
  src,
  alt = "",
  className,
  imgClassName,
}: {
  src?: string | null;
  alt?: string;
  className?: string;
  imgClassName?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const resolved = assetUrl(src);
  if (!resolved || failed) {
    return (
      <div className={clsx("flex items-center justify-center bg-brand-soft text-brand/50", className)}>
        <ImageOff className="h-8 w-8" />
      </div>
    );
  }
  return (
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={clsx("object-cover", className, imgClassName)}
    />
  );
}

// ---------------------------------------------------------------------------
// 弹层
// ---------------------------------------------------------------------------
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = "md",
  variant = "center",
  hideClose = false,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  variant?: "center" | "sheet";
  hideClose?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const lastActiveRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    lastActiveRef.current = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      // 焦点陷阱：Tab 在弹窗内循环
      const root = dialogRef.current;
      if (!root) return;
      const nodes = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (nodes.length === 0) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === root)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => {
      const root = dialogRef.current;
      if (!root) return;
      const target = root.querySelector<HTMLElement>(
        'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])',
      );
      (target ?? root).focus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      lastActiveRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  const sizeCls = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" }[size];

  return (
    <div
      className={clsx(
        "fixed inset-0 z-50 flex justify-center bg-black/45 backdrop-blur-[1px]",
        variant === "sheet" ? "items-end sm:items-center sm:p-4" : "items-center p-4",
      )}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={clsx(
          "flex max-h-[90vh] w-full flex-col bg-white shadow-xl outline-none",
          variant === "sheet"
            ? "rounded-t-2xl sm:rounded-2xl sm:max-w-lg"
            : "rounded-2xl",
          variant === "center" && sizeCls,
        )}
        role="dialog"
        aria-modal="true"
      >
        {(title || !hideClose) && (
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
            <div className="min-w-0 truncate text-base font-semibold">{title}</div>
            {!hideClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-full p-1.5 text-ink-muted hover:bg-page hover:text-ink"
                aria-label="关闭"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmText = "确认",
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmText?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      footer={
        <>
          <button type="button" className="btn-ghost border border-line" onClick={onCancel} disabled={loading}>
            取消
          </button>
          <button
            type="button"
            className={danger ? "btn-danger" : "btn-primary"}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading && <Spinner className="h-4 w-4" />}
            {confirmText}
          </button>
        </>
      }
    >
      <div className="text-sm leading-6 text-ink-muted">{description ?? "此操作不可撤销，请确认。"}</div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 表单控件
// ---------------------------------------------------------------------------
export function Field({
  label,
  required,
  error,
  hint,
  children,
  className,
}: {
  label?: ReactNode;
  required?: boolean;
  error?: string | null;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {label && (
        <label className="label">
          {label}
          {required && <span className="ml-0.5 text-danger">*</span>}
        </label>
      )}
      {children}
      {hint && <div className="mt-1 text-xs text-ink-muted">{hint}</div>}
      {error && <div className="field-error">{error}</div>}
    </div>
  );
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={clsx("input", className)} />;
}

export function Switch({
  checked,
  onChange,
  disabled = false,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-brand" : "bg-gray-300",
      )}
    >
      <span
        className={clsx(
          "inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition",
          checked ? "translate-x-[22px]" : "translate-x-[3px]",
        )}
        style={{ height: 18, width: 18 }}
      />
    </button>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= 0) return null;
  const pages: number[] = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(totalPages, page + 2);
  for (let i = start; i <= end; i++) pages.push(i);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 text-sm text-ink-muted">
      <span>
        共 {total} 条 · 第 {page} / {totalPages} 页
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-white disabled:opacity-40"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          aria-label="上一页"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        {start > 1 && <span className="px-1">…</span>}
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            className={clsx(
              "h-9 min-w-9 rounded-full px-2 text-sm font-medium",
              p === page ? "bg-brand text-white" : "border border-line bg-white hover:bg-brand-soft",
            )}
          >
            {p}
          </button>
        ))}
        {end < totalPages && <span className="px-1">…</span>}
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-white disabled:opacity-40"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
          aria-label="下一页"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function CopyButton({ text, label = "复制" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
      onClick={async () => {
        const { copyText } = await import("@/lib/clipboard");
        const ok = await copyText(text);
        if (ok) {
          setDone(true);
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setDone(false), 1500);
        }
      }}
    >
      {done ? "已复制" : label}
    </button>
  );
}

// ---------------------------------------------------------------------------
// 全局 Toast 容器
// ---------------------------------------------------------------------------
export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[86px] z-[100] flex flex-col items-center gap-2 px-4 md:bottom-8">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex max-w-[88vw] items-center gap-2 rounded-full bg-[#1D1B2E] px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_10px_28px_rgba(0,0,0,.22)] sm:max-w-md"
          role={t.kind === "error" ? "alert" : "status"}
        >
          {t.kind === "success" && <CheckCircle2 className="h-4 w-4 shrink-0" />}
          {t.kind === "error" && <AlertCircle className="h-4 w-4 shrink-0" />}
          {t.kind === "info" && <Info className="h-4 w-4 shrink-0" />}
          <span className="leading-5">{t.message}</span>
          {t.actionLabel && t.onAction && (
            <button
              type="button"
              className="ml-1 shrink-0 font-semibold underline underline-offset-2"
              onClick={() => {
                t.onAction?.();
                dismiss(t.id);
              }}
            >
              {t.actionLabel}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
