import { buildMarketOverview } from "@/lib/services/marketOverview";
import { apiSuccess, apiError } from "@/lib/api-response";
import { routeLogger as logger } from "@/lib/routeLogger";
import { verifyAuth } from "@/lib/auth";

/* Top-down market context — regime (SPY vs 50/200-DMA + VIX), breadth
 * (advancers/decliners), and sector rotation (11 SPDR ETFs ranked by 1-month
 * momentum + RS vs SPY). All free Yahoo data, 60s cached. Research only. */
export async function GET() {
  // Session check (not just the JWT): a logged-out token must not keep reading market data.
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    return apiSuccess(await buildMarketOverview());
  } catch (err) {
    logger.error("Market overview failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Failed to build market overview", 500);
  }
}
