import { getCached, setCache, TTL } from "./cache";
import { logger } from "../logger";

const FMP_BASE = "https://financialmodelingprep.com/stable";

function getApiKey(): string {
  return process.env.FMP_API_KEY || "";
}

/** True when a Financial Modeling Prep key is set. Several pages need one. */
export function hasFmpKey(): boolean {
  return getApiKey().length > 0;
}

async function fmpFetch<T>(
  path: string,
  cacheKey: string,
  ttl: number,
): Promise<T | null> {
  const cached = await getCached<T>(cacheKey);
  if (cached) return cached;

  const apiKey = getApiKey();
  if (!apiKey) {
    logger.warn("FMP_API_KEY not configured");
    return null;
  }

  try {
    const separator = path.includes("?") ? "&" : "?";
    const res = await fetch(`${FMP_BASE}${path}${separator}apikey=${apiKey}`, {
      next: { revalidate: ttl },
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      // 429 = FMP free-tier rate limit (expected under load on the curated
      // universe) — a warning, not an app error. Callers fall back gracefully.
      if (res.status === 429) {
        logger.warn("FMP rate-limited", { path });
      } else {
        logger.error("FMP API error", { path, status: res.status });
      }
      return null;
    }

    const data = (await res.json()) as T;
    await setCache(cacheKey, data, ttl);
    return data;
  } catch (error) {
    logger.error("FMP fetch error", {
      path,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

// Interfaces
export interface FMPProfile {
  symbol: string;
  companyName: string;
  currency: string;
  exchange: string;
  industry: string;
  sector: string;
  country: string;
  description: string;
  ceo: string;
  fullTimeEmployees: string;
  ipoDate: string;
  website: string;
  image: string;
  price: number;
  mktCap: number;
  beta: number;
}

export interface FMPFinancial {
  date: string;
  symbol: string;
  reportedCurrency: string;
  revenue: number;
  grossProfit: number;
  operatingIncome: number;
  netIncome: number;
  eps: number;
  ebitda: number;
  totalAssets?: number;
  totalLiabilities?: number;
  totalEquity?: number;
  totalCurrentAssets?: number;
  totalCurrentLiabilities?: number;
  totalDebt?: number;
  freeCashFlow?: number;
  operatingCashFlow?: number;
}

export interface FMPRatios {
  date: string;
  peRatio: number;
  pbRatio: number;
  priceToSalesRatio: number;
  debtEquityRatio: number;
  currentRatio: number;
  returnOnEquity: number;
  returnOnAssets: number;
  grossProfitMargin: number;
  operatingProfitMargin: number;
  netProfitMargin: number;
  dividendYield: number;
  payoutRatio: number;
}

/** The names /stable/ratios uses for four of the figures; the older names are read too. */
interface FMPStableRatioNames {
  priceToEarningsRatio?: number;
  priceToBookRatio?: number;
  debtToEquityRatio?: number;
  dividendPayoutRatio?: number;
}

export interface ScreenerResult {
  symbol: string;
  companyName: string;
  marketCap: number;
  sector: string;
  industry: string;
  price: number;
  lastAnnualDividend: number;
  volume: number;
  exchange: string;
  country: string;
  beta: number;
}

// API functions
export async function getProfile(ticker: string): Promise<FMPProfile | null> {
  const data = await fmpFetch<FMPProfile[]>(
    `/profile?symbol=${encodeURIComponent(ticker)}`,
    `fmp:profile:${ticker}`,
    TTL.FUNDAMENTALS,
  );
  return data?.[0] ?? null;
}

export async function getIncomeStatement(
  ticker: string,
  limit = 5,
): Promise<FMPFinancial[]> {
  return (
    (await fmpFetch<FMPFinancial[]>(
      `/income-statement?symbol=${encodeURIComponent(ticker)}&limit=${limit}`,
      `fmp:income:${ticker}:${limit}`,
      TTL.FUNDAMENTALS,
    )) ?? []
  );
}

export async function getBalanceSheet(
  ticker: string,
  limit = 5,
): Promise<FMPFinancial[]> {
  return (
    (await fmpFetch<FMPFinancial[]>(
      `/balance-sheet-statement?symbol=${encodeURIComponent(ticker)}&limit=${limit}`,
      `fmp:balance:${ticker}:${limit}`,
      TTL.FUNDAMENTALS,
    )) ?? []
  );
}

export async function getCashFlow(
  ticker: string,
  limit = 5,
): Promise<FMPFinancial[]> {
  return (
    (await fmpFetch<FMPFinancial[]>(
      `/cash-flow-statement?symbol=${encodeURIComponent(ticker)}&limit=${limit}`,
      `fmp:cashflow:${ticker}:${limit}`,
      TTL.FUNDAMENTALS,
    )) ?? []
  );
}

export async function getRatios(
  ticker: string,
  limit = 5,
): Promise<FMPRatios[]> {
  const rows =
    (await fmpFetch<Array<FMPRatios & FMPStableRatioNames>>(
      `/ratios?symbol=${encodeURIComponent(ticker)}&limit=${limit}`,
      `fmp:ratios:${ticker}:${limit}`,
      TTL.FUNDAMENTALS,
    )) ?? [];
  return rows.map((r) => ({
    ...r,
    peRatio: r.priceToEarningsRatio ?? r.peRatio,
    pbRatio: r.priceToBookRatio ?? r.pbRatio,
    debtEquityRatio: r.debtToEquityRatio ?? r.debtEquityRatio,
    payoutRatio: r.dividendPayoutRatio ?? r.payoutRatio,
  }));
}

// Removed `screenStocks` — FMP's /stock-screener returns [] on the free tier
// (paid-only). The screener now runs on free Yahoo data in screenerData.ts.
// The ScreenerResult type above is retained for reference.

// Shape of FMP's /stable/earnings-calendar (the v3 /earning_calendar path is
// dead — returns []). actual fields are null until a company has reported.
export interface EarningsEvent {
  symbol: string;
  date: string;
  epsActual: number | null;
  epsEstimated: number | null;
  revenueActual: number | null;
  revenueEstimated: number | null;
  lastUpdated?: string;
}

export async function getEarningsCalendar(
  from: string,
  to: string,
): Promise<EarningsEvent[]> {
  return (
    (await fmpFetch<EarningsEvent[]>(
      `/earnings-calendar?from=${from}&to=${to}`,
      `fmp:earnings:${from}:${to}`,
      TTL.FUNDAMENTALS,
    )) ?? []
  );
}

export async function getDCFValue(ticker: string): Promise<number | null> {
  const data = await fmpFetch<Array<{ dcf: number }>>(
    `/discounted-cash-flow-valuation?symbol=${encodeURIComponent(ticker)}`,
    `fmp:dcf:${ticker}`,
    TTL.FUNDAMENTALS,
  );
  return data?.[0]?.dcf ?? null;
}

// FMP stable /dividends + /dividends-calendar shape (the v3 stock_dividend_*
// paths are dead — return []).
export interface FMPDividend {
  symbol: string;
  date: string;
  recordDate: string;
  paymentDate: string;
  declarationDate: string;
  adjDividend: number;
  dividend?: number;
  yield?: number;
  frequency?: string;
}

export async function getDividendCalendar(
  from: string,
  to: string,
): Promise<FMPDividend[]> {
  return (
    (await fmpFetch<FMPDividend[]>(
      `/dividends-calendar?from=${from}&to=${to}`,
      `fmp:divcal:v2:${from}:${to}`,
      TTL.FUNDAMENTALS,
    )) ?? []
  );
}

