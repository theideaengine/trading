/* Goals projection — pure, no I/O.
 *
 * Monthly compounding: each month the balance grows by the monthly rate
 * (annual rate converted geometrically, (1+r)^(1/12) − 1), then the monthly
 * contribution is added at month end. Nominal base-currency amounts, no tax, no inflation —
 * labelled as such on the page. The ±band shows the same plan at the
 * expected rate ± `bandPp` percentage points.
 */

export interface GoalInput {
  /** Starting value, base currency. */
  start: number;
  /** Contribution added at each month end, base currency (negative = withdrawal). */
  monthly: number;
  /** Expected annual return, percent (7 = 7 %/yr). */
  annualRatePct: number;
  /** Projection length in months. */
  months: number;
}

export interface ProjectionPoint {
  month: number;
  value: number;
  low: number;
  high: number;
  contributed: number;
}

export const DEFAULT_BAND_PP = 3;

export function monthlyRate(annualRatePct: number): number {
  const a = annualRatePct / 100;
  if (a <= -1) return -1;
  return Math.pow(1 + a, 1 / 12) - 1;
}

/** Value after `months` months (closed form; r = 0 handled). */
export function futureValue(start: number, monthly: number, annualRatePct: number, months: number): number {
  const n = Math.max(0, Math.floor(months));
  const r = monthlyRate(annualRatePct);
  if (Math.abs(r) < 1e-12) return start + monthly * n;
  const g = Math.pow(1 + r, n);
  return start * g + monthly * ((g - 1) / r);
}

/** Month-by-month path with the ±band. Month 0 = today. */
export function project(input: GoalInput, bandPp = DEFAULT_BAND_PP): ProjectionPoint[] {
  const n = Math.max(0, Math.min(1200, Math.floor(input.months)));
  const out: ProjectionPoint[] = [];
  for (let m = 0; m <= n; m++) {
    out.push({
      month: m,
      value: futureValue(input.start, input.monthly, input.annualRatePct, m),
      low: futureValue(input.start, input.monthly, input.annualRatePct - bandPp, m),
      high: futureValue(input.start, input.monthly, input.annualRatePct + bandPp, m),
      contributed: input.start + input.monthly * m,
    });
  }
  return out;
}

/** Monthly contribution that reaches `target` in `months` at the given rate.
 * 0 when the start alone gets there; null for months ≤ 0 and target not met. */
export function requiredMonthly(start: number, target: number, annualRatePct: number, months: number): number | null {
  const n = Math.floor(months);
  if (n <= 0) return start >= target ? 0 : null;
  const r = monthlyRate(annualRatePct);
  const g = Math.abs(r) < 1e-12 ? 1 : Math.pow(1 + r, n);
  const fromStart = start * g;
  if (fromStart >= target) return 0;
  const annuity = Math.abs(r) < 1e-12 ? n : (g - 1) / r;
  return (target - fromStart) / annuity;
}

/** Annual rate (percent) that reaches `target` with the given contribution.
 * Bisection over −99 %…+200 %/yr; null when even +200 % does not get there
 * or months ≤ 0. Returns the lower bound when −99 % already reaches it. */
export function requiredRate(start: number, monthly: number, target: number, months: number): number | null {
  const n = Math.floor(months);
  if (n <= 0) return null;
  let lo = -99;
  let hi = 200;
  const f = (rate: number) => futureValue(start, monthly, rate, n) - target;
  if (f(lo) >= 0) return lo;
  if (f(hi) < 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) >= 0) hi = mid;
    else lo = mid;
    if (hi - lo < 1e-6) break;
  }
  return Math.round(hi * 1000) / 1000;
}

/** First month the path reaches the target, or null. */
export function monthReached(path: ProjectionPoint[], target: number, key: "value" | "low" | "high" = "value"): number | null {
  for (const p of path) if (p[key] >= target) return p.month;
  return null;
}

/** "Feb 2027": the calendar month `months` after `from`. Counted from the first of the month, so the 31st skips none. */
export function monthLabel(from: Date, months: number): string {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months, 1));
  return d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}

/** Whole months from `from` to `to` (calendar months, day-of-month aware). */
export function monthsBetween(from: Date, to: Date): number {
  let m = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() < from.getUTCDate()) m -= 1;
  return Math.max(0, m);
}
