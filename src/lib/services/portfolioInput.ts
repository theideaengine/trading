import { listingCurrency } from "./listing";
import type { PortfolioInput } from "./portfolioValuation";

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
    /** Ticker and currency of the book's trades: what each position trades in. */
    trades?: Array<{ ticker: string; currency: string }>;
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
      listingCurrency: listingCurrency(pos, p.trades),
    })),
    realizedByCurrency,
  };
}
