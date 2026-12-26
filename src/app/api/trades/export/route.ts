import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

function toCsv(headers: string[], rows: string[][]): string {
  const escape = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [headers.join(","), ...rows.map((r) => r.map(escape).join(","))].join(
    "\n",
  );
}

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const trades = await prisma.trade.findMany({
      where: {
        portfolio: { userId },
      },
      include: {
        portfolio: { select: { name: true } },
      },
      orderBy: { executedAt: "desc" },
    });

    const headers = [
      "Date",
      "Ticker",
      "Side",
      "Shares",
      "Price",
      "Fees",
      "Currency",
      "Portfolio",
    ];

    const rows = trades.map((t) => [
      t.executedAt.toISOString().split("T")[0],
      t.ticker,
      t.side,
      String(t.shares),
      String(t.price),
      String(t.fees),
      t.currency,
      t.portfolio.name,
    ]);

    const csv = toCsv(headers, rows);
    const date = new Date().toISOString().split("T")[0];

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="trades-${date}.csv"`,
      },
    });
  } catch {
    return new Response("Failed to export trades", { status: 500 });
  }
}
