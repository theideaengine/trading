import { getMovers, type AssetClass, type MarketMover } from "./marketData";
import { getNews, type NewsItem } from "./yahooFinance";
import { getCached, setCache, TTL } from "./cache";
import { logger } from "../logger";

export interface Catalyst {
  symbol: string;
  assetClass: AssetClass;
  name: string;
  price: number;
  changePercent: number;
  dollarVolume: number;
  rvol: number | null;
  headline: string | null;
  link: string | null;
  publisher: string | null;
  publishedAt: string | null;
  /** Age of the headline in minutes (null when no news). */
  ageMinutes: number | null;
  /** Composite catalyst score (higher = bigger, fresher move). */
  score: number;
}

export interface CatalystFeed {
  assetClass: string;
  generatedAt: string;
  count: number;
  catalysts: Catalyst[];
}

// How many top movers (each side) to enrich with news per asset class.
const TOP_PER_SIDE = 8;
const NEWS_CONCURRENCY = 4;

/** Map a mover to the Yahoo symbol used for news lookup. */
function newsSymbol(m: MarketMover): string {
  return m.assetClass === "crypto" ? `${m.symbol}-USD` : m.symbol;
}

/** Recency multiplier: 1.0 fresh, decaying to ~0 over 24h. */
function recencyWeight(ageMinutes: number | null): number {
  if (ageMinutes === null) return 0.15; // mover with no news still ranks, low
  const hours = ageMinutes / 60;
  return Math.max(0.1, Math.exp(-hours / 8)); // half-life ~5.5h
}

async function mapLimit<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const runners = new Array(Math.min(limit, items.length))
    .fill(null)
    .map(async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        await worker(items[idx]);
      }
    });
  await Promise.all(runners);
}

/**
 * Build the catalyst feed for an asset class (or all). Cached 5 minutes —
 * news enrichment is the slow part (one Yahoo call per mover).
 */
export async function getCatalystFeed(
  assetClass: AssetClass | "all",
): Promise<CatalystFeed> {
  const cacheKey = `catalysts:${assetClass}`;
  const cached = await getCached<CatalystFeed>(cacheKey);
  if (cached) return cached;

  const movers = await getMovers(assetClass);
  if (movers.length === 0) {
    return {
      assetClass,
      generatedAt: new Date().toISOString(),
      count: 0,
      catalysts: [],
    };
  }

  // Pick the biggest movers on each side as catalyst candidates.
  const byChange = [...movers].sort(
    (a, b) => b.changePercent - a.changePercent,
  );
  const gainers = byChange.slice(0, TOP_PER_SIDE);
  const losers = byChange.slice(-TOP_PER_SIDE);
  const candidates = dedupeBySymbol([...gainers, ...losers]);

  const catalysts: Catalyst[] = [];
  await mapLimit(candidates, NEWS_CONCURRENCY, async (m) => {
    let news: NewsItem[] = [];
    try {
      news = await getNews(newsSymbol(m), 3);
    } catch (error) {
      logger.warn("Catalyst news fetch failed", {
        symbol: m.symbol,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    const top = news[0] ?? null;
    const ageMinutes = top
      ? Math.max(
          0,
          Math.round(
            (Date.now() - new Date(top.publishedAt).getTime()) / 60000,
          ),
        )
      : null;

    const moveMagnitude = Math.abs(m.changePercent);
    const score =
      Math.round(moveMagnitude * recencyWeight(ageMinutes) * 10) / 10;

    catalysts.push({
      symbol: m.symbol,
      assetClass: m.assetClass,
      name: m.name,
      price: m.price,
      changePercent: m.changePercent,
      dollarVolume: m.dollarVolume,
      rvol: m.rvol,
      headline: top?.title ?? null,
      link: top?.link ?? null,
      publisher: top?.publisher ?? null,
      publishedAt: top?.publishedAt ?? null,
      ageMinutes,
      score,
    });
  });

  catalysts.sort((a, b) => b.score - a.score);

  const feed: CatalystFeed = {
    assetClass,
    generatedAt: new Date().toISOString(),
    count: catalysts.length,
    catalysts,
  };
  await setCache(cacheKey, feed, TTL.CATALYSTS);
  return feed;
}

function dedupeBySymbol(movers: MarketMover[]): MarketMover[] {
  const seen = new Set<string>();
  const out: MarketMover[] = [];
  for (const m of movers) {
    const key = `${m.assetClass}:${m.symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}
