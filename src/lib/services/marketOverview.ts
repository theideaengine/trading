import { getQuote, getHistoricalPrices } from "@/lib/services/yahooFinance";
import { getStockMovers } from "@/lib/services/marketData";
import { getCached, setCache, TTL } from "@/lib/services/cache";

/* Top-down market context built entirely from free Yahoo data:
 *  - regime: SPY vs 50/200-DMA + VIX
 *  - breadth: advancers/decliners across the curated universe (today)
 *  - sectors: 11 SPDR sector ETFs ranked by 1-month momentum + RS vs SPY
 * Shared by /api/market/overview (the page) and /api/market/brief (the AI brief).
 * Research only — never order execution. */

export const SECTORS: { sym: string; name: string }[] = [
  { sym: "XLK", name: "Technology" },
  { sym: "XLC", name: "Communication" },
  { sym: "XLY", name: "Cons. Discretionary" },
  { sym: "XLF", name: "Financials" },
  { sym: "XLV", name: "Health Care" },
  { sym: "XLI", name: "Industrials" },
  { sym: "XLE", name: "Energy" },
  { sym: "XLP", name: "Cons. Staples" },
  { sym: "XLB", name: "Materials" },
  { sym: "XLU", name: "Utilities" },
  { sym: "XLRE", name: "Real Estate" },
];

export interface SectorRank {
  sym: string;
  name: string;
  price: number;
  changePct: number;
  mom1m: number;
  rsVsSpy: number;
  aboveSma50: boolean;
}

export interface MarketOverview {
  asOf: string;
  regime: {
    spyPrice: number;
    spyChangePct: number;
    spySma50: number | null;
    spySma200: number | null;
    aboveSma50: boolean;
    aboveSma200: boolean;
    trend: "Bullish" | "Bearish" | "Mixed";
    vix: number | null;
    vixLabel: "Calm" | "Elevated" | "High" | null;
  };
  breadth: {
    advancers: number;
    decliners: number;
    total: number;
    pctGreen: number;
    net: number;
  };
  sectors: SectorRank[];
}

const CACHE_KEY = "market:overview";

const sma = (arr: number[], n: number): number | null => {
  if (arr.length < n) return null;
  return arr.slice(-n).reduce((a, b) => a + b, 0) / n;
};

// % change over the last `lookback` trading days (e.g. 21 ≈ 1 month).
const momentum = (closes: number[], lookback: number): number | null => {
  if (closes.length <= lookback) return null;
  const prev = closes[closes.length - 1 - lookback];
  const last = closes[closes.length - 1];
  if (!prev) return null;
  return ((last - prev) / prev) * 100;
};

export async function buildMarketOverview(): Promise<MarketOverview> {
  const cached = await getCached<MarketOverview>(CACHE_KEY);
  if (cached) return cached;

  const [spyHist, vixQuote, sectorHists, movers] = await Promise.all([
    getHistoricalPrices("SPY", "1y"),
    getQuote("^VIX"),
    Promise.all(SECTORS.map((s) => getHistoricalPrices(s.sym, "3mo"))),
    getStockMovers(),
  ]);

  const spyCloses = spyHist.map((d) => d.close).filter((c) => c > 0);
  const spyPrice = spyCloses[spyCloses.length - 1] ?? 0;
  const spyPrev = spyCloses[spyCloses.length - 2] ?? spyPrice;
  const spySma50 = sma(spyCloses, 50);
  const spySma200 = sma(spyCloses, 200);
  const spyMom1m = momentum(spyCloses, 21) ?? 0;
  const aboveSma50 = spySma50 != null && spyPrice > spySma50;
  const aboveSma200 = spySma200 != null && spyPrice > spySma200;

  const trend: "Bullish" | "Bearish" | "Mixed" =
    aboveSma50 && aboveSma200
      ? "Bullish"
      : !aboveSma50 && !aboveSma200
        ? "Bearish"
        : "Mixed";

  const vix = vixQuote?.price ?? null;
  const vixLabel =
    vix == null ? null : vix < 16 ? "Calm" : vix < 25 ? "Elevated" : "High";

  const sectors: SectorRank[] = SECTORS.map((s, i) => {
    const closes = (sectorHists[i] ?? []).map((d) => d.close).filter((c) => c > 0);
    const last = closes[closes.length - 1] ?? 0;
    const prev = closes[closes.length - 2] ?? last;
    const mom1m = momentum(closes, 21) ?? 0;
    const s50 = sma(closes, 50);
    return {
      sym: s.sym,
      name: s.name,
      price: last,
      changePct: prev ? ((last - prev) / prev) * 100 : 0,
      mom1m,
      rsVsSpy: mom1m - spyMom1m,
      aboveSma50: s50 != null && last > s50,
    };
  }).sort((a, b) => b.mom1m - a.mom1m);

  const valid = movers.filter((m) => Number.isFinite(m.changePercent));
  const advancers = valid.filter((m) => m.changePercent > 0).length;
  const decliners = valid.filter((m) => m.changePercent < 0).length;
  const total = valid.length;

  const payload: MarketOverview = {
    asOf: new Date().toISOString(),
    regime: {
      spyPrice,
      spyChangePct: spyPrev ? ((spyPrice - spyPrev) / spyPrev) * 100 : 0,
      spySma50,
      spySma200,
      aboveSma50,
      aboveSma200,
      trend,
      vix,
      vixLabel,
    },
    breadth: {
      advancers,
      decliners,
      total,
      pctGreen: total ? (advancers / total) * 100 : 0,
      net: advancers - decliners,
    },
    sectors,
  };

  await setCache(CACHE_KEY, payload, TTL.MOVERS);
  return payload;
}
