import { themeColors } from "@/lib/theme-constants";
import { formatCurrency } from "@/lib/formatCurrency";

/** Format an amount in its own currency (a lot's currency, never assumed EUR). */
export function formatMoney(n: number, currency: string) {
  return formatCurrency(n, currency || "EUR", 2);
}

/** Signed variant for gains: "+€12.00" / "-$3.50". */
export function formatSignedMoney(n: number, currency: string) {
  return `${n >= 0 ? "+" : ""}${formatMoney(n, currency)}`;
}

export function plColor(value: number) {
  return value >= 0 ? themeColors.success : themeColors.error;
}

export function holdingPeriod(
  openDate: string,
  closeDate: string | null,
): string {
  const start = new Date(openDate);
  const end = closeDate ? new Date(closeDate) : new Date();
  const diffMs = end.getTime() - start.getTime();
  const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  const years = Math.floor(days / 365);
  const remainMonths = Math.floor((days % 365) / 30);
  return remainMonths > 0 ? `${years}y ${remainMonths}mo` : `${years}y`;
}
