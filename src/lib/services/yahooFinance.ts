import YahooFinance from "yahoo-finance2";
import { getCached, setCache, TTL } from "./cache";
import { logger } from "../logger";

// yahoo-finance2 v3 requires instantiation
const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

export interface StockQuote {
  ticker: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  marketCap: number;
  peRatio: number | null;
  dividendYield: number | null;
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
  exchange: string;
  currency: string;
}

export interface HistoricalPrice {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IntradayBar {
  time: number; // epoch ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Regular-session intraday bars (no pre/post). Used by the stock ORB scanner.
 * Yahoo intraday is ~15-min delayed on the free feed — fine for an opening-range
 * structure that forms over the first 30 minutes. Cached 60s.
 */
export async function getIntradayBars(
  ticker: string,
  interval: "1m" | "2m" | "5m" | "15m" = "5m",
  lookbackDays = 5,
): Promise<IntradayBar[]> {
  const cacheKey = `yf:intraday:${ticker}:${interval}:${lookbackDays}`;
  const cached = await getCached<IntradayBar[]>(cacheKey);
  if (cached) return cached;

  try {
    const period1 = new Date(Date.now() - lookbackDays * 86_400_000);
    const result = await yahooFinance.chart(ticker, {
      period1,
      interval,
      includePrePost: false,
    });
    const bars: IntradayBar[] = (result.quotes || [])
      .filter(
        (q) =>
          q.open != null &&
          q.open > 0 &&
          q.high != null &&
          q.low != null &&
          q.close != null &&
          q.close > 0,
      )
      .map((q) => ({
        time: new Date(q.date).getTime(),
        open: q.open as number,
        high: q.high as number,
        low: q.low as number,
        close: q.close as number,
        volume: q.volume ?? 0,
      }));
    await setCache(cacheKey, bars, 60);
    return bars;
  } catch (error) {
    logger.error("Yahoo intraday error", {
      ticker,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

export async function getQuote(ticker: string): Promise<StockQuote | null> {
  const cacheKey = `yf:quote:${ticker}`;
  const cached = await getCached<StockQuote>(cacheKey);
  if (cached) return cached;

  try {
    const result = await yahooFinance.quote(ticker);
    if (!result) return null;

    const quote: StockQuote = {
      ticker: result.symbol,
      name: result.shortName || result.longName || ticker,
      price: result.regularMarketPrice ?? 0,
      change: result.regularMarketChange ?? 0,
      changePercent: result.regularMarketChangePercent ?? 0,
      volume: result.regularMarketVolume ?? 0,
      marketCap: result.marketCap ?? 0,
      peRatio: result.trailingPE ?? null,
      // Yahoo returns dividendYield already as a percent (e.g. 0.35 = 0.35%);
      // normalize to a FRACTION so it matches FMP's convention and every
      // `* 100` display site renders correctly (was showing 35% for AAPL).
      dividendYield:
        result.dividendYield != null ? result.dividendYield / 100 : null,
      fiftyTwoWeekHigh: result.fiftyTwoWeekHigh ?? 0,
      fiftyTwoWeekLow: result.fiftyTwoWeekLow ?? 0,
      exchange: result.exchange ?? "",
      currency: result.currency ?? "USD",
    };

    await setCache(cacheKey, quote, TTL.QUOTE);
    return quote;
  } catch (error) {
    logger.error("Yahoo Finance quote error", {
      ticker,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export interface ShortInterest {
  sharesShort: number | null;
  /** Days to cover (short interest ÷ average daily volume). */
  shortRatio: number | null;
  /** Fraction of float, e.g. 0.024 = 2.4%. */
  shortPercentOfFloat: number | null;
  sharesShortPriorMonth: number | null;
  /** Month-over-month change in shares short, percent. */
  changePct: number | null;
  /** Settlement date the figure describes (ISO date). FINRA publishes twice a month. */
  asOf: string | null;
}

export interface KeyStats {
  priceToBook: number | null;
  returnOnEquity: number | null; // fraction, e.g. 1.49 = 149%
  shortInterest: ShortInterest | null;
}

/** yahoo-finance2 types `sharesShortPriorMonth` as a Date and coerces the raw
 * share count as epoch SECONDS (41,020,230 → 1971-04-28). Undo that. */
function shareCount(v: unknown): number | null {
  if (v instanceof Date) {
    const n = v.getTime() / 1000;
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
}

function isoDay(v: unknown): string | null {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(v as string | number);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null;
}

/** Pure mapper from a defaultKeyStatistics block to ShortInterest (null when Yahoo has no short data, e.g. non-US). */
export function mapShortInterest(k: Record<string, unknown> | null | undefined): ShortInterest | null {
  if (!k) return null;
  const sharesShort = shareCount(k.sharesShort);
  const prior = shareCount(k.sharesShortPriorMonth);
  const ratio = typeof k.shortRatio === "number" && Number.isFinite(k.shortRatio) ? k.shortRatio : null;
  const spf =
    typeof k.shortPercentOfFloat === "number" && Number.isFinite(k.shortPercentOfFloat)
      ? k.shortPercentOfFloat
      : null;
  if (sharesShort == null && ratio == null && spf == null) return null;
  return {
    sharesShort,
    shortRatio: ratio,
    shortPercentOfFloat: spf,
    sharesShortPriorMonth: prior,
    changePct: sharesShort != null && prior ? ((sharesShort - prior) / prior) * 100 : null,
    asOf: isoDay(k.dateShortInterest),
  };
}

/** P/B + ROE + short interest from Yahoo quoteSummary — the free stand-in for
 * FMP's paid ratios (its stable /ratios endpoint dropped these fields). */
export async function getKeyStats(ticker: string): Promise<KeyStats | null> {
  const cacheKey = `yf:keystats:v2:${ticker}`;
  const cached = await getCached<KeyStats>(cacheKey);
  if (cached) return cached;

  try {
    const r = await yahooFinance.quoteSummary(ticker, {
      modules: ["financialData", "defaultKeyStatistics"],
    });
    const stats: KeyStats = {
      priceToBook: r.defaultKeyStatistics?.priceToBook ?? null,
      returnOnEquity: r.financialData?.returnOnEquity ?? null,
      shortInterest: mapShortInterest(
        r.defaultKeyStatistics as unknown as Record<string, unknown> | undefined,
      ),
    };
    await setCache(cacheKey, stats, TTL.FUNDAMENTALS);
    return stats;
  } catch (error) {
    logger.warn("Yahoo key stats failed", {
      ticker,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export async function getHistoricalPrices(
  ticker: string,
  period: "1mo" | "3mo" | "6mo" | "1y" | "2y" | "5y" = "1y",
): Promise<HistoricalPrice[]> {
  const cacheKey = `yf:history:${ticker}:${period}`;
  const cached = await getCached<HistoricalPrice[]>(cacheKey);
  if (cached) return cached;

  try {
    const result = await yahooFinance.chart(ticker, {
      period1: getStartDate(period),
      // Daily bars for ALL ranges. 5y previously used "1wk", but every
      // downstream consumer (backtest CAGR via n/252, risk/optimizer
      // annualization via 252, SMA 50/200 periods) assumes DAILY bars — weekly
      // 5y bars silently inflated volatility ~√5 and CAGR ~5x. ~1260 daily
      // bars for 5y is fine for Yahoo and the charts.
      interval: "1d",
    });

    const prices: HistoricalPrice[] = (result.quotes || [])
      // Yahoo's current (in-progress or delayed) bar can arrive with null
      // OHLC values; the old `?? 0` coercion turned those into 0-priced bars
      // that poisoned every downstream consumer (RSI collapsing to ~0, chart
      // scales stretching to zero, signals/backtests on a fake crash bar).
      // A bar without a full positive OHLC is not data — drop it.
      .filter(
        (q) =>
          q.open != null && q.open > 0 &&
          q.high != null && q.high > 0 &&
          q.low != null && q.low > 0 &&
          q.close != null && q.close > 0,
      )
      .map((q) => ({
        date: new Date(q.date).toISOString().split("T")[0],
        open: q.open as number,
        high: q.high as number,
        low: q.low as number,
        close: q.close as number,
        volume: q.volume ?? 0,
      }));

    await setCache(cacheKey, prices, TTL.PRICE);
    return prices;
  } catch (error) {
    logger.error("Yahoo Finance history error", {
      ticker,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

/** The symbols Yahoo lists under an ISIN, every kind of instrument. Empty when it knows none or cannot be asked. */
export async function searchByIsin(isin: string): Promise<string[]> {
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) return [];
  try {
    const result = await yahooFinance.search(isin);
    return ((result.quotes || []) as Array<{ symbol?: string }>).flatMap((q) => (q.symbol ? [q.symbol] : []));
  } catch (error) {
    logger.warn("Yahoo ISIN search failed", { isin, error: String(error) });
    return [];
  }
}

export async function searchStocks(
  query: string,
): Promise<
  Array<{ ticker: string; name: string; exchange: string; type: string }>
> {
  const cacheKey = `yf:search:${query.toLowerCase()}`;
  const cached =
    await getCached<
      Array<{ ticker: string; name: string; exchange: string; type: string }>
    >(cacheKey);
  if (cached) return cached;

  try {
    const result = await yahooFinance.search(query);
    interface SearchQuote {
      symbol: string;
      shortname?: string;
      longname?: string;
      exchange?: string;
      quoteType?: string;
    }
    const stocks = ((result.quotes || []) as SearchQuote[])
      .filter((q) => q.quoteType === "EQUITY")
      .slice(0, 10)
      .map((q) => ({
        ticker: q.symbol,
        name: q.shortname || q.longname || q.symbol,
        exchange: q.exchange || "",
        type: q.quoteType || "EQUITY",
      }));

    await setCache(cacheKey, stocks, TTL.SEARCH);
    return stocks;
  } catch (error) {
    logger.error("Yahoo Finance search error", {
      query,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

export async function getSectorInfo(
  ticker: string,
): Promise<{ sector: string; industry: string } | null> {
  const cacheKey = `yf:sector:${ticker}`;
  const cached = await getCached<{ sector: string; industry: string }>(
    cacheKey,
  );
  if (cached) return cached;

  try {
    const result = await yahooFinance.quoteSummary(ticker, {
      modules: ["assetProfile"],
    });
    const profile = result?.assetProfile;
    if (!profile?.sector) return null;

    const info = {
      sector: profile.sector,
      industry: profile.industry || "Unknown",
    };
    await setCache(cacheKey, info, 86400); // 24h cache
    return info;
  } catch (error) {
    logger.warn("Failed to get sector info", {
      ticker,
      error: String(error),
    });
    return null;
  }
}

export interface NewsItem {
  title: string;
  link: string;
  publisher: string;
  publishedAt: string;
  thumbnail: string | null;
}

export async function getNews(
  ticker: string,
  count: number = 10,
): Promise<NewsItem[]> {
  const cacheKey = `yf:news:${ticker}`;
  const cached = await getCached<NewsItem[]>(cacheKey);
  if (cached) return cached;

  try {
    const result = await yahooFinance.search(ticker, { newsCount: count });
    interface YFNewsItem {
      title?: string;
      link?: string;
      publisher?: string;
      providerPublishTime?: Date;
      thumbnail?: { resolutions?: Array<{ url?: string }> };
    }
    const news: NewsItem[] = ((result.news || []) as YFNewsItem[]).map((n) => ({
      title: n.title || "",
      link: n.link || "",
      publisher: n.publisher || "Unknown",
      publishedAt: n.providerPublishTime
        ? new Date(n.providerPublishTime).toISOString()
        : new Date().toISOString(),
      thumbnail: n.thumbnail?.resolutions?.[0]?.url || null,
    }));
    await setCache(cacheKey, news, 900); // 15 min
    return news;
  } catch (error) {
    logger.warn("Failed to fetch news", { ticker, error: String(error) });
    return [];
  }
}

function getStartDate(period: string): string {
  const d = new Date();
  switch (period) {
    case "1mo":
      d.setMonth(d.getMonth() - 1);
      break;
    case "3mo":
      d.setMonth(d.getMonth() - 3);
      break;
    case "6mo":
      d.setMonth(d.getMonth() - 6);
      break;
    case "1y":
      d.setFullYear(d.getFullYear() - 1);
      break;
    case "2y":
      d.setFullYear(d.getFullYear() - 2);
      break;
    case "5y":
      d.setFullYear(d.getFullYear() - 5);
      break;
  }
  return d.toISOString().split("T")[0];
}

export interface HolderRow {
  organization: string;
  /** Fraction of shares outstanding, e.g. 0.085 = 8.5%. */
  pctHeld: number | null;
  shares: number | null;
  value: number | null;
  /** Change in the position since the prior report, fraction. */
  pctChange: number | null;
  reportDate: string | null;
}

export interface HoldersData {
  insidersPercentHeld: number | null;
  institutionsPercentHeld: number | null;
  institutionsFloatPercentHeld: number | null;
  institutionsCount: number | null;
  institutions: HolderRow[];
  /** Yahoo compiles these from 13F filings (quarterly, ~45 days after quarter end). */
  source: "Yahoo Finance (13F-derived)";
}

const finiteOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/** Pure mapper from quoteSummary institutionOwnership + majorHoldersBreakdown. Null when Yahoo has neither. */
export function mapHolders(r: {
  institutionOwnership?: { ownershipList?: Array<Record<string, unknown>> } | null;
  majorHoldersBreakdown?: Record<string, unknown> | null;
} | null | undefined): HoldersData | null {
  if (!r) return null;
  const list = r.institutionOwnership?.ownershipList ?? [];
  const b = r.majorHoldersBreakdown ?? null;
  if (!list.length && !b) return null;
  const institutions: HolderRow[] = list
    .filter((o) => typeof o.organization === "string" && o.organization)
    .map((o) => ({
      organization: String(o.organization),
      pctHeld: finiteOrNull(o.pctHeld),
      shares: finiteOrNull(o.position),
      value: finiteOrNull(o.value),
      pctChange: finiteOrNull(o.pctChange),
      reportDate: isoDay(o.reportDate),
    }))
    .sort((a, b2) => (b2.pctHeld ?? 0) - (a.pctHeld ?? 0));
  return {
    insidersPercentHeld: finiteOrNull(b?.insidersPercentHeld),
    institutionsPercentHeld: finiteOrNull(b?.institutionsPercentHeld),
    institutionsFloatPercentHeld: finiteOrNull(b?.institutionsFloatPercentHeld),
    institutionsCount: finiteOrNull(b?.institutionsCount),
    institutions,
    source: "Yahoo Finance (13F-derived)",
  };
}

/** Top institutional holders + ownership breakdown (Yahoo, 24 h cache). */
export async function getHolders(ticker: string): Promise<HoldersData | null> {
  const cacheKey = `yf:holders:v1:${ticker}`;
  const cached = await getCached<HoldersData>(cacheKey);
  if (cached) return cached;
  try {
    const r = await yahooFinance.quoteSummary(ticker, {
      modules: ["institutionOwnership", "majorHoldersBreakdown"],
    });
    const data = mapHolders(r as unknown as Parameters<typeof mapHolders>[0]);
    if (data) await setCache(cacheKey, data, TTL.FUNDAMENTALS);
    return data;
  } catch (error) {
    logger.warn("Yahoo holders failed", {
      ticker,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
