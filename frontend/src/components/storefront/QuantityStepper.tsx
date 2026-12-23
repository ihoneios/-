import { Minus, Plus } from "lucide-react";
import clsx from "clsx";

export function QuantityStepper({
  value,
  min = 1,
  max = 99,
  onChange,
  disabled = false,
  size = "md",
}: {
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const btn = size === "sm" ? "h-7 w-7" : "h-8 w-8";
  const box = size === "sm" ? "h-7 w-9 text-xs" : "h-8 w-11 text-sm";
  return (
    <div className="inline-flex items-center overflow-hidden rounded-full border border-line bg-white">
      <button
        type="button"
        aria-label="减少数量"
        className={clsx(btn, "flex items-center justify-center text-ink-muted disabled:opacity-35")}
        disabled={disabled || value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label="数量"
        className={clsx(box, "border-x border-line text-center outline-none")}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ""));
          if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
      />
      <button
        type="button"
        aria-label="增加数量"
        className={clsx(btn, "flex items-center justify-center text-ink-muted disabled:opacity-35")}
        disabled={disabled || value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
