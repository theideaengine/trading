import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

function toCsv(headers: string[], rows: string[][]): string {
  const escape = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [headers.join(","), ...rows.map((r) => r.map(escape).join(","))].join(
    "\n",
  );
}

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const portfolioId = request.nextUrl.searchParams.get("id");

    const where: Record<string, unknown> = {
      portfolio: { userId },
    };
    if (portfolioId) {
      where.portfolioId = portfolioId;
    }

    const positions = await prisma.position.findMany({
      where,
      include: {
        portfolio: { select: { name: true } },
      },
      orderBy: { ticker: "asc" },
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

    const rows = positions.map((p) => {
      const marketValue = p.currentPrice
        ? p.shares * p.currentPrice
        : (p.marketValue ?? 0);
      const unrealizedPL =
        // A synced row stores the profit in the account currency; this file is in the position's currency.
        (p.valueCurrency ? null : p.unrealizedPnl) ??
        (p.currentPrice ? (p.currentPrice - p.avgCost) * p.shares : 0);

      return [
        p.ticker,
        String(p.shares),
        String(p.avgCost),
        String(p.currentPrice ?? ""),
        String(marketValue),
        String(unrealizedPL),
        p.currency,
        p.sector ?? "",
        p.industry ?? "",
        p.portfolio.name,
      ];
    });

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
