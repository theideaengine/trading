import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { aggregateByDate, drawdownSeries, withFlows } from "@/lib/services/returns";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { routeLogger as logger } from "@/lib/routeLogger";

/* GET /api/performance/drawdown — drawdown of the whole book, deposits and withdrawals taken out (snapshots in the base currency,
 * summed per date across the user's portfolios; a date missing any book is
 * skipped so a half-recorded day never reads as a crash). No backfill from
 * current positions — history starts at the first full snapshot. */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const books = await prisma.portfolio.findMany({ where: { userId }, select: { id: true } });
    const ids = books.map((b) => b.id);
    const rows = ids.length
      ? await prisma.portfolioSnapshot.findMany({
          where: { portfolioId: { in: ids } },
          orderBy: { date: "asc" },
          select: { portfolioId: true, date: true, totalValue: true, cashFlow: true },
        })
      : [];
    const recorded = new Set(rows.map((r) => r.portfolioId));
    const flows = rows.length
      ? await prisma.cashFlow.findMany({ where: { portfolioId: { in: [...recorded] } }, select: { date: true, amount: true } })
      : [];
    const points = withFlows(aggregateByDate(rows, ids), flows);
    const dd = drawdownSeries(points);
    return apiSuccess({
      ...dd,
      currency: await getBaseCurrency(userId),
      snapshotDates: points.length,
      skippedDates: new Set(rows.map((r) => r.date.toISOString().slice(0, 10))).size - points.length,
    });
  } catch (err) {
    logger.error("Drawdown failed", { error: err instanceof Error ? err.message : String(err) });
    return apiError("Failed to compute drawdown", 500);
  }
}
