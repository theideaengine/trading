/* The overview page's arithmetic — pure. */

export interface Holding {
  id: string;
  ticker: string;
  shares: number;
  dailyChangePercent: number;
  unrealizedPLPercent: number;
  /** All of these are in the base currency; null when the row has no price or no exchange rate. */
  valueInTotals: number | null;
  dailyChangeInTotals: number;
  costInTotals: number | null;
  unrealizedPLInTotals: number | null;
  unpriced: boolean;
  positionCurrency: string;
  /** "Since bought" leaves the exchange rate out: the cost is converted at today's rate. */
  fxLeftOut: boolean;
}

const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);

/** The same share in two accounts is one holding, with both accounts in every figure. */
export function mergeHoldings<T extends Holding>(positions: T[]): T[] {
  const by = new Map<string, T>();
  for (const p of positions) {
    const seen = by.get(p.ticker);
    if (!seen) {
      by.set(p.ticker, p);
      continue;
    }
    const cost = sum(seen.costInTotals, p.costInTotals);
    const pl = sum(seen.unrealizedPLInTotals, p.unrealizedPLInTotals);
    by.set(p.ticker, {
      ...seen,
      shares: seen.shares + p.shares,
      // A hand-kept account has no day change of its own: take the quoted one.
      dailyChangePercent: seen.dailyChangePercent || p.dailyChangePercent,
      unrealizedPLPercent: cost !== null && pl !== null && cost > 0 ? (pl / cost) * 100 : seen.unrealizedPLPercent,
      valueInTotals: sum(seen.valueInTotals, p.valueInTotals),
      dailyChangeInTotals: seen.dailyChangeInTotals + p.dailyChangeInTotals,
      costInTotals: cost,
      unrealizedPLInTotals: pl,
      unpriced: seen.unpriced || p.unpriced,
      fxLeftOut: seen.fxLeftOut || p.fxLeftOut,
    });
  }
  return [...by.values()].sort((a, b) => (b.valueInTotals ?? 0) - (a.valueInTotals ?? 0));
}

/** The holding that moved the day's total most, in the base currency. */
export function movedMost<T extends Holding>(holdings: T[], day: number): T | undefined {
  return [...holdings].sort((a, b) => (day < 0 ? a.dailyChangeInTotals - b.dailyChangeInTotals : b.dailyChangeInTotals - a.dailyChangeInTotals))[0];
}

/** What the "Next up" box says without an event. It only claims there is nothing when every name was looked up. */
export function noEventText(tracked: number | null, uncovered: number): string {
  if (tracked === null) return "Dates are not available right now";
  if (tracked > 0 && uncovered >= tracked) return "Dates not looked up yet";
  if (uncovered > 0) return "Nothing in the next 14 days among the dates looked up";
  return "Nothing in the next 14 days";
}

/** Why portfolio value alerts do not fire at the moment (null: they do). No alert on a figure that lacks a part. */
export function valueAlertHold(portfolios: { name: string; value: number | null; exclusions: string[] }[]): string | null {
  const why = portfolios
    .filter((p) => p.value === null || p.exclusions.length > 0)
    .map((p) => `${p.name}: ${p.exclusions.join(". ") || "no value"}`);
  return why.length ? why.join("; ") : null;
}
