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
    const lots = await prisma.lot.findMany({
      where: {
        portfolio: { userId },
      },
      include: {
        portfolio: { select: { name: true } },
      },
      orderBy: { openDate: "desc" },
    });

    const headers = [
      "Ticker",
      "Open Date",
      "Shares",
      "Cost Basis",
      "Fees",
      "Close Date",
      "Close Price",
      "Realized Gain",
      "Status",
      "Method",
      "Currency",
      "Portfolio",
    ];

    const rows = lots.map((l) => [
      l.ticker,
      l.openDate.toISOString().split("T")[0],
      String(l.shares),
      String(l.costBasis),
      String(l.fees),
      l.closeDate ? l.closeDate.toISOString().split("T")[0] : "",
      l.closePrice != null ? String(l.closePrice) : "",
      l.realizedGain != null ? String(l.realizedGain) : "",
      l.status,
      l.method,
      l.currency,
      l.portfolio.name,
    ]);

    const csv = toCsv(headers, rows);
    const date = new Date().toISOString().split("T")[0];

    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": `attachment; filename="lots-${date}.csv"`,
      },
    });
  } catch {
    return new Response("Failed to export lots", { status: 500 });
  }
}
