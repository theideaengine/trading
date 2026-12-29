/* Rebalance arithmetic — pure. Everything is in the portfolio's base currency; cash counts towards the whole. */

export interface RebalancePosition {
  ticker: string;
  shares: number;
  /** Price per share in the currency the share trades in. */
  currentPrice: number;
  /** Value in the base currency; null when the row has no price or no exchange rate. */
  convertedMarketValue: number | null;
}

export interface RebalanceRow {
  ticker: string;
  currentValue: number;
  currentPct: number;
  targetPct: number;
  diffPct: number;
  action: "BUY" | "SELL" | "HOLD";
  amount: number;
  /** Null when there is no price to work a number of shares out from. */
  shares: number | null;
  currentPrice: number;
}

export function rebalance(
  positions: RebalancePosition[],
  targets: Record<string, number>,
  cash: number,
): { rows: RebalanceRow[]; total: number; investedPct: number } {
  const invested = positions.reduce((s, p) => s + (p.convertedMarketValue ?? 0), 0);
  const total = invested + cash;
  const rows = positions.map((p): RebalanceRow => {
    const currentValue = p.convertedMarketValue ?? 0;
    const currentPct = total > 0 ? (currentValue / total) * 100 : 0;
    const targetPct = targets[p.ticker] ?? 0;
    const diffPct = targetPct - currentPct;
    const amount = Math.abs((diffPct / 100) * total);
    // The price of one share in the base currency: the amount is in that currency, the quote may not be.
    const price = p.convertedMarketValue !== null && p.shares !== 0 ? p.convertedMarketValue / p.shares : null;
    const action = targetPct === 0 || price === null ? "HOLD" : diffPct > 1 ? "BUY" : diffPct < -1 ? "SELL" : "HOLD";
    return {
      ticker: p.ticker,
      currentValue,
      currentPct,
      targetPct,
      diffPct,
      action,
      amount,
      shares: price !== null && price > 0 ? Math.round((amount / price) * 100) / 100 : null,
      currentPrice: p.currentPrice,
    };
  });
  return { rows, total, investedPct: total > 0 ? (invested / total) * 100 : 0 };
}
