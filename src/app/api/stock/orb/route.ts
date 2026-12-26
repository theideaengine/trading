import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { resolveScanTickers } from "@/lib/services/scanUtils";
import { scanStockORB } from "@/lib/services/stockOrb";
import { routeLogger as logger } from "@/lib/routeLogger";

/* GET /api/stock/orb?source=watchlist|portfolio|market|all
 * Stock opening-range-breakout + intraday RVOL scan. Defaults to the user's
 * watchlist (the names they care about); falls back to the curated liquid
 * universe when no watchlist/portfolio is set, so the page is never empty.
 * Free Yahoo intraday (~15-min delayed). Research only. */
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const source = request.nextUrl.searchParams.get("source") || "watchlist";

  try {
    let tickers = await resolveScanTickers(userId, source);
    if (tickers.length === 0) {
      tickers = await resolveScanTickers(userId, "market");
    }
    const scan = await scanStockORB(tickers);
    return apiSuccess(scan);
  } catch (err) {
    logger.error("Stock ORB failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Failed to scan stock ORB", 500);
  }
}
