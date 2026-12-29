/**
 * /performance window statistics over a daily value series. Pure — no I/O.
 *
 * Every return here is FLOW-ADJUSTED: a point's `flow` (money that moved into the
 * measured value that day: a deposit, or for a value series rebuilt from trades the
 * purchase cost; − for a withdrawal / sale proceeds) is stripped before the day's
 * return is taken — r_t = (V_t − F_t) / V_{t−1} − 1, chain-linked (TWR). A buy is
 * therefore never read as a return.
 *
 * Guards against the numbers that made no sense (an 18-day
 * window once showed "+4,417,193 % a year, Sharpe 8,011"):
 *  - a window shorter than a year is never annualised — the period return is shown;
 *  - volatility / Sharpe / Sortino need at least MIN_RISK_POINTS daily returns.
 */

import { MIN_ANNUALISE_DAYS } from "./returns";

export const MIN_RISK_POINTS = 30;
const DAY_MS = 86_400_000;

export interface ValuePoint {
  /** YYYY-MM-DD */
  date: string;
  value: number;
  /** Money that entered (+) / left (−) the measured value that day — not a return. */
  flow: number;
}

export interface PerformanceStats {
  /** Chain-linked, flow-adjusted return over the window (not annualised). */
  periodReturnPct: number | null;
  /** Only when the window spans ≥ MIN_ANNUALISE_DAYS, else null (see annualizedNote). */
  annualizedPct: number | null;
  annualizedNote: string | null;
  spanDays: number;
  dailyReturns: number;
  volatilityPct: number | null;
  sharpe: number | null;
  sortino: number | null;
  /** Why volatility / Sharpe / Sortino are blank, else null. */
  riskNote: string | null;
  maxDrawdownPct: number;
  maxDrawdownDate: string | null;
  /** Flow-adjusted cumulative return per point (%), for the chart. */
  cumulative: Array<{ date: string; cumPct: number }>;
  drawdown: Array<{ date: string; drawdownPct: number }>;
  monthly: Array<{ year: number; month: number; returnPct: number }>;
}

const ms = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);

export function computePerformanceStats(
  input: ValuePoint[],
  { riskFreePct = 4 }: { riskFreePct?: number } = {},
): PerformanceStats {
  const ps = input
    .filter((p) => Number.isFinite(p.value))
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const empty: PerformanceStats = {
    periodReturnPct: null,
    annualizedPct: null,
    annualizedNote: "needs at least two points in the window",
    spanDays: 0,
    dailyReturns: 0,
    volatilityPct: null,
    sharpe: null,
    sortino: null,
    riskNote: `needs at least ${MIN_RISK_POINTS} daily points`,
    maxDrawdownPct: 0,
    maxDrawdownDate: null,
    cumulative: [],
    drawdown: [],
    monthly: [],
  };
  if (ps.length < 2) return empty;

  // Growth index (1 = start of the window), flows stripped.
  const returns: number[] = [];
  const index: Array<{ date: string; idx: number }> = [{ date: ps[0].date, idx: 1 }];
  let idx = 1;
  for (let i = 1; i < ps.length; i++) {
    const prev = ps[i - 1].value;
    if (prev > 0) {
      const g = (ps[i].value - (ps[i].flow || 0)) / prev;
      if (Number.isFinite(g) && g > 0) {
        idx *= g;
        returns.push(g - 1);
      }
    }
    index.push({ date: ps[i].date, idx });
  }

  const spanDays = Math.round((ms(ps[ps.length - 1].date) - ms(ps[0].date)) / DAY_MS);
  const periodReturnPct = returns.length ? (idx - 1) * 100 : null;
  const canAnnualise = periodReturnPct !== null && spanDays >= MIN_ANNUALISE_DAYS;
  const annualizedPct = canAnnualise ? (Math.pow(idx, 365 / spanDays) - 1) * 100 : null;
  const annualizedNote = canAnnualise
    ? null
    : periodReturnPct === null
      ? "no usable daily step in the window"
      : `window is ${spanDays} day${spanDays === 1 ? "" : "s"} — under a year is not annualised`;

  // Risk: daily-return based (mean/σ × √ steps a year), so a short span never compounds into a huge number.
  let volatilityPct: number | null = null;
  let sharpe: number | null = null;
  let sortino: number | null = null;
  let riskNote: string | null = null;
  if (returns.length < MIN_RISK_POINTS) {
    riskNote = `needs at least ${MIN_RISK_POINTS} daily points (has ${returns.length})`;
  } else {
    const n = returns.length;
    const mean = returns.reduce((s, r) => s + r, 0) / n;
    const sd = Math.sqrt(returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (n - 1));
    // Snapshots can be every day, weekends included, or irregular: annualise with the steps a year this series has.
    const perYear = spanDays > 0 ? Math.min(365, (n * 365.25) / spanDays) : 252;
    const rfDaily = riskFreePct / 100 / perYear;
    const downside = Math.sqrt(returns.reduce((s, r) => s + Math.min(0, r - rfDaily) ** 2, 0) / n);
    volatilityPct = sd * Math.sqrt(perYear) * 100;
    sharpe = sd > 0 ? ((mean - rfDaily) / sd) * Math.sqrt(perYear) : null;
    sortino = downside > 0 ? ((mean - rfDaily) / downside) * Math.sqrt(perYear) : null;
    if (sharpe === null) riskNote = "no variation in the daily returns";
  }

  // Drawdown on the flow-adjusted index (a deposit must not hide a loss).
  let peak = 1;
  let maxDrawdownPct = 0;
  let maxDrawdownDate: string | null = null;
  const drawdown = index.map(({ date, idx: v }) => {
    if (v > peak) peak = v;
    const dd = (v / peak - 1) * 100;
    if (dd < maxDrawdownPct) {
      maxDrawdownPct = dd;
      maxDrawdownDate = date;
    }
    return { date, drawdownPct: dd };
  });

  // Monthly: index at the month's last point vs the previous month's last point.
  const monthEnd = new Map<string, number>();
  for (const { date, idx: v } of index) monthEnd.set(date.slice(0, 7), v);
  const monthly: PerformanceStats["monthly"] = [];
  let base = 1;
  for (const [key, v] of monthEnd) {
    const [year, month] = key.split("-").map(Number);
    monthly.push({ year, month, returnPct: (v / base - 1) * 100 });
    base = v;
  }

  return {
    periodReturnPct,
    annualizedPct,
    annualizedNote,
    spanDays,
    dailyReturns: returns.length,
    volatilityPct,
    sharpe,
    sortino,
    riskNote,
    maxDrawdownPct,
    maxDrawdownDate,
    cumulative: index.map(({ date, idx: v }) => ({ date, cumPct: (v - 1) * 100 })),
    drawdown,
    monthly,
  };
}

/**
 * Build a daily holdings value series from trades.
 * For each trading day, compute the total value of the shares held at that
 * day's close. `flow` = that day's net trade cash into the holdings (buy cost +
 * fees, minus sale proceeds), so the stats strip it: a buy is not a return. A day
 * with no priced holdings is skipped and its flow carried to the next kept day.
 */
export function buildDailyValuesFromTrades(
  trades: Array<{
    ticker: string;
    side: string;
    shares: number;
    price: number;
    fees: number;
    executedAt: Date;
  }>,
  positions: Array<{
    ticker: string;
    shares: number;
    avgCost: number;
  }>,
  priceMap: Map<string, Map<string, number>>,
  dateRange: string[],
): Array<{ date: string; value: number; cost: number; flow: number }> {
  // Sort trades by date
  const sortedTrades = [...trades].sort(
    (a, b) => a.executedAt.getTime() - b.executedAt.getTime(),
  );

  // Build holdings over time
  const holdings = new Map<string, { shares: number; totalCost: number }>();
  let tradeIdx = 0;

  const results: Array<{ date: string; value: number; cost: number; flow: number }> = [];
  let pendingFlow = 0;

  // Initialize from positions' avg cost as baseline cost
  for (const pos of positions) {
    holdings.set(pos.ticker, {
      shares: 0,
      totalCost: 0,
    });
  }

  for (const dateStr of dateRange) {
    const dateEnd = new Date(dateStr + "T23:59:59Z");

    // Apply trades up to this date
    while (
      tradeIdx < sortedTrades.length &&
      sortedTrades[tradeIdx].executedAt <= dateEnd
    ) {
      const trade = sortedTrades[tradeIdx];
      const ticker = trade.ticker;
      const current = holdings.get(ticker) || { shares: 0, totalCost: 0 };

      if (trade.side.toUpperCase() === "BUY") {
        current.totalCost += trade.shares * trade.price + trade.fees;
        current.shares += trade.shares;
        pendingFlow += trade.shares * trade.price + trade.fees;
      } else {
        pendingFlow -= trade.shares * trade.price - trade.fees;
        // SELL
        if (current.shares > 0) {
          const costPerShare = current.totalCost / current.shares;
          current.shares -= trade.shares;
          current.totalCost = Math.max(0, current.shares * costPerShare);
        }
      }

      holdings.set(ticker, current);
      tradeIdx++;
    }

    // Calculate total value and cost for this day
    let totalValue = 0;
    let totalCost = 0;

    for (const [ticker, holding] of holdings) {
      if (holding.shares <= 0) continue;

      const tickerPrices = priceMap.get(ticker);
      const price = tickerPrices?.get(dateStr);

      if (price) {
        totalValue += holding.shares * price;
      }
      totalCost += holding.totalCost;
    }

    if (totalValue > 0) {
      results.push({ date: dateStr, value: totalValue, cost: totalCost, flow: pendingFlow });
      pendingFlow = 0;
    }
  }

  return results;
}
