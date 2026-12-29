/* Trade journal - reconstructs round-trip trades from raw executions using FIFO
 * lot matching, then computes expectancy stats. The Trade table only stores
 * individual BUY/SELL executions, so realised P&L must be paired here.
 * Supports both long (buy->sell) and short (sell->buy) round-trips, including
 * position flips. Fees are prorated across matched shares. Research only. */

import { isMinorUnit } from "./fxUnits";

export interface ExecutionInput {
  portfolioId: string;
  ticker: string;
  side: string; // "BUY" | "SELL" (any case)
  shares: number;
  price: number;
  fees: number;
  executedAt: string | Date;
  /** Currency of price and fees (T212 trades keep the instrument currency). Default: not stated. */
  currency?: string | null;
}

export interface ClosedTrade {
  portfolioId: string;
  ticker: string;
  direction: "long" | "short";
  shares: number;
  entryPrice: number;
  exitPrice: number;
  entryDate: string;
  exitDate: string;
  holdingDays: number;
  pnl: number; // net of prorated fees, in `currency`
  returnPct: number; // net of fees, on cost of the matched shares
  /** Currency of entryPrice / exitPrice / pnl. */
  currency: string | null;
  /** pnl in the stats currency (USD); null when no FX rate was available. */
  pnlUsd: number | null;
}

export interface JournalStats {
  closedCount: number;
  openPositions: number;
  wins: number;
  losses: number;
  winRate: number; // 0..1
  totalPnl: number;
  avgWin: number;
  avgLoss: number; // <= 0
  expectancy: number; // $ per trade
  profitFactor: number | null; // null when there are no losses
  avgReturnPct: number;
  avgHoldingDays: number;
  bestPnl: number;
  worstPnl: number;
  /** Round-trips left out of the money figures because their currency had no FX rate. */
  fxExcluded: number;
}

/** Rate from a trade currency into USD (the currency the journal totals are shown in). */
export type ToUsdFn = (currency: string) => number | null;

/** A still-open FIFO lot (so a journal entry on an open position is not "unmatched"). */
export interface OpenLot {
  portfolioId: string;
  ticker: string;
  direction: "long" | "short";
  shares: number;
  entryPrice: number;
  entryDate: string;
}

interface Lot {
  qty: number; // always > 0 (remaining shares of this lot)
  price: number;
  date: Date;
  feePerShare: number;
  side: "long" | "short";
}

const EPS = 1e-9;

export function buildJournal(
  execs: ExecutionInput[],
  toUsd?: ToUsdFn,
): {
  closedTrades: ClosedTrade[];
  openLots: OpenLot[];
  stats: JournalStats;
} {
  // Group by PORTFOLIO + ticker, ascending by time. Round-trips must never
  // cross accounts - the same ticker held in two portfolios (e.g. AMD in both
  // IBKR and a T212 CFD book) has independent cost bases, so FIFO matching is
  // scoped per portfolio, not globally per ticker.
  const byKey = new Map<string, ExecutionInput[]>();
  for (const e of execs) {
    const key = `${e.portfolioId}\u0000${e.ticker.toUpperCase()}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(e);
  }

  const closedTrades: ClosedTrade[] = [];
  const openLots: OpenLot[] = [];
  let openPositions = 0;

  for (const [, list] of byKey) {
    const ticker = list[0].ticker.toUpperCase();
    const portfolioId = list[0].portfolioId;
    const sorted = [...list].sort(
      (a, b) =>
        new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime(),
    );

    let lots: Lot[] = [];
    const usdOf = (amount: number, c: string | null): number | null => {
      if (!toUsd || !c) return amount; // no conversion asked / currency not stated: as recorded
      const r = toUsd(c);
      return r === null ? null : amount * r;
    };

    for (const e of sorted) {
      const shares = Math.abs(e.shares);
      if (shares <= EPS) continue;
      const isBuy = e.side.toUpperCase() === "BUY";
      const execDate = new Date(e.executedAt);
      // "GBp" is pence: upper-casing it would turn it into pounds.
      const given = e.currency?.trim() ?? "";
      const ccy = given ? (isMinorUnit(given) ? given : given.toUpperCase()) : null;
      const feePerShare = shares > 0 ? (e.fees || 0) / shares : 0;

      const openSide = lots[0]?.side ?? null;
      const opens =
        openSide === null ||
        (openSide === "long" && isBuy) ||
        (openSide === "short" && !isBuy);

      if (opens) {
        lots.push({
          qty: shares,
          price: e.price,
          date: execDate,
          feePerShare,
          side: isBuy ? "long" : "short",
        });
        continue;
      }

      // Closing the existing position FIFO.
      let remaining = shares;
      while (remaining > EPS && lots.length > 0) {
        const lot = lots[0];
        const matched = Math.min(lot.qty, remaining);
        const entryPrice = lot.price;
        const exitPrice = e.price;
        const gross =
          lot.side === "long"
            ? (exitPrice - entryPrice) * matched
            : (entryPrice - exitPrice) * matched;
        const fee = lot.feePerShare * matched + feePerShare * matched;
        const cost = entryPrice * matched;
        const holdingDays = Math.max(
          0,
          Math.round(
            (execDate.getTime() - lot.date.getTime()) / 86_400_000,
          ),
        );

        closedTrades.push({
          portfolioId,
          ticker,
          direction: lot.side,
          shares: matched,
          entryPrice,
          exitPrice,
          entryDate: lot.date.toISOString(),
          exitDate: execDate.toISOString(),
          holdingDays,
          pnl: gross - fee,
          returnPct: cost > 0 ? ((gross - fee) / cost) * 100 : 0,
          currency: ccy,
          pnlUsd: usdOf(gross - fee, ccy),
        });

        lot.qty -= matched;
        remaining -= matched;
        if (lot.qty <= EPS) lots.shift();
      }

      // Excess flips the position to the opposite side.
      if (remaining > EPS) {
        lots = [
          {
            qty: remaining,
            price: e.price,
            date: execDate,
            feePerShare,
            side: isBuy ? "long" : "short",
          },
        ];
      }
    }

    if (lots.length > 0) openPositions += 1;
    for (const l of lots) {
      openLots.push({
        portfolioId,
        ticker,
        direction: l.side,
        shares: l.qty,
        entryPrice: l.price,
        entryDate: l.date.toISOString(),
      });
    }
  }

  // newest closed trades first for display
  closedTrades.sort(
    (a, b) => new Date(b.exitDate).getTime() - new Date(a.exitDate).getTime(),
  );

  return { closedTrades, openLots, stats: computeStats(closedTrades, openPositions) };
}

function computeStats(
  all: ClosedTrade[],
  openPositions: number,
): JournalStats {
  // Money figures are in one currency (USD): a round-trip whose currency has no
  // FX rate is left out and counted, never added in its own currency.
  const trades = all
    .filter((t) => t.pnlUsd !== null)
    .map((t) => ({ ...t, pnl: t.pnlUsd as number }));
  const fxExcluded = all.length - trades.length;
  const n = trades.length;
  const winners = trades.filter((t) => t.pnl > 0);
  const losers = trades.filter((t) => t.pnl < 0);
  const grossWin = winners.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = losers.reduce((s, t) => s + t.pnl, 0); // <= 0
  const totalPnl = trades.reduce((s, t) => s + t.pnl, 0);

  return {
    closedCount: n,
    openPositions,
    wins: winners.length,
    losses: losers.length,
    winRate: n ? winners.length / n : 0,
    totalPnl,
    avgWin: winners.length ? grossWin / winners.length : 0,
    avgLoss: losers.length ? grossLoss / losers.length : 0,
    expectancy: n ? totalPnl / n : 0,
    profitFactor:
      grossLoss < 0 ? grossWin / Math.abs(grossLoss) : grossWin > 0 ? null : 0,
    avgReturnPct: n ? trades.reduce((s, t) => s + t.returnPct, 0) / n : 0,
    avgHoldingDays: n
      ? trades.reduce((s, t) => s + t.holdingDays, 0) / n
      : 0,
    bestPnl: n ? Math.max(...trades.map((t) => t.pnl)) : 0,
    worstPnl: n ? Math.min(...trades.map((t) => t.pnl)) : 0,
    fxExcluded,
  };
}
