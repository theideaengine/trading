/* Opening-Range-Breakout + intraday Relative-Volume scanner for STOCKS — the
 * equity sibling of cryptoScan. Stocks have a fixed regular session (9:30 ET
 * open), so the opening range is the high/low of the first 30 minutes
 * (6 × 5-min bars). RVOL = today's cumulative volume vs the average prior-day
 * cumulative volume over the SAME number of bars. Built on Yahoo's free,
 * ~15-min-delayed intraday bars (fine for a range that forms over 30 min).
 * Reuses the ORBRow/ORBScan shape so the page renders stock + crypto with one
 * table. Research only — never places orders. */

import { getIntradayBars } from "./yahooFinance";
import { getCached, setCache } from "./cache";
import { mapLimit, CONCURRENCY } from "./scanUtils";
import type { ORBRow, ORBScan, ORBState } from "./cryptoScan";

const OR_BARS = 6; // first 30 minutes as 5-minute bars

/** Session day key — regular-session bars (13:30–21:00 UTC) never cross a UTC
 * date boundary, so the UTC calendar day cleanly groups bars into sessions. */
const utcDay = (ms: number): number => Math.floor(ms / 86_400_000);

type Metrics = Omit<ORBRow, "base" | "rawSymbol" | "name" | "quoteVolume">;

function analyze(
  byDay: Map<number, { time: number; open: number; high: number; low: number; close: number; volume: number }[]>,
  todayKey: number,
): Metrics | null {
  const today = byDay.get(todayKey);
  if (!today || today.length === 0) return null;

  const price = today[today.length - 1].close;
  const changePercent = today[0].open > 0 ? (price / today[0].open - 1) * 100 : 0;
  const elapsed = today.length;

  const orBars = today.slice(0, OR_BARS);
  const orHigh = orBars.length > 0 ? Math.max(...orBars.map((b) => b.high)) : null;
  const orLow = orBars.length > 0 ? Math.min(...orBars.map((b) => b.low)) : null;

  let state: ORBState;
  let distancePct: number | null = null;
  if (elapsed < OR_BARS || orHigh == null || orLow == null) {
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

  const todayVolume = today.reduce((s, b) => s + b.volume, 0);

  // RVOL: today's volume vs the average prior-day cumulative volume over the
  // same number of elapsed bars (same-time-of-day baseline).
  const priorCums: number[] = [];
  for (const [key, bars] of byDay) {
    if (key === todayKey) continue;
    const cum = bars.slice(0, elapsed).reduce((s, b) => s + b.volume, 0);
    if (cum > 0) priorCums.push(cum);
  }
  let rvol: number | null = null;
  if (priorCums.length > 0) {
    const avg = priorCums.reduce((a, b) => a + b, 0) / priorCums.length;
    if (avg > 0) rvol = todayVolume / avg;
  }

  return { price, changePercent, orHigh, orLow, state, distancePct, rvol, todayVolume };
}

/**
 * Scan the given stock tickers for opening-range breakouts + intraday RVOL.
 * Cached 60s per ticker-set. Empty / market-closed names simply drop out.
 */
export async function scanStockORB(tickers: string[]): Promise<ORBScan> {
  const universe = [...new Set(tickers.map((t) => t.toUpperCase()))].slice(0, 40);
  const cacheKey = `stock:orb:${universe.slice().sort().join(",")}`;
  const cached = await getCached<ORBScan>(cacheKey);
  if (cached) return cached;

  const rows: ORBRow[] = [];
  await mapLimit(universe, CONCURRENCY, async (ticker) => {
    const bars = await getIntradayBars(ticker, "5m", 5);
    if (bars.length === 0) return;

    const byDay = new Map<number, typeof bars>();
    for (const b of bars) {
      const k = utcDay(b.time);
      const arr = byDay.get(k);
      if (arr) arr.push(b);
      else byDay.set(k, [b]);
    }
    const todayKey = Math.max(...byDay.keys());
    const m = analyze(byDay, todayKey);
    if (!m) return;

    rows.push({
      base: ticker,
      rawSymbol: ticker,
      name: ticker,
      quoteVolume: m.price * m.todayVolume, // dollar volume (liquidity proxy)
      ...m,
    });
  });

  // Rank: active breakouts first, then by RVOL desc, then dollar volume.
  const stateOrder: Record<ORBState, number> = { up: 0, down: 1, inside: 2, forming: 3 };
  rows.sort((x, y) => {
    if (stateOrder[x.state] !== stateOrder[y.state])
      return stateOrder[x.state] - stateOrder[y.state];
    const rx = x.rvol ?? 0;
    const ry = y.rvol ?? 0;
    if (rx !== ry) return ry - rx;
    return y.quoteVolume - x.quoteVolume;
  });

  const out: ORBScan = {
    generatedAt: new Date().toISOString(),
    count: rows.length,
    rows,
  };
  await setCache(cacheKey, out, 60);
  return out;
}
