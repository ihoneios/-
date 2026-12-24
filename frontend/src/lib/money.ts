/** 金额工具：后端一律使用整数分，展示为元 */
export function formatYuan(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "¥0.00";
  const value = cents / 100;
  return `¥${value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** 分 → 输入框里的元字符串（不带符号），如 3500 → "35.00" */
export function fenToYuanInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toFixed(2);
}

/** 元字符串 → 分；非法输入返回 null，最多两位小数 */
export function yuanToFen(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [intPart, decPart = ""] = raw.split(".");
  const fen = Number(intPart) * 100 + Number((decPart + "00").slice(0, 2));
  return Number.isSafeInteger(fen) ? fen : null;
}

export function formatPriceRange(min: number, max: number): string {
  if (min === max) return formatYuan(min);
  return `${formatYuan(min)} - ${formatYuan(max)}`;
}

/** 价格简写：整元省略小数（¥58），否则保留两位（¥58.50）—— 用于商品卡/详情/订单展示 */
export function formatYuanShort(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "¥0";
  if (cents % 100 === 0) return `¥${cents / 100}`;
  return formatYuan(cents);
}

/** 金额数字部分（不含 ¥）：整元不带小数，否则两位小数带千分位 */
export function formatYuanNumber(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "0";
  const value = cents / 100;
  const whole = cents % 100 === 0;
  return value.toLocaleString("zh-CN", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
}
