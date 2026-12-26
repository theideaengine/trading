import YahooFinance from "yahoo-finance2";
import { getCached, setCache, TTL } from "./cache";
import { STOCK_UNIVERSE } from "./marketData";
import { logger } from "../logger";

const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

export interface ScreenerRow {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  marketCap: number;
  peRatio: number | null;
  dividendYield: number | null; // percent (e.g. 1.23 = 1.23%)
  week52High: number | null;
  week52Low: number | null;
  week52Position: number | null; // 0-100: where price sits in the 52w range
  volume: number;
  sector: string;
  exchange: string;
}

/** Static sector map for the fixed curated universe (Yahoo GICS-style buckets).
 * Keeps the Sector column populated with zero extra API calls. */
export const SECTOR_MAP: Record<string, string> = {
  // Technology
  AAPL: "Technology", MSFT: "Technology", NVDA: "Technology", AVGO: "Technology",
  AMD: "Technology", INTC: "Technology", MU: "Technology", QCOM: "Technology",
  TXN: "Technology", ORCL: "Technology", CRM: "Technology", ADBE: "Technology",
  CSCO: "Technology", IBM: "Technology", NOW: "Technology", SMCI: "Technology",
  ARM: "Technology", MRVL: "Technology", PLTR: "Technology", SNOW: "Technology",
  DELL: "Technology", ASML: "Technology", TSM: "Technology", ON: "Technology",
  LRCX: "Technology", UBER: "Technology", SHOP: "Technology", SQ: "Technology",
  // Communication Services
  GOOGL: "Communication Services", META: "Communication Services",
  NFLX: "Communication Services", DIS: "Communication Services",
  RBLX: "Communication Services", ROKU: "Communication Services",
  // Consumer Cyclical
  AMZN: "Consumer Cyclical", TSLA: "Consumer Cyclical", HD: "Consumer Cyclical",
  NKE: "Consumer Cyclical", SBUX: "Consumer Cyclical", MCD: "Consumer Cyclical",
  LULU: "Consumer Cyclical", CMG: "Consumer Cyclical", F: "Consumer Cyclical",
  GM: "Consumer Cyclical", RIVN: "Consumer Cyclical", LCID: "Consumer Cyclical",
  NIO: "Consumer Cyclical", DKNG: "Consumer Cyclical", CVNA: "Consumer Cyclical",
  GME: "Consumer Cyclical", AMC: "Consumer Cyclical", BABA: "Consumer Cyclical",
  ABNB: "Consumer Cyclical", DASH: "Consumer Cyclical",
  // Consumer Defensive
  COST: "Consumer Defensive", WMT: "Consumer Defensive", TGT: "Consumer Defensive",
  // Financial Services
  JPM: "Financial Services", BAC: "Financial Services", WFC: "Financial Services",
  GS: "Financial Services", MS: "Financial Services", C: "Financial Services",
  V: "Financial Services", MA: "Financial Services", AXP: "Financial Services",
  SCHW: "Financial Services", COIN: "Financial Services", HOOD: "Financial Services",
  SOFI: "Financial Services", MARA: "Financial Services", RIOT: "Financial Services",
  CLSK: "Financial Services", AFRM: "Financial Services", PYPL: "Financial Services",
  // Healthcare
  LLY: "Healthcare", UNH: "Healthcare", JNJ: "Healthcare", PFE: "Healthcare",
  MRK: "Healthcare", ABBV: "Healthcare", TMO: "Healthcare", MRNA: "Healthcare",
  AMGN: "Healthcare", GILD: "Healthcare",
  // Energy
  XOM: "Energy", CVX: "Energy", OXY: "Energy", SLB: "Energy",
  // Industrials
  BA: "Industrials", CAT: "Industrials", GE: "Industrials",
  // ETFs
  SPY: "ETF", QQQ: "ETF", IWM: "ETF", DIA: "ETF", SMH: "ETF", XLF: "ETF",
  XLE: "ETF", XLK: "ETF", ARKK: "ETF", TQQQ: "ETF",
};

interface YahooScreenerQuote {
  symbol: string;
  shortName?: string;
  longName?: string;
  regularMarketPrice?: number;
  regularMarketChangePercent?: number;
  regularMarketVolume?: number;
  marketCap?: number;
  trailingPE?: number;
  dividendYield?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  fullExchangeName?: string;
  exchange?: string;
}

/**
 * Screen the curated liquid universe. One batched Yahoo quote call (chunked) →
 * enriched rows with fundamentals + static sector. Cached 1h; filtering/sorting
 * is done client-side over this set (it is only ~100 rows).
 */
export async function getScreenerUniverse(): Promise<ScreenerRow[]> {
  const cacheKey = "screener:universe:v1";
  const cached = await getCached<ScreenerRow[]>(cacheKey);
  if (cached) return cached;

  const rows: ScreenerRow[] = [];
  const CHUNK = 40;
  for (let i = 0; i < STOCK_UNIVERSE.length; i += CHUNK) {
    const slice = STOCK_UNIVERSE.slice(i, i + CHUNK);
    try {
      const res = (await yahooFinance.quote(slice)) as
        | YahooScreenerQuote
        | YahooScreenerQuote[];
      const list = Array.isArray(res) ? res : [res];
      for (const q of list) {
        const price = q.regularMarketPrice ?? 0;
        if (!q.symbol || price <= 0) continue;
        const hi = q.fiftyTwoWeekHigh ?? null;
        const lo = q.fiftyTwoWeekLow ?? null;
        const week52Position =
          hi != null && lo != null && hi > lo
            ? ((price - lo) / (hi - lo)) * 100
            : null;
        rows.push({
          symbol: q.symbol,
          name: q.shortName || q.longName || q.symbol,
          price,
          changePercent: q.regularMarketChangePercent ?? 0,
          marketCap: q.marketCap ?? 0,
          peRatio: q.trailingPE != null && q.trailingPE > 0 ? q.trailingPE : null,
          dividendYield: q.dividendYield ?? null,
          week52High: hi,
          week52Low: lo,
          week52Position,
          volume: q.regularMarketVolume ?? 0,
          sector: SECTOR_MAP[q.symbol] ?? "—",
          exchange: q.fullExchangeName || q.exchange || "",
        });
      }
    } catch (error) {
      logger.warn("Screener universe batch failed", {
        chunk: `${i}-${i + CHUNK}`,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (rows.length > 0) await setCache(cacheKey, rows, TTL.SCREENER);
  return rows;
}
