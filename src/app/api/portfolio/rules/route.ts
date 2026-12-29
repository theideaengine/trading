import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { valueLive } from "@/lib/services/portfolioLive";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import type { PortfolioInput } from "@/lib/services/portfolioValuation";
import {
  evaluateRules,
  holdingsFromValuation,
  trailingFees,
} from "@/lib/services/portfolioRules";
import { loadRuleThresholds } from "@/lib/services/portfolioRulesConfig";
import { aggregateByDate } from "@/lib/services/returns";
import { routeLogger as logger } from "@/lib/routeLogger";

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** GET /api/portfolio/rules — the rule checklist over every book together:
 *  largest position, top three, largest currency other than the base currency, cash, and trailing
 *  12-month fees + financing ÷ average NAV. Thresholds from
 *  the optional PORTFOLIO_RULES_FILE (generic defaults when absent). Fees are
 *  converted at today's rate. Information only — "outside your limit". */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const since = new Date(Date.now() - YEAR_MS);
    const portfolios = await prisma.portfolio.findMany({
      where: { userId },
      include: { positions: { orderBy: { ticker: "asc" } } },
      orderBy: { updatedAt: "desc" },
    });
    const ids = portfolios.map((p) => p.id);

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
      realizedByCurrency: [],
    }));

    const [{ thresholds, source }, trades, lots, snaps] = await Promise.all([
      loadRuleThresholds(),
      ids.length
        ? prisma.trade.findMany({
            where: { portfolioId: { in: ids }, executedAt: { gte: since } },
            select: { portfolioId: true, fees: true, currency: true, executedAt: true },
          })
        : Promise.resolve([]),
      ids.length
        ? prisma.lot.findMany({
            where: { portfolioId: { in: ids }, status: "CLOSED", closeDate: { gte: since } },
            select: {
              portfolioId: true,
              ticker: true,
              closeDate: true,
              fees: true,
              closeFees: true,
              realizedGain: true,
              currency: true,
            },
          })
        : Promise.resolve([]),
      ids.length
        ? prisma.portfolioSnapshot.findMany({
            where: { portfolioId: { in: ids }, date: { gte: since } },
            select: { portfolioId: true, date: true, totalValue: true, cashFlow: true },
          })
        : Promise.resolve([]),
    ]);

    const base = await getBaseCurrency(userId);
    const valuation = await valueLive(inputs, base);
    const { holdings, cash, excluded } = holdingsFromValuation(
      inputs,
      valuation,
      valuation.rate,
      base,
    );

    const feeLots = lots.map((l) => {
      return {
        portfolioId: l.portfolioId,
        fees: l.fees,
        closeFees: l.closeFees,
        realizedGain: l.realizedGain,
        currency: l.currency,
        closeDate: l.closeDate,
        category: /financing|overnight/i.test(l.ticker) ? "financing" : "trade",
      };
    });
    const fees = trailingFees(trades, feeLots, valuation.rate, since, base);

    const points = aggregateByDate(snaps, ids);
    const avgNav = points.length
      ? points.reduce((s, p) => s + p.value, 0) / points.length
      : null;

    const evaluation = evaluateRules(
      {
        currency: base,
        nav: valuation.totals.value,
        cash,
        holdings,
        fees: fees.fees,
        avgNav,
        excluded: [
          ...excluded,
          ...fees.unconverted.map((c) => `fees in ${c} (no rate)`),
        ],
      },
      thresholds,
    );

    return apiSuccess({
      ...evaluation,
      thresholds,
      thresholdsSource: source,
      avgNavDays: points.length,
      warnings: valuation.warnings,
    });
  } catch (err) {
    logger.error("Portfolio rules failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Failed to evaluate portfolio rules", 500);
  }
}
