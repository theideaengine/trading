// Builds an aligned daily-returns matrix for a basket of tickers, sourced
// through the existing cached getHistoricalPrices() (reuses the 5-min price
// cache; does NOT hit Yahoo independently). Parity note vs the Python scripts:
// they use Adj Close; this uses close. Close-to-close % change is the standard
// research input and matches the existing TS performance route.

import { getHistoricalPrices } from "../yahooFinance";

/** Returns per year of a basket: crypto trades every day, shares on about 252. A mixed basket is aligned on share days. */
export function periodsPerYear(tickers: string[]): number {
  return tickers.length > 0 && tickers.every((t) => /-(USD|EUR|GBP|USDT)$/i.test(t)) ? 365 : 252;
}

export type Period = "1mo" | "3mo" | "6mo" | "1y" | "2y" | "5y";

export interface ReturnsMatrix {
  tickers: string[];
  /** dates aligned across all tickers (intersection), chronological */
  dates: string[];
  /** returns[i] = daily-return series for tickers[i], aligned to dates */
  returns: number[][];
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
        byTicker.set(t, closeByDate);
      }
    }),
  );
  const perTicker = upper.map(
    (t) => byTicker.get(t) ?? new Map<string, number>(),
  );

  // Align the closes first and take the returns between shared dates, so no ticker loses the days in between.
  const shared = [...(perTicker[0]?.keys() ?? [])].filter((d) => perTicker.every((m) => m.has(d))).sort();
  const dates = shared.slice(1);
  const returns = perTicker.map((m) => dates.map((d, i) => m.get(d)! / m.get(shared[i])! - 1));

  return { tickers: upper, dates, returns };
}
