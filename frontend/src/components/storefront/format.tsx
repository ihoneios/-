import { formatYuan } from "@/lib/money";

export function FenToYuanRange({ min, max }: { min: number; max: number }) {
  if (min === max) {
    return <span className="text-base font-bold tabular-nums text-brand">{formatYuan(min)}</span>;
  }
  return (
    <span className="text-base font-bold tabular-nums text-brand">
      {formatYuan(min)}
      <span className="mx-0.5 text-xs font-normal text-ink-muted">~</span>
      {formatYuan(max)}
    </span>
  );
}

export function formatMonth(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  const m = /^(\d{4})-(\d{2})/.exec(dateStr);
  if (!m) return dateStr;
  return `${m[1]} 年 ${Number(m[2])} 月`;
}
