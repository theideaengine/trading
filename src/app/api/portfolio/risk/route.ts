import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { computePortfolioRisk } from "@/lib/services/portfolioRisk";
import { listingCurrency } from "@/lib/services/listing";
import { routeLogger as logger } from "@/lib/routeLogger";

/** GET /api/portfolio/risk — portfolio heat (open risk vs a 2x ATR stop) +
 * return-correlation matrix across all holdings. */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const baseCurrency = await getBaseCurrency(userId);
    const portfolios = await prisma.portfolio.findMany({
      where: { userId },
      include: {
        positions: { select: { ticker: true, shares: true, currency: true, valueCurrency: true, currentPrice: true } },
        trades: { select: { ticker: true, currency: true }, distinct: ["ticker"] },
      },
    });

    const byTicker = new Map<string, number>();
    const listings = new Map<string, string | null>();
    const brokerPrices = new Map<string, number>();
    for (const p of portfolios) {
      for (const pos of p.positions) {
        listings.set(pos.ticker, listings.get(pos.ticker) ?? listingCurrency(pos, p.trades));
        if (pos.valueCurrency && pos.currentPrice) brokerPrices.set(pos.ticker, pos.currentPrice);
        byTicker.set(pos.ticker, (byTicker.get(pos.ticker) || 0) + pos.shares);
      }
    }

    const holdings = [...byTicker.entries()].map(([ticker, shares]) => ({
      ticker,
      shares,
      listingCurrency: listings.get(ticker),
      brokerPrice: brokerPrices.get(ticker),
    }));
    if (holdings.length === 0) {
      return apiSuccess({
        baseCurrency,
        excluded: [],
        totalValue: 0,
        totalHeatPct: 0,
        rows: [],
        correlation: { tickers: [], matrix: [] },
      });
    }

    const risk = await computePortfolioRisk(holdings, baseCurrency);
    return apiSuccess(risk);
  } catch (error) {
    logger.error("Portfolio risk error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to compute portfolio risk", 500);
  }
}
