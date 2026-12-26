import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";

// Map common CFD/index labels to a Yahoo symbol so the live ticker can quote
// them. Unmapped labels are passed through and dropped by the quote route if
// they don't resolve.
const TICKER_ALIASES: Record<string, string> = {
  "USA TECH 100": "^NDX",
  "US TECH 100": "^NDX",
  "NASDAQ 100": "^NDX",
  "US 500": "^GSPC",
  "USA 500": "^GSPC",
  "USA500": "^GSPC",
  "S&P 500": "^GSPC",
  "US 30": "^DJI",
  "WALL STREET": "^DJI",
  "GERMANY 40": "^GDAXI",
  DAX: "^GDAXI",
};

/** GET /api/portfolio/symbols - distinct, Yahoo-resolvable symbols across the
 * user's portfolios, for the global live ticker. Empty array if no holdings. */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const positions = await prisma.position.findMany({
      where: { portfolio: { userId } },
      select: { ticker: true },
    });
    const symbols = [
      ...new Set(
        positions.map((p) => {
          const up = p.ticker.toUpperCase();
          return TICKER_ALIASES[up] || up;
        }),
      ),
    ];
    return apiSuccess(symbols);
  } catch {
    return apiError("Failed to load symbols", 500);
  }
}
