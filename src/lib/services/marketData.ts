import YahooFinance from "yahoo-finance2";
import { getCached, setCache, TTL } from "./cache";
import { logger } from "../logger";
import {
  getCryptoTickers,
  getCryptoNameMap,
  type CryptoTicker,
} from "./crypto";

const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

export type AssetClass = "stock" | "crypto";

/** Canonical cross-asset mover row. */
export interface MarketMover {
  /** Display symbol (AAPL, BTC). */
  symbol: string;
  /** Upstream symbol used to re-fetch (AAPL, BTCUSDT). */
  rawSymbol: string;
  assetClass: AssetClass;
  name: string;
  price: number;
  /** Day (stocks) or 24h (crypto) percentage change. */
  changePercent: number;
  /** Unit volume (shares / base coins). */
  volume: number;
  /** Dollar / quote volume — the liquidity figure used for ranking. */
  dollarVolume: number;
  high: number;
  low: number;
  /** Relative volume vs average (today ÷ avg). null when avg is unknown. */
  rvol: number | null;
  /** Session open (stocks) — for gap detection. null/0 when unknown. */
  open: number | null;
  /** Prior close — gap % = (open - prevClose)/prevClose. null when unknown. */
  prevClose: number | null;
  /** 52-week high (stocks). null when unknown. */
  week52High: number | null;
  /** 52-week low (stocks). null when unknown. */
  week52Low: number | null;
  /** Upstream event time (best-effort ISO). */
  tsEvent: string;
  /** When this object was assembled (ISO). */
  tsInit: string;
}

/**
 * Curated liquid US universe for the free stock scanner — mega/large-caps,
 * high-beta momentum names, popular ETFs, and frequent retail movers. Kept
 * deliberately liquid so RVOL and % change are meaningful. This is the honest
 * boundary of the free tier; swap in a paid full-market snapshot later.
 */
export const STOCK_UNIVERSE: string[] = [
  // Mega-cap tech
  "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "TSLA", "AVGO", "AMD", "NFLX",
  "INTC", "MU", "QCOM", "TXN", "ORCL", "CRM", "ADBE", "CSCO", "IBM", "NOW",
  // Semis / AI momentum
  "SMCI", "ARM", "MRVL", "PLTR", "SNOW", "DELL", "ASML", "TSM", "ON", "LRCX",
  // Consumer / retail
  "COST", "WMT", "HD", "NKE", "SBUX", "MCD", "TGT", "LULU", "CMG", "DIS",
  // Financials
  "JPM", "BAC", "WFC", "GS", "MS", "C", "V", "MA", "AXP", "SCHW", "COIN", "HOOD",
  // Health / pharma
  "LLY", "UNH", "JNJ", "PFE", "MRK", "ABBV", "TMO", "MRNA", "AMGN", "GILD",
  // Energy / industrials
  "XOM", "CVX", "OXY", "SLB", "BA", "CAT", "GE", "UBER", "F", "GM",
  // High-beta / retail favourites
  "SOFI", "RIVN", "LCID", "NIO", "MARA", "RIOT", "CLSK", "AFRM", "DKNG", "RBLX",
  "ROKU", "SHOP", "SQ", "PYPL", "ABNB", "DASH", "CVNA", "GME", "AMC", "BABA",
  // ETFs (liquid index/sector proxies)
  "SPY", "QQQ", "IWM", "DIA", "SMH", "XLF", "XLE", "XLK", "ARKK", "TQQQ",
];

interface YahooBatchQuote {
  symbol: string;
  shortName?: string;
  longName?: string;
  regularMarketPrice?: number;
  regularMarketChangePercent?: number;
  regularMarketVolume?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketOpen?: number;
  regularMarketPreviousClose?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  averageDailyVolume3Month?: number;
  averageDailyVolume10Day?: number;
  regularMarketTime?: Date | number;
}

/**
 * Stock movers across the curated universe. One batched Yahoo quote call
 * (chunked) → canonical movers with RVOL from the 3-month average volume.
 * Cached 60s.
 */
export async function getStockMovers(): Promise<MarketMover[]> {
  const cacheKey = "movers:stocks:universe";
  const cached = await getCached<MarketMover[]>(cacheKey);
  if (cached) return cached;

  const tsInit = new Date().toISOString();
  const movers: MarketMover[] = [];

  // Chunk the universe so a single bad symbol can't void the whole batch.
  const CHUNK = 40;
  for (let i = 0; i < STOCK_UNIVERSE.length; i += CHUNK) {
    const slice = STOCK_UNIVERSE.slice(i, i + CHUNK);
    try {
      const res = (await yahooFinance.quote(slice)) as
        | YahooBatchQuote
        | YahooBatchQuote[];
      const rows = Array.isArray(res) ? res : [res];
      for (const q of rows) {
        const price = q.regularMarketPrice ?? 0;
        if (!q.symbol || price <= 0) continue;
        const volume = q.regularMarketVolume ?? 0;
        const avgVol =
          q.averageDailyVolume3Month ?? q.averageDailyVolume10Day ?? 0;
        const tsEvent = q.regularMarketTime
          ? new Date(q.regularMarketTime).toISOString()
          : tsInit;
        movers.push({
          symbol: q.symbol,
          rawSymbol: q.symbol,
          assetClass: "stock",
          name: q.shortName || q.longName || q.symbol,
          price,
          changePercent: q.regularMarketChangePercent ?? 0,
          volume,
          dollarVolume: volume * price,
          high: q.regularMarketDayHigh ?? price,
          low: q.regularMarketDayLow ?? price,
          rvol: avgVol > 0 ? volume / avgVol : null,
          open: q.regularMarketOpen ?? null,
          prevClose: q.regularMarketPreviousClose ?? null,
          week52High: q.fiftyTwoWeekHigh ?? null,
          week52Low: q.fiftyTwoWeekLow ?? null,
          tsEvent,
          tsInit,
        });
      }
    } catch (error) {
      logger.warn("Stock movers batch failed", {
        chunk: `${i}-${i + CHUNK}`,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (movers.length > 0) await setCache(cacheKey, movers, TTL.MOVERS);
  return movers;
}

/** Map a normalized crypto ticker into the canonical mover shape. */
function cryptoToMover(
  t: CryptoTicker,
  names: Record<string, string>,
  tsInit: string,
): MarketMover {
  // RVOL proxy for crypto: where in the 24h range is current volume? Binance
  // gives no rolling average, so we expose null rvol and rank on $volume +
  // range position instead (handled in the scanner).
  return {
    symbol: t.base,
    rawSymbol: t.rawSymbol,
    assetClass: "crypto",
    name: names[t.base] || t.base,
    price: t.lastPrice,
    changePercent: t.changePercent,
    volume: t.volume,
    dollarVolume: t.quoteVolume,
    high: t.high,
    low: t.low,
    rvol: null,
    // Crypto trades 24/7 — gap/52w screens are stock concepts, left null.
    open: null,
    prevClose: null,
    week52High: null,
    week52Low: null,
    tsEvent: tsInit,
    tsInit,
  };
}

/** Full-market crypto movers in the canonical shape. Cached upstream (60s). */
export async function getCryptoMovers(): Promise<MarketMover[]> {
  const tsInit = new Date().toISOString();
  const [tickers, names] = await Promise.all([
    getCryptoTickers(),
    getCryptoNameMap(),
  ]);
  return tickers.map((t) => cryptoToMover(t, names, tsInit));
}

/**
 * Unified entry point: movers for a single asset class or both merged.
 * Provider failover is implicit — each source returns [] on failure rather
 * than throwing, so one venue being down degrades gracefully.
 */
export async function getMovers(
  assetClass: AssetClass | "all",
): Promise<MarketMover[]> {
  if (assetClass === "stock") return getStockMovers();
  if (assetClass === "crypto") return getCryptoMovers();
  const [stocks, crypto] = await Promise.all([
    getStockMovers(),
    getCryptoMovers(),
  ]);
  return [...stocks, ...crypto];
}
