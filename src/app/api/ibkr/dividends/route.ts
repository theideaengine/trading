import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";

// The sync creates its book with source "IBKR-API"; "IBKR" is the older manual spelling.
// Matching only "IBKR" found no book after the sync, so stored dividends never showed.
const IBKR_SOURCES = ["IBKR", "IBKR-API"];

/** GET /api/ibkr/dividends — list stored IBKR dividends */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const portfolio = await prisma.portfolio.findFirst({
      where: { userId, source: { in: IBKR_SOURCES } },
    });

    if (!portfolio) {
      return apiSuccess({
        dividends: [],
        summary: { total: 0, count: 0, byCurrency: [], totalWithholdingTax: 0 },
      });
    }

    const dividends = await prisma.dividend.findMany({
      where: { portfolioId: portfolio.id },
      orderBy: { exDate: "desc" },
    });

    // Amounts are in the row's own currency: totals are kept per currency, and
    // `total` is only a single figure when every row shares one currency.
    const byCurrency = new Map<string, { currency: string; net: number; withholdingTax: number }>();
    for (const d of dividends) {
      const row = byCurrency.get(d.currency) ?? { currency: d.currency, net: 0, withholdingTax: 0 };
      row.net += d.netAmount;
      row.withholdingTax += d.withholdingTax;
      byCurrency.set(d.currency, row);
    }
    const total = byCurrency.size <= 1 ? dividends.reduce((s, d) => s + d.netAmount, 0) : null;

    return apiSuccess({
      dividends: dividends.map((d) => ({
        id: d.id,
        ticker: d.ticker,
        exDate: d.exDate.toISOString().split("T")[0],
        payDate: d.payDate?.toISOString().split("T")[0] || null,
        shares: d.shares,
        grossRate: d.grossRate,
        grossAmount: d.grossAmount,
        withholdingTax: d.withholdingTax,
        netAmount: d.netAmount,
        currency: d.currency,
      })),
      summary: {
        total,
        count: dividends.length,
        byCurrency: [...byCurrency.values()],
        totalWithholdingTax: dividends.reduce(
          (s, d) => s + d.withholdingTax,
          0,
        ),
      },
    });
  } catch (err) {
    return apiError(
      `Failed to fetch dividends: ${err instanceof Error ? err.message : "Unknown error"}`,
      500,
    );
  }
}
