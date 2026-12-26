import { prisma } from "@/lib/prisma";
import { STOCK_UNIVERSE } from "@/lib/services/marketData";

/* Shared scan plumbing used by the signals and setups routes:
 * resolve a ticker universe from the user's watchlists/portfolio, the curated
 * market universe, or a custom list, and run a bounded-concurrency worker. */

// Bound Yahoo calls per scan — protects the free upstream from a burst.
export const MAX_TICKERS = 50;
export const CONCURRENCY = 5;

/** Resolve the ticker universe for a scan, deduped/uppercased and capped. */
export async function resolveScanTickers(
  userId: string,
  source: string,
  custom?: string[],
): Promise<string[]> {
  const set = new Set<string>();

  if (source === "custom") {
    for (const t of custom ?? []) set.add(t.toUpperCase());
    return [...set].slice(0, MAX_TICKERS);
  }

  // "market" scans the curated liquid universe — makes the signals/setups pages
  // useful with no watchlist or portfolio set up yet.
  if (source === "market") {
    for (const t of STOCK_UNIVERSE) set.add(t.toUpperCase());
    return [...set].slice(0, MAX_TICKERS);
  }

  if (source === "watchlist" || source === "all") {
    const items = await prisma.watchlistItem.findMany({
      where: { watchlist: { userId } },
      select: { ticker: true },
    });
    for (const i of items) set.add(i.ticker.toUpperCase());
  }

  if (source === "portfolio" || source === "all") {
    const positions = await prisma.position.findMany({
      where: { portfolio: { userId } },
      select: { ticker: true },
    });
    for (const p of positions) set.add(p.ticker.toUpperCase());
  }

  return [...set].slice(0, MAX_TICKERS);
}

/** Run an async worker over items with a fixed concurrency ceiling. */
export async function mapLimit<T>(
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
