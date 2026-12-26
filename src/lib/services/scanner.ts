import { getMovers, type AssetClass, type MarketMover } from "./marketData";

export type ScreenId =
  | "top_gainers"
  | "top_losers"
  | "unusual_volume"
  | "most_active"
  | "gap_up"
  | "near_high";

export interface ScannerFilters {
  minPrice?: number;
  maxPrice?: number;
  /** Minimum absolute % change to qualify (e.g. 4 = ±4%). */
  minAbsChangePct?: number;
  minChangePct?: number;
  maxChangePct?: number;
  /** Minimum relative volume (stocks only — crypto rvol is null). */
  minRvol?: number;
  /** Minimum dollar/quote volume for liquidity. */
  minDollarVolume?: number;
}

export interface ScannerConfig {
  assetClass: AssetClass | "all";
  screen: ScreenId;
  filters?: ScannerFilters;
  limit?: number;
}

export interface ScannerHit extends MarketMover {
  rank: number;
  /** Cross-sectional composite, 0–100 (higher = stronger relative momentum). */
  alphaScore: number;
  /** Where price sits in the day range, 0 (low) … 1 (high). */
  rangePosition: number;
  /** Human-readable reasons this row surfaced. */
  tags: string[];
}

export interface ScanOutput {
  assetClass: string;
  screen: ScreenId;
  generatedAt: string;
  universeSize: number;
  count: number;
  hits: ScannerHit[];
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

/** Percentile rank of each value in [0,1]. Ties share the average rank. */
function percentileRank(values: number[]): number[] {
  const n = values.length;
  if (n === 0) return [];
  if (n === 1) return [0.5];
  const indexed = values.map((v, i) => ({ v, i }));
  indexed.sort((a, b) => a.v - b.v);
  const out = new Array(n).fill(0);
  let j = 0;
  while (j < n) {
    let k = j;
    while (k + 1 < n && indexed[k + 1].v === indexed[j].v) k++;
    // average position for the tie group
    const avgPos = (j + k) / 2;
    const pr = avgPos / (n - 1);
    for (let t = j; t <= k; t++) out[indexed[t].i] = pr;
    j = k + 1;
  }
  return out;
}

function rangePositionOf(m: MarketMover): number {
  const width = m.high - m.low;
  if (width <= 0) return 0.5;
  return Math.min(1, Math.max(0, (m.price - m.low) / width));
}

/** Apply the filter chain. Each filter drops non-conforming movers. */
function applyFilters(movers: MarketMover[], f: ScannerFilters): MarketMover[] {
  return movers.filter((m) => {
    if (f.minPrice !== undefined && m.price < f.minPrice) return false;
    if (f.maxPrice !== undefined && m.price > f.maxPrice) return false;
    if (
      f.minAbsChangePct !== undefined &&
      Math.abs(m.changePercent) < f.minAbsChangePct
    )
      return false;
    if (f.minChangePct !== undefined && m.changePercent < f.minChangePct)
      return false;
    if (f.maxChangePct !== undefined && m.changePercent > f.maxChangePct)
      return false;
    if (f.minRvol !== undefined && (m.rvol === null || m.rvol < f.minRvol))
      return false;
    if (
      f.minDollarVolume !== undefined &&
      m.dollarVolume < f.minDollarVolume
    )
      return false;
    return true;
  });
}

/** Gap % vs prior close (stocks only). null when open/prevClose unknown. */
function gapPct(m: MarketMover): number | null {
  if (m.open === null || m.prevClose === null || m.prevClose <= 0) return null;
  return ((m.open - m.prevClose) / m.prevClose) * 100;
}

/** Proximity to 52-week high, 0..1 (1 = at the high). null when unknown. */
function nearHighRatio(m: MarketMover): number | null {
  if (m.week52High === null || m.week52High <= 0) return null;
  return Math.min(1, m.price / m.week52High);
}

/**
 * Screen-aware candidate selection: filters the universe down to what the
 * screen is about, then orders by that screen's primary metric (used to pick
 * the candidate pool — final display order is re-ranked by alphaScore).
 */
function screenSelect(movers: MarketMover[], screen: ScreenId): MarketMover[] {
  const arr = [...movers];
  switch (screen) {
    case "top_gainers":
      return arr
        .filter((m) => m.changePercent > 0)
        .sort((a, b) => b.changePercent - a.changePercent);
    case "top_losers":
      return arr
        .filter((m) => m.changePercent < 0)
        .sort((a, b) => a.changePercent - b.changePercent);
    case "unusual_volume":
      // Prefer RVOL where available (stocks), else dollar volume (crypto).
      return arr.sort((a, b) => {
        const ra = a.rvol ?? 0;
        const rb = b.rvol ?? 0;
        if (rb !== ra) return rb - ra;
        return b.dollarVolume - a.dollarVolume;
      });
    case "most_active":
      return arr.sort((a, b) => b.dollarVolume - a.dollarVolume);
    case "gap_up":
      // Stocks with a positive opening gap (crypto has no gap → excluded).
      return arr
        .map((m) => ({ m, g: gapPct(m) }))
        .filter((x) => x.g !== null && x.g > 0)
        .sort((a, b) => (b.g as number) - (a.g as number))
        .map((x) => x.m);
    case "near_high":
      // Within 5% of the 52-week high ("blue sky" breakout watch).
      return arr
        .map((m) => ({ m, r: nearHighRatio(m) }))
        .filter((x) => x.r !== null && x.r >= 0.95)
        .sort((a, b) => (b.r as number) - (a.r as number))
        .map((x) => x.m);
  }
}

/**
 * Cross-sectional alpha rank: percentile-rank each contributor across the
 * surviving set, blend into a 0–100 composite. Momentum-leaning (abs change +
 * range position weighted highest), with RVOL/volume confirming.
 */
function alphaRank(
  movers: MarketMover[],
  screen: ScreenId,
): { score: number; rangePos: number; tags: string[] }[] {
  const n = movers.length;
  if (n === 0) return [];

  const absChange = movers.map((m) => Math.abs(m.changePercent));
  const rvolVals = movers.map((m) => m.rvol ?? 0);
  const dvol = movers.map((m) => m.dollarVolume);
  const rangePos = movers.map(rangePositionOf);

  const rChange = percentileRank(absChange);
  const rRvol = percentileRank(rvolVals);
  const rDvol = percentileRank(dvol);
  // range position is already 0..1, no need to re-rank

  const hasRvol = movers.some((m) => m.rvol !== null);
  // Weights: momentum 0.45, range position 0.20, rvol 0.20, $vol 0.15.
  // If RVOL is unavailable (crypto), fold its weight into $volume.
  const wChange = 0.45;
  const wRange = 0.2;
  const wRvol = hasRvol ? 0.2 : 0;
  const wDvol = hasRvol ? 0.15 : 0.35;

  return movers.map((m, i) => {
    const composite =
      wChange * rChange[i] +
      wRange * rangePos[i] +
      wRvol * rRvol[i] +
      wDvol * rDvol[i];
    const score = Math.round(composite * 1000) / 10; // 0–100, 1 dp

    const tags: string[] = [];
    if (screen === "top_gainers")
      tags.push(`+${m.changePercent.toFixed(1)}% on the day`);
    else if (screen === "top_losers")
      tags.push(`${m.changePercent.toFixed(1)}% on the day`);
    else if (screen === "unusual_volume")
      tags.push(
        m.rvol !== null
          ? `RVOL ${m.rvol.toFixed(1)}×`
          : `$${(m.dollarVolume / 1e6).toFixed(0)}M traded`,
      );
    else if (screen === "gap_up") {
      const g = gapPct(m);
      tags.push(g !== null ? `gap +${g.toFixed(1)}%` : `+${m.changePercent.toFixed(1)}%`);
    } else if (screen === "near_high") {
      const r = nearHighRatio(m);
      tags.push(r !== null ? `${(r * 100).toFixed(1)}% of 52w high` : "near high");
    } else tags.push(`$${(m.dollarVolume / 1e6).toFixed(0)}M traded`);

    if (m.rvol !== null && m.rvol >= 3) tags.push(`high RVOL ${m.rvol.toFixed(1)}×`);
    if (rangePos[i] >= 0.85) tags.push("near day high");
    else if (rangePos[i] <= 0.15) tags.push("near day low");
    if (Math.abs(m.changePercent) >= 10) tags.push("big mover");

    return { score, rangePos: rangePos[i], tags };
  });
}

/** Run the full scanner pipeline for a config. */
export async function runScan(config: ScannerConfig): Promise<ScanOutput> {
  const limit = Math.min(config.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
  const movers = await getMovers(config.assetClass);
  const universeSize = movers.length;

  const filtered = applyFilters(movers, config.filters ?? {});
  // Screen-aware candidate pool (top-N by the screen's primary metric)…
  const candidates = screenSelect(filtered, config.screen).slice(0, limit);
  // …then rank the shown rows by the cross-sectional alphaScore so the "Alpha"
  // column is monotonic and the rank reflects relative momentum strength.
  const ranked = alphaRank(candidates, config.screen);
  const paired = candidates
    .map((m, i) => ({ m, r: ranked[i] }))
    .sort((a, b) => b.r.score - a.r.score);

  const hits: ScannerHit[] = paired.map((p, i) => ({
    ...p.m,
    rank: i + 1,
    alphaScore: p.r.score,
    rangePosition: p.r.rangePos,
    tags: p.r.tags,
  }));

  return {
    assetClass: config.assetClass,
    screen: config.screen,
    generatedAt: new Date().toISOString(),
    universeSize,
    count: hits.length,
    hits,
  };
}
