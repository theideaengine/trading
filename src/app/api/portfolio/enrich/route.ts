import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getSectorInfo } from "@/lib/services/yahooFinance";
import { routeLogger as logger } from "@/lib/routeLogger";

export async function POST() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    // Find all positions with null sector for this user's portfolios
    const portfolios = await prisma.portfolio.findMany({
      where: { userId },
      select: { id: true },
    });

    const portfolioIds = portfolios.map((p) => p.id);
    if (portfolioIds.length === 0) {
      return apiSuccess({ enriched: 0, total: 0 });
    }

    const unenriched = await prisma.position.findMany({
      where: {
        portfolioId: { in: portfolioIds },
        sector: null,
      },
      select: { ticker: true },
    });

    const total = unenriched.length;
    if (total === 0) {
      return apiSuccess({ enriched: 0, total: 0 });
    }

    // Get unique tickers
    const uniqueTickers = [...new Set(unenriched.map((p) => p.ticker))];

    // Fetch sector info for each unique ticker
    const sectorResults = await Promise.all(
      uniqueTickers.map(async (ticker) => {
        const info = await getSectorInfo(ticker);
        return { ticker, info };
      }),
    );

    // Update positions in DB
    let enriched = 0;
    for (const { ticker, info } of sectorResults) {
      if (!info) continue;

      const result = await prisma.position.updateMany({
        where: {
          portfolioId: { in: portfolioIds },
          ticker,
          sector: null,
        },
        data: {
          sector: info.sector,
          industry: info.industry,
        },
      });
      enriched += result.count;
    }

    logger.info("Portfolio sector enrichment complete", {
      userId,
      enriched,
      total,
      tickers: uniqueTickers.length,
    });

    return apiSuccess({ enriched, total });
  } catch (error) {
    logger.error("Portfolio enrich failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to enrich portfolio", 500);
  }
}
