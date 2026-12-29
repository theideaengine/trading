import {
  getCryptoTickers,
  getCryptoBars,
  getCryptoNameMap,
  type CryptoBar,
} from "./crypto";
import { getCached, setCache, TTL } from "./cache";
import { mapLimit, CONCURRENCY } from "./scanUtils";

export type ORBState = "up" | "down" | "inside" | "forming";

export interface ORBRow {
  base: string;
  rawSymbol: string;
  name: string;
  price: number;
  /** % change vs the first bar of the current UTC day. */
  changePercent: number;
  orHigh: number | null;
  orLow: number | null;
  state: ORBState;
  /** Signed % beyond the broken edge (+ above OR-high, − below OR-low). */
  distancePct: number | null;
  /** Today's cumulative volume ÷ average cumulative volume at this time-of-day. */
  rvol: number | null;
  quoteVolume: number;
  todayVolume: number;
}

export interface ORBScan {
  generatedAt: string;
  count: number;
  rows: ORBRow[];
}

const DAY_MS = 86_400_000;
const OR_MS = 30 * 60_000; // 30-minute opening range

const dayStart = (ms: number): number => Math.floor(ms / DAY_MS) * DAY_MS;

type Metrics = Omit<ORBRow, "base" | "rawSymbol" | "name" | "quoteVolume">;

function analyze(bars: CryptoBar[], now: number): Metrics | null {
  if (bars.length === 0) return null;

  const todayStart = dayStart(now);
  const elapsed = now - todayStart;
  const orEnd = todayStart + OR_MS;

  const todayBars = bars.filter((b) => b.time >= todayStart);
  const price = bars[bars.length - 1].close;
  const changePercent =
    todayBars.length > 0 && todayBars[0].open > 0
      ? (price / todayBars[0].open - 1) * 100
      : 0;

  // Opening range = high/low of bars opening within the first 30 min of the day.
  let orHigh: number | null = null;
  let orLow: number | null = null;
  for (const b of bars) {
    if (b.time < todayStart || b.time >= orEnd) continue;
    orHigh = orHigh == null ? b.high : Math.max(orHigh, b.high);
    orLow = orLow == null ? b.low : Math.min(orLow, b.low);
  }

  let state: ORBState;
  let distancePct: number | null = null;
  if (elapsed < OR_MS || orHigh == null || orLow == null) {
    state = "forming";
  } else if (price > orHigh) {
    state = "up";
    distancePct = (price / orHigh - 1) * 100;
  } else if (price < orLow) {
    state = "down";
    distancePct = (price / orLow - 1) * 100;
  } else {
    state = "inside";
  }

  const todayVolume = todayBars.reduce((s, b) => s + b.volume, 0);

  // RVOL: average prior-day cumulative volume up to the same elapsed-of-day.
  const priorByDay = new Map<number, number>();
  for (const b of bars) {
    const ds = dayStart(b.time);
    // Today, and the oldest day when the bars start part-way through it: a part day would make the baseline too low.
    if (ds === todayStart || ds < bars[0].time) continue;
    if (b.time - ds < elapsed) {
      priorByDay.set(ds, (priorByDay.get(ds) ?? 0) + b.volume);
    }
  }
  let rvol: number | null = null;
  if (priorByDay.size > 0) {
    const avg =
      [...priorByDay.values()].reduce((s, v) => s + v, 0) / priorByDay.size;
    if (avg > 0) rvol = todayVolume / avg;
  }

  return {
    price,
    changePercent,
    orHigh,
    orLow,
    state,
    distancePct,
    rvol,
    todayVolume,
  };
}

/**
 * Scan the top-`limit` most-liquid USDT pairs for opening-range breakouts and
 * intraday relative volume. Cached 60s (matches the momentum scanner).
 */
export async function scanCryptoORB(limit = 30): Promise<ORBScan> {
  const safeLimit = Math.min(Math.max(limit, 5), 100);
  const cacheKey = `crypto:orb:${safeLimit}`;
  const cached = await getCached<ORBScan>(cacheKey);
  if (cached) return cached;

  const tickers = await getCryptoTickers();
  const universe = tickers.slice(0, safeLimit);
  const names = await getCryptoNameMap();
  const now = Date.now();

  const rows: ORBRow[] = [];
  await mapLimit(universe, CONCURRENCY, async (t) => {
    // ~1000 5-minute bars ≈ 3.5 days — enough for the opening range plus a few
    // prior days for the RVOL baseline.
    const bars = await getCryptoBars(t.rawSymbol, "5m", 1000);
    const m = analyze(bars, now);
    if (!m) return;
    rows.push({
      base: t.base,
      rawSymbol: t.rawSymbol,
      name: names[t.base] ?? t.base,
      quoteVolume: t.quoteVolume,
      ...m,
    });
  });

  // Rank: active breakouts first, then by RVOL desc, then liquidity.
  const stateOrder: Record<ORBState, number> = {
    up: 0,
    down: 1,
    inside: 2,
    forming: 3,
  };
  rows.sort((x, y) => {
    if (stateOrder[x.state] !== stateOrder[y.state])
      return stateOrder[x.state] - stateOrder[y.state];
    const rx = x.rvol ?? 0;
    const ry = y.rvol ?? 0;
    if (rx !== ry) return ry - rx;
    return y.quoteVolume - x.quoteVolume;
  });

  const out: ORBScan = {
    generatedAt: new Date(now).toISOString(),
    count: rows.length,
    rows,
  };
  await setCache(cacheKey, out, TTL.SCANNER);
  return out;
}
