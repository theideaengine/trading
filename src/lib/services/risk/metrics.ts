/** Per-series risk facts — pure, total. Percentages are returned as
 * FRACTIONS (−0.25 = −25%) so callers format once. */

import { type Series, addYears, asOfIndex, yearsBetween, sampleOn } from "./series";

export interface Drawdown {
  /** Deepest peak-to-trough fall, as a fraction (≤ 0). */
  dd: number;
  peakDate: string;
  troughDate: string;
  /** First date the prior peak was regained after the trough; null = not yet. */
  recoveryDate: string | null;
  recovered: boolean;
  /** Years from peak to recovery — or to the last date when not recovered. */
  underwaterYears: number;
}

/** Maximum drawdown of a price/value path, with dates and recovery. */
export function maxDrawdown(s: Series): Drawdown | null {
  const n = s.values.length;
  if (n < 2) return null;
  let peakI = 0;
  let best = 0;
  let bestPeak = 0;
  let bestTrough = 0;
  for (let i = 1; i < n; i++) {
    if (s.values[i] > s.values[peakI]) peakI = i;
    const dd = s.values[i] / s.values[peakI] - 1;
    if (dd < best) {
      best = dd;
      bestPeak = peakI;
      bestTrough = i;
    }
  }
  if (best === 0) {
    return {
      dd: 0,
      peakDate: s.dates[0],
      troughDate: s.dates[0],
      recoveryDate: s.dates[0],
      recovered: true,
      underwaterYears: 0,
    };
  }
  const peakV = s.values[bestPeak];
  let rec = -1;
  for (let i = bestTrough + 1; i < n; i++) {
    if (s.values[i] >= peakV) {
      rec = i;
      break;
    }
  }
  const endDate = rec >= 0 ? s.dates[rec] : s.dates[n - 1];
  return {
    dd: best,
    peakDate: s.dates[bestPeak],
    troughDate: s.dates[bestTrough],
    recoveryDate: rec >= 0 ? s.dates[rec] : null,
    recovered: rec >= 0,
    underwaterYears: yearsBetween(s.dates[bestPeak], endDate),
  };
}

/** Distance of the last value below the all-time high (fraction ≤ 0). */
export function currentDrawdown(s: Series): { dd: number; athDate: string } | null {
  if (!s.values.length) return null;
  let hi = 0;
  for (let i = 1; i < s.values.length; i++) if (s.values[i] > s.values[hi]) hi = i;
  return { dd: s.values[s.values.length - 1] / s.values[hi] - 1, athDate: s.dates[hi] };
}

export interface RollingReturn {
  /** Total return over the window (fraction). */
  total: number;
  /** Annualised (fraction per year). */
  perYear: number;
  startDate: string;
  endDate: string;
}

/** Worst total return over any `years`-long holding window (calendar years,
 * start value taken on or before end − years). Null when history is shorter. */
export function worstRollingReturn(s: Series, years: number): RollingReturn | null {
  const n = s.dates.length;
  if (n < 2) return null;
  if (addYears(s.dates[0], years) > s.dates[n - 1]) return null;
  let worst: RollingReturn | null = null;
  for (let i = 0; i < n; i++) {
    const startD = addYears(s.dates[i], -years);
    if (startD < s.dates[0]) continue;
    const j = asOfIndex(s.dates, startD);
    if (j < 0) continue;
    const total = s.values[i] / s.values[j] - 1;
    if (!worst || total < worst.total) {
      worst = {
        total,
        perYear: Math.pow(1 + total, 1 / years) - 1,
        startDate: s.dates[j],
        endDate: s.dates[i],
      };
    }
  }
  return worst;
}

/** Log returns between consecutive grid samples. Null where either side is missing. */
export function logReturnsOnGrid(s: Series, grid: string[]): (number | null)[] {
  const v = sampleOn(s, grid);
  const out: (number | null)[] = [];
  for (let i = 1; i < v.length; i++) {
    const a = v[i - 1];
    const b = v[i];
    out.push(a != null && b != null && a > 0 && b > 0 ? Math.log(b / a) : null);
  }
  return out;
}

/** True when every return in the window is present. */
export function complete(r: (number | null)[]): r is number[] {
  return r.length > 0 && r.every((x) => x != null && Number.isFinite(x));
}

export function mean(x: number[]): number {
  return x.length ? x.reduce((a, b) => a + b, 0) / x.length : 0;
}

/** Sample covariance (n − 1). */
export function covariance(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (n - 1);
}

/** Annualised volatility from periodic returns. */
export function annualVol(r: number[], periodsPerYear: number): number {
  return Math.sqrt(Math.max(0, covariance(r, r)) * periodsPerYear);
}

/** Beta of r against market m (same periods). Null if the market has no variance. */
export function beta(r: number[], m: number[]): number | null {
  const vm = covariance(m, m);
  if (!(vm > 0)) return null;
  return covariance(r, m) / vm;
}

/** Covariance matrix (annualised) of the rows of R (assets × periods). */
export function covMatrix(R: number[][], periodsPerYear: number): number[][] {
  const k = R.length;
  const C: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
  for (let i = 0; i < k; i++) {
    for (let j = i; j < k; j++) {
      const c = covariance(R[i], R[j]) * periodsPerYear;
      C[i][j] = c;
      C[j][i] = c;
    }
  }
  return C;
}
