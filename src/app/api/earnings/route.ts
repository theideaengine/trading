import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getEarningsCalendar, hasFmpKey } from "@/lib/services/fmp";
import { STOCK_UNIVERSE } from "@/lib/services/marketData";
import { routeLogger as logger } from "@/lib/routeLogger";

// Page-facing shape (kept stable so the UI is untouched). `eps`/`revenue` are
// the *actual* reported figures; `time` (BMO/AMC) isn't in the free feed.
interface EarningsRow {
  symbol: string;
  date: string;
  eps: number | null;
  epsEstimated: number | null;
  revenue: number | null;
  revenueEstimated: number | null;
  time: string;
  fiscalDateEnding: string;
}

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const [portfolios, watchlists] = await Promise.all([
      prisma.portfolio.findMany({
        where: { userId },
        include: { positions: { select: { ticker: true } } },
      }),
      prisma.watchlist.findMany({
        where: { userId },
        include: { items: { select: { ticker: true } } },
      }),
    ]);

    const holdingTickers = [
      ...new Set(portfolios.flatMap((p) => p.positions.map((pos) => pos.ticker))),
    ];
    const watchlistTickers = [
      ...new Set(watchlists.flatMap((w) => w.items.map((i) => i.ticker))),
    ];

    // Scope to the user's names; fall back to the curated liquid universe so the
    // calendar is useful with no watchlist/portfolio set up yet.
    const owned = new Set([...holdingTickers, ...watchlistTickers]);
    const target =
      owned.size > 0
        ? owned
        : new Set(STOCK_UNIVERSE.map((t) => t.toUpperCase()));

    const today = new Date();
    const future = new Date(today);
    future.setDate(future.getDate() + 30);
    const past = new Date(today);
    past.setDate(past.getDate() - 30);
    const fmt = (d: Date) => d.toISOString().split("T")[0];

    const [futureEvents, pastEvents] = await Promise.all([
      getEarningsCalendar(fmt(today), fmt(future)),
      getEarningsCalendar(fmt(past), fmt(today)),
    ]);

    const toRow = (e: {
      symbol: string;
      date: string;
      epsActual: number | null;
      epsEstimated: number | null;
      revenueActual: number | null;
      revenueEstimated: number | null;
    }): EarningsRow => ({
      symbol: e.symbol,
      date: e.date,
      eps: e.epsActual,
      epsEstimated: e.epsEstimated,
      revenue: e.revenueActual,
      revenueEstimated: e.revenueEstimated,
      time: "",
      fiscalDateEnding: "",
    });

    const upcoming = futureEvents
      .filter((e) => target.has(e.symbol))
      .map(toRow)
      .sort((a, b) => a.date.localeCompare(b.date));

    // "Recent" = names in the window that have actually reported (epsActual set).
    const recent = pastEvents
      .filter((e) => target.has(e.symbol) && e.epsActual !== null)
      .map(toRow)
      .sort((a, b) => b.date.localeCompare(a.date));

    return apiSuccess({ upcoming, recent, holdingTickers, watchlistTickers }, 200, { needsKey: !hasFmpKey() });
  } catch (error) {
    logger.error("Earnings fetch error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to fetch earnings", 500);
  }
}
