import { getHistoricalPrices } from "./yahooFinance";
import { getQuote } from "./yahooFinance";
import { SECTOR_MAP } from "./screenerData";
import { mapLimit, CONCURRENCY } from "./scanUtils";
import { getCached, setCache, TTL } from "./cache";

// Sector name (from SECTOR_MAP) → SPDR sector ETF for relative comparison.
const SECTOR_ETF: Record<string, string> = {
  Technology: "XLK",
  "Financial Services": "XLF",
  Healthcare: "XLV",
  "Consumer Cyclical": "XLY",
  "Consumer Defensive": "XLP",
  "Communication Services": "XLC",
  Industrials: "XLI",
  Energy: "XLE",
};

export interface RsRow {
  ticker: string;
  name: string;
  price: number;
  currency?: string;
  sector: string;
  ret1m: number | null;
  ret3m: number | null;
  ret6m: number | null;
  ret12m: number | null;
  rsScore: number;
  rsRank: number; // 1-99 percentile within the scanned set
  vsSpy3m: number | null; // percentage points
  vsSector3m: number | null; // percentage points
  rsLineRising: boolean; // stock/SPY ratio higher than ~1 month ago
}

const LB = { m1: 21, m3: 63, m6: 126, m9: 189, m12: 252 };

const pctChange = (closes: number[], lb: number): number | null => {
  if (closes.length <= lb) return null;
  const past = closes[closes.length - 1 - lb];
  const now = closes[closes.length - 1];
  if (!past || past <= 0) return null;
  return (now / past - 1) * 100;
};

const ratio = (closes: number[], lb: number): number | null => {
  if (closes.length <= lb) return null;
  const past = closes[closes.length - 1 - lb];
  const now = closes[closes.length - 1];
  if (!past || past <= 0) return null;
  return now / past;
};

/** Compute RS rows for a set of tickers, ranked within the set. */
export async function computeRelativeStrength(
  tickers: string[],
): Promise<RsRow[]> {
  if (tickers.length === 0) return [];

  const cacheKey = `rs:${[...tickers].sort().join(",")}`;
  const cached = await getCached<RsRow[]>(cacheKey);
  if (cached) return cached;

  // Benchmark + the sector ETFs we'll need for the scanned set.
  const neededEtfs = new Set<string>(["SPY"]);
  for (const t of tickers) {
    const etf = SECTOR_ETF[SECTOR_MAP[t] ?? ""];
    if (etf) neededEtfs.add(etf);
  }

  const closesByTicker = new Map<string, number[]>();
  const fetchTargets = [...new Set([...tickers, ...neededEtfs])];
  await mapLimit(fetchTargets, CONCURRENCY, async (t) => {
    try {
      // Two years: one year of bars is about 252, too few for a 12-month change.
      const hist = await getHistoricalPrices(t, "2y");
      const closes = hist.map((h) => h.close).filter((c) => c > 0);
      if (closes.length > 0) closesByTicker.set(t, closes);
    } catch {
      /* skip */
    }
  });

  const spy = closesByTicker.get("SPY");
  const spyR3 = spy ? pctChange(spy, LB.m3) : null;

  // Bounded concurrency (not Promise.all) — up to MAX_TICKERS quotes would
  // otherwise burst Yahoo in one shot, and Yahoo throttles aggressive polling.
  const quoteByTicker = new Map<string, Awaited<ReturnType<typeof getQuote>>>();
  await mapLimit(tickers, CONCURRENCY, async (t) => {
    quoteByTicker.set(t, await getQuote(t));
  });

  // First pass: raw metrics + IBD composite.
  const draft = tickers.map((ticker) => {
    const closes = closesByTicker.get(ticker) ?? [];
    const r3 = ratio(closes, LB.m3);
    const r6 = ratio(closes, LB.m6);
    const r9 = ratio(closes, LB.m9);
    const r12 = ratio(closes, LB.m12);
    // IBD composite — recent quarter weighted most. Falls back to whatever
    // windows exist for newer listings.
    const parts: Array<[number, number]> = [];
    if (r3 != null) parts.push([0.4, r3]);
    if (r6 != null) parts.push([0.2, r6]);
    if (r9 != null) parts.push([0.2, r9]);
    if (r12 != null) parts.push([0.2, r12]);
    const wsum = parts.reduce((s, [w]) => s + w, 0);
    const rsScore = wsum > 0 ? parts.reduce((s, [w, v]) => s + w * v, 0) / wsum : 0;

    const sector = SECTOR_MAP[ticker] ?? "—";
    const etf = SECTOR_ETF[sector];
    const etfCloses = etf ? closesByTicker.get(etf) : undefined;
    const ret3m = pctChange(closes, LB.m3);
    const etfR3 = etfCloses ? pctChange(etfCloses, LB.m3) : null;

    // RS line: stock/SPY ratio now vs ~1 month ago.
    let rsLineRising = false;
    if (spy && closes.length > LB.m1 && spy.length > LB.m1) {
      const nowRatio = closes[closes.length - 1] / spy[spy.length - 1];
      const pastRatio =
        closes[closes.length - 1 - LB.m1] / spy[spy.length - 1 - LB.m1];
      rsLineRising = nowRatio > pastRatio;
    }

    return {
      ticker,
      name: quoteByTicker.get(ticker)?.name ?? ticker,
      currency: quoteByTicker.get(ticker)?.currency,
      price: quoteByTicker.get(ticker)?.price ?? closes[closes.length - 1] ?? 0,
      sector,
      ret1m: pctChange(closes, LB.m1),
      ret3m,
      ret6m: pctChange(closes, LB.m6),
      ret12m: pctChange(closes, LB.m12),
      rsScore,
      vsSpy3m: ret3m != null && spyR3 != null ? ret3m - spyR3 : null,
      vsSector3m: ret3m != null && etfR3 != null ? ret3m - etfR3 : null,
      rsLineRising,
      rsRank: 0,
    };
  });

  // Percentile rank (1-99) by rsScore across the scanned set.
  const sorted = [...draft]
    .filter((d) => d.rsScore !== 0)
    .sort((a, b) => a.rsScore - b.rsScore);
  const n = sorted.length;
  const rankByTicker = new Map<string, number>();
  sorted.forEach((d, idx) => {
    const pct = n > 1 ? Math.round((idx / (n - 1)) * 98) + 1 : 50;
    rankByTicker.set(d.ticker, pct);
  });

  const rows = draft
    .map((d) => ({ ...d, rsRank: rankByTicker.get(d.ticker) ?? 0 }))
    .sort((a, b) => b.rsRank - a.rsRank);

  await setCache(cacheKey, rows, TTL.SCREENER);
  return rows;
}
