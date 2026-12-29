import { verifyAuth } from "@/lib/auth";
import { prisma, decimalToNumber } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { valueLive } from "@/lib/services/portfolioLive";
import { toPortfolioInput } from "@/lib/services/portfolioInput";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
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
        trades: { select: { ticker: true, currency: true }, distinct: ["ticker"] },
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

    const inputs = portfolios.map((p) => toPortfolioInput(p, realizedMap.get(p.id) ?? []));

    const { portfolios: valued, totals, warnings } = await valueLive(inputs, await getBaseCurrency(userId));

    const enriched = portfolios.map(({ trades: _trades, ...portfolio }, i) => {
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
