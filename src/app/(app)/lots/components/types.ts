export interface Lot {
  id: string;
  ticker: string;
  openDate: string;
  shares: number;
  costBasis: number;
  fees: number;
  closeDate: string | null;
  closePrice: number | null;
  closeFees: number | null;
  realizedGain: number | null;
  method: string;
  status: string;
  currency: string;
  tradeId: string | null;
  closeTradeId: string | null;
  portfolio: { name: string; broker: string };
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Money totals for ONE currency — never summed across currencies. */
export interface CurrencyTotals {
  currency: string;
  costBasis: number;
  unrealizedGain: number;
  realizedGain: number;
  openLots: number;
  closedLots: number;
  unpricedOpenLots: number;
}

export interface TickerSummary {
  ticker: string;
  currency: string;
  openLots: number;
  closedLots: number;
  unrealizedGain: number;
  realizedGain: number;
  costBasis: number;
}

export interface MonthlyGain {
  month: string;
  currency: string;
  gain: number;
}

export interface YearlyGain {
  year: string;
  currency: string;
  gain: number;
  closedLots: number;
}

export interface Summary {
  yearlyRealizedGains: YearlyGain[];
  byCurrency: CurrencyTotals[];
  byTicker: TickerSummary[];
  monthlyRealizedGains: MonthlyGain[];
  openLotsCount: number;
  closedLotsCount: number;
}

export interface Portfolio {
  id: string;
  name: string;
  broker: string;
}

export type SortField =
  | "ticker"
  | "openDate"
  | "shares"
  | "costBasis"
  | "gainLoss"
  | "gainPct"
  | "status"
  | "holdingPeriod";

export type SortDir = "asc" | "desc";
