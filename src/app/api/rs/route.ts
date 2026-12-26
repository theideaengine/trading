import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { resolveScanTickers } from "@/lib/services/scanUtils";
import { computeRelativeStrength } from "@/lib/services/relativeStrength";
import { routeLogger as logger } from "@/lib/routeLogger";

/** GET /api/rs?source=market|watchlist|portfolio|all — IBD-style RS ranking
 * over the scanned set (default: the curated market universe). */
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const source = request.nextUrl.searchParams.get("source") || "market";
    const tickers = await resolveScanTickers(userId, source);
    if (tickers.length === 0) {
      return apiError(
        `No tickers found in your ${source === "all" ? "watchlists or portfolio" : source}`,
        400,
      );
    }
    const rows = await computeRelativeStrength(tickers);
    return apiSuccess({ source, generatedAt: new Date().toISOString(), rows });
  } catch (error) {
    logger.error("RS error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to compute relative strength", 500);
  }
}
