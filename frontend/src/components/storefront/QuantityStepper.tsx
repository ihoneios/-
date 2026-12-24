import { Minus, Plus } from "lucide-react";
import clsx from "clsx";

/** 数量步进器（.stepper）：受控组件，边界由 min/max 决定 */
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
  return (
    <div className={clsx("stepper", size === "sm" && "small")}>
      <button
        type="button"
        aria-label="减少数量"
        disabled={disabled || value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus size={size === "sm" ? 14 : 16} />
      </button>
      <span aria-live="polite">{value}</span>
      <button
        type="button"
        aria-label="增加数量"
        disabled={disabled || value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus size={size === "sm" ? 14 : 16} />
      </button>
    </div>
  );
}
