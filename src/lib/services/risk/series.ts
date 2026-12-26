/** Price-series primitives for the risk views — pure, no I/O.
 *
 * A Series is two parallel arrays of ISO dates (YYYY-MM-DD, ascending, unique)
 * and values. Every function here is total: bad input yields an empty series
 * or null, never a throw, so one broken symbol cannot take a whole page down. */

export interface Series {
  dates: string[];
  values: number[];
}

export const EMPTY: Series = { dates: [], values: [] };

export interface RawBar {
  date: string;
  close: number | null | undefined;
  adjclose?: number | null;
  high?: number | null;
  low?: number | null;
}

export interface CleanNote {
  code: "UNIT_SWITCH_FIXED" | "BAD_TICKS_TRIMMED" | "NULLS_DROPPED" | "LARGE_MOVES";
  detail: string;
}

/** Yahoo quotes some London lines in pence ("GBp"/"GBX"). Map to the ISO
 * currency and the factor that turns the quoted number into that currency. */
export function normalizeCurrency(currency: string | null | undefined): {
  ccy: string;
  scale: number;
} {
  if (!currency) return { ccy: "", scale: 1 };
  if (currency === "GBp" || currency === "GBX" || currency === "GBx") return { ccy: "GBP", scale: 0.01 };
  if (currency === "ZAc" || currency === "ZAC") return { ccy: "ZAR", scale: 0.01 };
  if (currency === "ILA") return { ccy: "ILS", scale: 0.01 };
  return { ccy: currency.toUpperCase(), scale: 1 };
}

/** Index of the last date <= d (binary search), or -1. */
export function asOfIndex(dates: string[], d: string): number {
  let lo = 0;
  let hi = dates.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= d) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Value on or before d, or null when d precedes the series. */
export function asOf(s: Series, d: string): number | null {
  const i = asOfIndex(s.dates, d);
  return i < 0 ? null : s.values[i];
}

/** Sample a series on a grid of dates (carry-forward). Null before its start. */
export function sampleOn(s: Series, grid: string[]): (number | null)[] {
  const out: (number | null)[] = new Array(grid.length).fill(null);
  if (!s.dates.length) return out;
  let j = -1;
  for (let i = 0; i < grid.length; i++) {
    while (j + 1 < s.dates.length && s.dates[j + 1] <= grid[i]) j++;
    out[i] = j >= 0 ? s.values[j] : null;
  }
  return out;
}

export function slice(s: Series, from?: string, to?: string): Series {
  const dates: string[] = [];
  const values: number[] = [];
  for (let i = 0; i < s.dates.length; i++) {
    const d = s.dates[i];
    if ((from && d < from) || (to && d > to)) continue;
    dates.push(d);
    values.push(s.values[i]);
  }
  return { dates, values };
}

export function first(s: Series): string | null {
  return s.dates.length ? s.dates[0] : null;
}

export function last(s: Series): string | null {
  return s.dates.length ? s.dates[s.dates.length - 1] : null;
}

const DAY_MS = 86_400_000;

export function toDate(d: string): Date {
  return new Date(`${d}T00:00:00Z`);
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  return isoDate(new Date(toDate(d).getTime() + n * DAY_MS));
}

export function addYears(d: string, n: number): string {
  const dt = toDate(d);
  dt.setUTCFullYear(dt.getUTCFullYear() + n);
  return isoDate(dt);
}

export function yearsBetween(a: string, b: string): number {
  return (toDate(b).getTime() - toDate(a).getTime()) / (365.25 * DAY_MS);
}

/** Years of history a series spans (0 for empty). */
export function historyYears(s: Series): number {
  return s.dates.length < 2 ? 0 : yearsBetween(s.dates[0], s.dates[s.dates.length - 1]);
}

/**
 * Turn raw Yahoo bars into a clean series.
 *
 * - drops null / non-positive closes;
 * - fixes a unit switch (a single day ratio of ~100x or ~1/100x — Yahoo mixing
 *   pence and pounds on LSE lines) by rescaling the EARLIER segment;
 * - for funds / indices / ETCs only (`kind !== "equity"`), where a >60% one-day
 *   move is a data error, trims everything up to and including the last such
 *   jump inside the first two years of data (launch placeholder prints, mixed
 *   feeds). Equities keep large moves — they can be real — but are flagged.
 *
 * Uses adjclose (dividends + splits) when present, else close.
 */
export function cleanBars(
  bars: RawBar[],
  kind: "equity" | "fund" | "index" | "crypto" | "future",
): { series: Series; notes: CleanNote[] } {
  const notes: CleanNote[] = [];
  const pts: { date: string; v: number }[] = [];
  let dropped = 0;
  const seen = new Set<string>();
  for (const b of bars) {
    const v = b.adjclose != null && Number.isFinite(b.adjclose) && b.adjclose > 0 ? b.adjclose : b.close;
    if (v == null || !Number.isFinite(v) || v <= 0 || seen.has(b.date)) {
      dropped++;
      continue;
    }
    seen.add(b.date);
    pts.push({ date: b.date, v });
  }
  pts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (dropped > 0) notes.push({ code: "NULLS_DROPPED", detail: `${dropped} empty or non-positive prints dropped` });

  // Unit switch: rescale everything before the switch so the join is continuous.
  for (let i = 1; i < pts.length; i++) {
    const r = pts[i].v / pts[i - 1].v;
    if ((r > 70 && r < 140) || (r > 1 / 140 && r < 1 / 70)) {
      const factor = r > 1 ? 100 : 0.01;
      for (let k = 0; k < i; k++) pts[k].v *= factor;
      notes.push({
        code: "UNIT_SWITCH_FIXED",
        detail: `prices before ${pts[i].date} rescaled x${factor} (pence/pounds switch in the feed)`,
      });
    }
  }

  let start = 0;
  if (kind === "fund" || kind === "index") {
    const horizon = pts.length ? addYears(pts[0].date, 2) : "";
    let lastBad = -1;
    for (let i = 1; i < pts.length && pts[i].date <= horizon; i++) {
      const r = pts[i].v / pts[i - 1].v;
      if (r > 1.6 || r < 1 / 1.6) lastBad = i;
    }
    if (lastBad > 0) {
      start = lastBad;
      notes.push({
        code: "BAD_TICKS_TRIMMED",
        detail: `history before ${pts[lastBad].date} dropped (inconsistent prints in the feed)`,
      });
    }
  } else if (kind === "equity") {
    let big = 0;
    for (let i = 1; i < pts.length; i++) {
      const r = pts[i].v / pts[i - 1].v;
      if (r > 1.6 || r < 1 / 1.6) big++;
    }
    if (big > 0) notes.push({ code: "LARGE_MOVES", detail: `${big} one-day moves beyond +60%/-37.5% kept as reported` });
  }

  const kept = pts.slice(start);
  return { series: { dates: kept.map((p) => p.date), values: kept.map((p) => p.v) }, notes };
}

/** The ECB quotes every currency as units per 1 EUR, so the euro itself needs no series. */
const needsRates = (ccy: string) => ccy !== "EUR";

/**
 * Convert a local-currency series into the base currency with ECB reference rates
 * (units of a currency per 1 EUR, crossed through the euro):
 * base value = local / rate(ccy) × rate(base), each rate on or before that day.
 * `perEur` is the series of `ccy`, `basePerEur` the series of `base`; the euro needs none.
 * Days before the first rate are dropped (never silently zeroed).
 */
export function toBase(
  s: Series,
  ccy: string,
  perEur: Series | null,
  base: string = "EUR",
  basePerEur: Series | null = null,
): Series {
  if (ccy === base) return s;
  if (needsRates(ccy) && (!perEur || !perEur.dates.length)) return EMPTY;
  if (needsRates(base) && (!basePerEur || !basePerEur.dates.length)) return EMPTY;
  const dates: string[] = [];
  const values: number[] = [];
  let jc = -1;
  let jb = -1;
  for (let i = 0; i < s.dates.length; i++) {
    if (needsRates(ccy)) while (jc + 1 < perEur!.dates.length && perEur!.dates[jc + 1] <= s.dates[i]) jc++;
    if (needsRates(base)) while (jb + 1 < basePerEur!.dates.length && basePerEur!.dates[jb + 1] <= s.dates[i]) jb++;
    if ((needsRates(ccy) && jc < 0) || (needsRates(base) && jb < 0)) continue;
    const rc = needsRates(ccy) ? perEur!.values[jc] : 1;
    const rb = needsRates(base) ? basePerEur!.values[jb] : 1;
    if (!(rc > 0) || !(rb > 0)) continue;
    dates.push(s.dates[i]);
    values.push((s.values[i] / rc) * rb);
  }
  return { dates, values };
}

/** Base-currency value of one unit of `ccy` on `date` (latest when omitted); null without rates. */
export function unitValue(
  fx: Map<string, Series>,
  ccy: string,
  base: string = "EUR",
  date: string | null = null,
): number | null {
  if (ccy === base) return 1;
  const rateOf = (c: string): number | null => {
    if (!needsRates(c)) return 1;
    const s = fx.get(c);
    if (!s || !s.dates.length) return null;
    const r = asOf(s, date ?? s.dates[s.dates.length - 1]);
    return r !== null && r > 0 ? r : null;
  };
  const rc = rateOf(ccy);
  const rb = rateOf(base);
  return rc === null || rb === null ? null : rb / rc;
}

/** A constant series (cash in the base currency) on the given dates. */
export function flat(dates: string[], v = 1): Series {
  return { dates: [...dates], values: dates.map(() => v) };
}

/**
 * Base-currency value of one unit of a foreign currency over time (USD cash held by an investor
 * reporting in euro, pounds, …), on the dates of the foreign currency's own rate series.
 */
export function cashInBase(foreignPerEur: Series, base: string = "EUR", basePerEur: Series | null = null): Series {
  if (!needsRates(base)) {
    return { dates: [...foreignPerEur.dates], values: foreignPerEur.values.map((r) => (r > 0 ? 1 / r : NaN)) };
  }
  if (!basePerEur || !basePerEur.dates.length) return EMPTY;
  const dates: string[] = [];
  const values: number[] = [];
  foreignPerEur.dates.forEach((d, i) => {
    const rb = asOf(basePerEur, d);
    const rc = foreignPerEur.values[i];
    if (rb === null || !(rb > 0) || !(rc > 0)) return;
    dates.push(d);
    values.push(rb / rc);
  });
  return { dates, values };
}

/** The Friday on or before d. */
export function fridayOnOrBefore(d: string): string {
  const dt = toDate(d);
  const dow = dt.getUTCDay(); // 0 Sun … 5 Fri
  const back = (dow - 5 + 7) % 7;
  return addDays(d, -back);
}

/** `weeks + 1` Fridays ending on the Friday on or before `end` (ascending) —
 * i.e. enough points for `weeks` weekly returns. */
export function fridayGrid(end: string, weeks: number): string[] {
  const f = fridayOnOrBefore(end);
  const out: string[] = [];
  for (let k = weeks; k >= 0; k--) out.push(addDays(f, -7 * k));
  return out;
}

/**
 * Splice: own history where it exists, the proxy's RETURNS before it, scaled so
 * the level is continuous at the join. Used for full-history constant-weight
 * sleeve/book series. Result starts at the proxy's first date (or own's, if the
 * proxy is empty) and runs on the union calendar.
 */
export function splice(own: Series, proxy: Series): Series {
  if (!own.dates.length) return proxy;
  if (!proxy.dates.length) return own;
  const join = own.dates[0];
  const pAtJoin = asOf(proxy, join);
  if (pAtJoin == null || proxy.dates[0] >= join) return own;
  const scale = own.values[0] / pAtJoin;
  const dates: string[] = [];
  const values: number[] = [];
  for (let i = 0; i < proxy.dates.length && proxy.dates[i] < join; i++) {
    dates.push(proxy.dates[i]);
    values.push(proxy.values[i] * scale);
  }
  return { dates: dates.concat(own.dates), values: values.concat(own.values) };
}
