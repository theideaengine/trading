import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { exportRows } from "@/lib/services/portfolioExport";
import { toCsv } from "@/lib/csv";

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const portfolioId = request.nextUrl.searchParams.get("id");

    const portfolios = await prisma.portfolio.findMany({
      where: { userId, ...(portfolioId ? { id: portfolioId } : {}) },
      include: {
        positions: true,
        trades: { select: { ticker: true, currency: true }, distinct: ["ticker"] },
      },
    });

    const headers = [
      "Ticker",
      "Shares",
      "Avg Cost",
      "Current Price",
      "Market Value",
      "Unrealized P&L",
      "Currency",
      "Sector",
      "Industry",
      "Portfolio",
    ];

    const rows = (await exportRows(portfolios)).sort((a, b) => a[0].localeCompare(b[0]));

    const csv = toCsv(headers, rows);
    const date = new Date().toISOString().split("T")[0];

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="portfolio-${date}.csv"`,
      },
    });
  } catch {
    return new Response("Failed to export portfolio", { status: 500 });
  }
}
