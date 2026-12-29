import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getQuote } from "@/lib/services/yahooFinance";
import { routeLogger as logger } from "@/lib/routeLogger";

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const watchlists = await prisma.watchlist.findMany({
      where: { userId },
      include: { items: { orderBy: { addedAt: "desc" } } },
      orderBy: { updatedAt: "desc" },
    });

    // Collect unique tickers across all watchlists
    const tickers = [
      ...new Set(
        watchlists.flatMap((wl) => wl.items.map((item) => item.ticker)),
      ),
    ];

    // Batch fetch quotes
    const quotes = await Promise.all(tickers.map((t) => getQuote(t)));
    const quoteMap = new Map<
      string,
      { price: number; change: number; changePercent: number; currency: string }
    >();
    quotes.forEach((q, i) => {
      if (q)
        quoteMap.set(tickers[i], {
          price: q.price,
          change: q.change,
          changePercent: q.changePercent,
          currency: q.currency,
        });
    });

    // Enrich watchlists
    const enriched = watchlists.map((wl) => ({
      ...wl,
      items: wl.items.map((item) => {
        const quote = quoteMap.get(item.ticker);
        const currentPrice = quote?.price ?? null;
        const change = quote?.change ?? 0;
        const changePercent = quote?.changePercent ?? 0;

        let targetProximity: number | null = null;
        let targetZone: "buy" | "approaching" | "above" | null = null;

        if (item.targetPrice && currentPrice) {
          targetProximity =
            ((currentPrice - item.targetPrice) / item.targetPrice) * 100;
          if (currentPrice <= item.targetPrice) {
            targetZone = "buy";
          } else if (targetProximity <= 5) {
            targetZone = "approaching";
          } else {
            targetZone = "above";
          }
        }

        return {
          ...item,
          currentPrice,
          currency: quote?.currency ?? null,
          change,
          changePercent,
          targetProximity,
          targetZone,
        };
      }),
    }));

    return apiSuccess(enriched);
  } catch (error) {
    logger.error("Watchlists live failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to load watchlists", 500);
  }
}
