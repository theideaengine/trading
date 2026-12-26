import { getScreenerUniverse } from "@/lib/services/screenerData";
import { apiSuccess, apiError } from "@/lib/api-response";
import { routeLogger as logger } from "@/lib/routeLogger";
import { verifyAuth } from "@/lib/auth";

/** GET /api/screener — the curated liquid universe with fundamentals (free,
 * Yahoo-backed). Filtering + sorting happen client-side over this ~100-row set.
 * Auth: JWT in the proxy + DB-session check here. */
export async function GET() {
  // Session check (not just the JWT): a logged-out token must not keep reading market data.
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const rows = await getScreenerUniverse();
    return apiSuccess(rows);
  } catch (error) {
    logger.error("Screener error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to screen stocks", 500);
  }
}
