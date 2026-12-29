/* I/O half of portfolio valuation: fetch the live quotes and FX rates that
 * `valuePortfolios` (pure) needs. Shared by /api/portfolio/live and
 * /api/performance/snapshot so both value a portfolio the same way. */

import { getQuote } from "./yahooFinance";
import { getRate } from "./forex";
import { makeRateFn, pairKey, requiredPairs, type RateFn } from "./fxUnits";
import {
  valuePortfolios,
  TOTALS_CURRENCY,
  type PortfolioInput,
  type QuoteInput,
  type ValuationResult,
} from "./portfolioValuation";
import { logger } from "../logger";

/** A stored portfolio (with its positions) as the valuator reads it. */
export function toPortfolioInput(
  p: {
    id: string;
    name: string;
    broker: string;
    baseCurrency: string | null;
    accountValue: number | null;
    cash: number | null;
    accountCurrency: string | null;
    positions: PortfolioInput["positions"];
  },
  realizedByCurrency: PortfolioInput["realizedByCurrency"] = [],
): PortfolioInput {
  return {
    id: p.id,
    name: p.name,
    broker: p.broker,
    baseCurrency: p.baseCurrency || "EUR",
    accountValue: p.accountValue,
    cash: p.cash,
    accountCurrency: p.accountCurrency,
    positions: p.positions.map((pos) => ({
      id: pos.id,
      ticker: pos.ticker,
      shares: pos.shares,
      avgCost: pos.avgCost,
      currency: pos.currency,
      currentPrice: pos.currentPrice,
      marketValue: pos.marketValue,
      unrealizedPnl: pos.unrealizedPnl,
      valueCurrency: pos.valueCurrency,
    })),
    realizedByCurrency,
  };
}

/** Live quotes for every NON-manual position. Manual books are never
 * re-priced — their tickers can be free-text CFD labels ("USA Tech 100"). */
export async function fetchQuotesFor(
  portfolios: Pick<PortfolioInput, "broker" | "positions">[],
): Promise<Map<string, QuoteInput>> {
  const tickers = [
    ...new Set(
      portfolios
        .filter((p) => p.broker !== "manual")
        .flatMap((p) => p.positions.map((pos) => pos.ticker)),
    ),
  ];
  const quotes = await Promise.all(tickers.map((t) => getQuote(t)));
  const map = new Map<string, QuoteInput>();
  quotes.forEach((q, i) => {
    if (q)
      map.set(tickers[i], {
        price: q.price,
        change: q.change,
        changePercent: q.changePercent,
        currency: q.currency,
      });
  });
  return map;
}

/** Fetch every FX pair the valuation can touch into a synchronous lookup.
 * Missing pairs stay missing (null) so the valuator excludes, not guesses. */
export async function fetchRatesFor(
  portfolios: PortfolioInput[],
  quotes: Map<string, QuoteInput>,
  totalsCcy: string = TOTALS_CURRENCY,
): Promise<RateFn> {
  const currencies = new Set<string>();
  const targets = new Set<string>([totalsCcy]);
  for (const p of portfolios) {
    const base = p.baseCurrency || totalsCcy;
    const acct = p.accountCurrency || base;
    targets.add(base);
    targets.add(acct);
    currencies.add(acct);
    for (const pos of p.positions) {
      currencies.add(pos.currency || base);
      if (pos.valueCurrency) currencies.add(pos.valueCurrency);
      const q = quotes.get(pos.ticker);
      if (q?.currency) currencies.add(q.currency);
    }
    for (const r of p.realizedByCurrency) currencies.add(r.currency);
  }

  const table: Record<string, number> = {};
  const pairs = requiredPairs(currencies, targets);
  await Promise.all(
    pairs.map(async ({ from, to }) => {
      const r = await getRate(from, to);
      if (r === null) logger.warn("FX rate unavailable", { from, to });
      else table[pairKey(from, to)] = r;
    }),
  );
  return makeRateFn(table);
}

/** Value every portfolio; totals are in `totalsCcy`, the user's base currency. */
export async function valueLive(
  portfolios: PortfolioInput[],
  totalsCcy: string = TOTALS_CURRENCY,
): Promise<ValuationResult & { quotes: Map<string, QuoteInput>; rate: RateFn }> {
  const quotes = await fetchQuotesFor(portfolios);
  const rate = await fetchRatesFor(portfolios, quotes, totalsCcy);
  return { ...valuePortfolios(portfolios, quotes, rate, totalsCcy), quotes, rate };
}
