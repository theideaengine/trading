import { verifyAuth } from "@/lib/auth";
import { prisma, decimalToNumber } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { valueLive } from "@/lib/services/portfolioLive";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import type { PortfolioInput } from "@/lib/services/portfolioValuation";
import { routeLogger as logger } from "@/lib/routeLogger";

/** GET /api/portfolio/live — every portfolio of the user, valued:
 *  - manual books at their recorded accountValue (positions = exposure),
 *  - imported books at live quotes,
 *  - `totals` in the user's base currency, with rows lacking an FX rate excluded and listed in
 *    `warnings`. Per-portfolio figures stay in each portfolio's baseCurrency. */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const portfolios = await prisma.portfolio.findMany({
      where: { userId },
      include: {
        positions: { orderBy: { ticker: "asc" } },
      },
      orderBy: { updatedAt: "desc" },
    });

    // Realized P&L (CLOSED lots) per portfolio AND lot currency, so EUR and
    // USD lots are converted before they are added.
    const realizedRows = await prisma.lot.groupBy({
      by: ["portfolioId", "currency"],
      where: {
        status: "CLOSED",
        portfolioId: { in: portfolios.map((p) => p.id) },
      },
      _sum: { realizedGain: true },
    });
    const realizedMap = new Map<string, Array<{ currency: string; amount: number }>>();
    for (const r of realizedRows) {
      const list = realizedMap.get(r.portfolioId) ?? [];
      // A sum is not covered by the client's number conversion: it comes back as a decimal.
      list.push({ currency: r.currency, amount: decimalToNumber(r._sum.realizedGain) ?? 0 });
      realizedMap.set(r.portfolioId, list);
    }

    const inputs: PortfolioInput[] = portfolios.map((p) => ({
      id: p.id,
      name: p.name,
      broker: p.broker,
      baseCurrency: p.baseCurrency || "EUR",
      accountValue: p.accountValue,
      cash: p.cash,
      accountCurrency: p.accountCurrency,
      positions: p.positions.map((pos) => ({
        id: pos.id,
        ticker: pos.ticker,
        shares: pos.shares,
        avgCost: pos.avgCost,
        currency: pos.currency,
        currentPrice: pos.currentPrice,
        marketValue: pos.marketValue,
        unrealizedPnl: pos.unrealizedPnl,
        valueCurrency: pos.valueCurrency,
      })),
      realizedByCurrency: realizedMap.get(p.id) ?? [],
    }));

    const { portfolios: valued, totals, warnings } = await valueLive(inputs, await getBaseCurrency(userId));

    const enriched = portfolios.map((portfolio, i) => {
      const v = valued[i];
      return {
        ...portfolio,
        ...v,
        positions: portfolio.positions.map((pos, j) => ({
          ...pos,
          ...v.positions[j],
          sector: pos.sector || null,
          industry: pos.industry || null,
        })),
        // True return vs money actually put in (accountValue − net deposits).
        // Closed-lot realized alone hides open-position losses + financing.
        trueReturn:
          portfolio.accountValue != null && portfolio.netDeposits != null
            ? portfolio.accountValue - portfolio.netDeposits
            : null,
      };
    });

    return apiSuccess({ portfolios: enriched, totals, warnings });
  } catch (error) {
    logger.error("Portfolio live failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to load portfolio", 500);
  }
}
