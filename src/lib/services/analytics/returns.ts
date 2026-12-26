// Builds an aligned daily-returns matrix for a basket of tickers, sourced
// through the existing cached getHistoricalPrices() (reuses the 5-min price
// cache; does NOT hit Yahoo independently). Parity note vs the Python scripts:
// they use Adj Close; this uses close. Close-to-close % change is the standard
// research input and matches the existing TS performance route.

import { getHistoricalPrices } from "../yahooFinance";

export type Period = "1mo" | "3mo" | "6mo" | "1y" | "2y" | "5y";

export interface ReturnsMatrix {
  tickers: string[];
  /** dates aligned across all tickers (intersection), chronological */
  dates: string[];
  /** returns[i] = daily-return series for tickers[i], aligned to dates */
  returns: number[][];
}

/** Simple daily returns from a close-price series: r_t = p_t/p_{t-1} - 1 */
function toReturns(closeByDate: Map<string, number>): Map<string, number> {
  const entries = [...closeByDate.entries()].sort((a, b) =>
    a[0] < b[0] ? -1 : 1,
  );
  const out = new Map<string, number>();
  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1][1];
    const curr = entries[i][1];
    if (prev > 0) out.set(entries[i][0], curr / prev - 1);
  }
  return out;
}

/**
 * Fetch and align daily returns for the given tickers over `period`.
 * Dates are intersected so every ticker has a value on every kept date.
 */
export async function buildReturnsMatrix(
  tickers: string[],
  period: Period = "1y",
): Promise<ReturnsMatrix> {
  const upper = tickers.map((t) => t.toUpperCase());

  // Bounded concurrency instead of Promise.all — up to 20 tickers would
  // otherwise burst the underlying Yahoo fetch on a cold price cache.
  const CONC = 5;
  const byTicker = new Map<string, Map<string, number>>();
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONC, upper.length) }, async () => {
      while (cursor < upper.length) {
        const t = upper[cursor++];
        const prices = await getHistoricalPrices(t, period);
        const closeByDate = new Map<string, number>();
        for (const p of prices) {
          if (p.close > 0) closeByDate.set(p.date, p.close);
        }
        byTicker.set(t, toReturns(closeByDate));
      }
    }),
  );
  const perTicker = upper.map(
    (t) => byTicker.get(t) ?? new Map<string, number>(),
  );

  // Intersect dates across all tickers.
  let commonDates: string[] | null = null;
  for (const m of perTicker) {
    const ds = [...m.keys()];
    commonDates =
      commonDates === null
        ? ds
        : commonDates.filter((d) => m.has(d));
  }
  const dates = (commonDates ?? []).sort((a, b) => (a < b ? -1 : 1));

  const returns = perTicker.map((m) => dates.map((d) => m.get(d) as number));

  return { tickers: upper, dates, returns };
}
