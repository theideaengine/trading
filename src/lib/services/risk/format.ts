/** Display formatting for the risk views — pure, client-safe. Real minus sign
 * (U+2212), amounts with thousands separators in the base currency, fractions in → percent strings out. */

import { getCurrencySymbol } from "@/lib/formatCurrency";

const MINUS = "−";

function sign(n: number, plus = false): string {
  if (n < 0) return MINUS;
  return plus && n > 0 ? "+" : "";
}

/** The currency sign for a code ("€", "$", "£"); other codes stand for themselves. */
export function currencySign(ccy: string): string {
  return getCurrencySymbol(ccy);
}

/** €12,345 (no decimals), in the currency given. */
export function money(n: number | null | undefined, ccy: string, plus = false): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const r = Math.round(n);
  const sym = currencySign(ccy);
  if (r === 0) return `${sym}0`;
  return `${sign(r, plus)}${sym}${Math.abs(r).toLocaleString("en-US")}`;
}

/** −€26.2k / €100k / €850, in the currency given. */
export function moneyK(n: number | null | undefined, ccy: string, plus = false): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  const sym = currencySign(ccy);
  if (a < 1000) return `${sign(n, plus)}${sym}${Math.round(a)}`;
  const k = a / 1000;
  const s = k >= 100 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, "");
  return `${sign(n, plus)}${sym}${s}k`;
}

/** Fraction → percent string: −0.253 → "−25.3%". */
export function pct(n: number | null | undefined, dp = 1, plus = false): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const v = n * 100;
  const s = Math.abs(v).toFixed(dp);
  if (Number(s) === 0) return `${(0).toFixed(dp)}%`;
  return `${sign(v, plus)}${s}%`;
}

export function num(n: number | null | undefined, dp = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const s = Math.abs(n).toFixed(dp);
  return `${n < 0 && Number(s) !== 0 ? MINUS : ""}${s}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2008-11-20" → "Nov 2008". */
export function monthYear(d: string | null | undefined): string {
  if (!d || d.length < 7) return "—";
  return `${MONTHS[Number(d.slice(5, 7)) - 1] ?? "?"} ${d.slice(0, 4)}`;
}

/** "2026-09-18" → "18 Sep 2026". */
export function dayMonthYear(d: string | null | undefined): string {
  if (!d || d.length < 10) return "—";
  return `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1] ?? "?"} ${d.slice(0, 4)}`;
}

/** "2026-11-03" → "3 Nov". */
export function dayMonth(d: string | null | undefined): string {
  if (!d || d.length < 10) return "—";
  return `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1] ?? "?"}`;
}

export function years(n: number | null | undefined, dp = 1): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${n.toFixed(dp)}y`;
}

/** Whole days between an ISO datetime/date and now. */
export function ageDays(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isFinite(t) ? Math.floor((now - t) / 86_400_000) : null;
}
