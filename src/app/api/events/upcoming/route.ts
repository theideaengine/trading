import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { loadEvents } from "@/lib/services/risk/data";
import { UPCOMING_DAYS, upcomingEvents } from "@/lib/services/upcomingEvents";
import { routeLogger as logger } from "@/lib/routeLogger";

/**
 * GET /api/events/upcoming — earnings + ex-dividend dates in the next 14 days for the user's
 * current holdings and watchlist names, from `event_cache` only (no outbound fetch).
 * `uncovered` = names with no cached calendar; `oldestFetch` = the stalest row used.
 */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const [positions, items] = await Promise.all([
      prisma.position.findMany({
        where: { portfolio: { userId }, shares: { not: 0 } },
        select: { ticker: true },
      }),
      prisma.watchlistItem.findMany({ where: { watchlist: { userId } }, select: { ticker: true } }),
    ]);
    const held = new Set(positions.map((p) => p.ticker.toUpperCase()));
    const tickers = [...new Set([...held, ...items.map((i) => i.ticker.toUpperCase())])];
    const cache = await loadEvents(tickers);
    const fetched = [...cache.values()].map((r) => r.fetchedAt).sort();
    return apiSuccess({
      days: UPCOMING_DAYS,
      events: upcomingEvents(cache, held, new Date()),
      tracked: tickers.length,
      uncovered: tickers.filter((t) => !cache.has(t)).sort(),
      oldestFetch: fetched[0] ?? null,
    });
  } catch (error) {
    logger.error("Upcoming events failed", { error: error instanceof Error ? error.message : String(error) });
    return apiError("Failed to load upcoming events", 500);
  }
}
