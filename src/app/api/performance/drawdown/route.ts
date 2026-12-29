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
    const books = await prisma.portfolio.findMany({ where: { userId }, select: { id: true, name: true, broker: true, cash: true } });
    const ids = books.map((b) => b.id);
    const rows = ids.length
      ? await prisma.portfolioSnapshot.findMany({
          where: { portfolioId: { in: ids } },
          orderBy: { date: "asc" },
          select: { portfolioId: true, date: true, totalValue: true, cashFlow: true, createdAt: true },
        })
      : [];
    // Flows count only for books whose value holds their cash (as in /api/performance).
    const recorded = new Set(rows.map((r) => r.portfolioId));
    const withCash = books.filter((b) => recorded.has(b.id) && (b.broker === "manual" || b.cash !== null)).map((b) => b.id);
    const flows = withCash.length
      ? await prisma.cashFlow.findMany({ where: { portfolioId: { in: withCash } }, select: { date: true, amount: true, createdAt: true } })
      : [];
    const points = withFlows(
      aggregateByDate(rows.map((r) => ({ ...r, takenAt: r.createdAt })), ids),
      flows.map((f) => ({ date: f.date, amount: f.amount, recordedAt: f.createdAt })),
    );
    // A book without a snapshot on the latest day is missing from the curve or holds it back: named on the page.
    const day = (d: Date) => d.toISOString().slice(0, 10);
    const latest = rows.length ? day(rows[rows.length - 1].date) : null;
    const partial = latest ? books.filter((b) => !rows.some((r) => r.portfolioId === b.id && day(r.date) === latest)).map((b) => b.name) : [];
    const dd = drawdownSeries(points);
    return apiSuccess({
      ...dd,
      partial,
      currency: await getBaseCurrency(userId),
      snapshotDates: points.length,
      skippedDates: new Set(rows.map((r) => r.date.toISOString().slice(0, 10))).size - points.length,
    });
  } catch (err) {
    logger.error("Drawdown failed", { error: err instanceof Error ? err.message : String(err) });
    return apiError("Failed to compute drawdown", 500);
  }
}
