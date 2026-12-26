import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { ONE_AUTH_METHOD, verifyCronSecret } from "@/lib/cronAuth";
import { takeSnapshots } from "@/lib/services/portfolioSnapshot";
import { routeLogger as logger } from "@/lib/routeLogger";

/**
 * POST /api/performance/snapshot
 * Auth: valid user session (snapshots that user's portfolios), OR
 * x-cron-secret validated fail-closed (snapshots ALL portfolios; timing-safe
 * match against CRON_SECRET; 503 when unset). Both at once → 409 (ONE_AUTH_METHOD).
 *
 * The snapshot itself (in each owner's base currency, same valuation rules as /api/portfolio/live) lives in
 * `lib/services/portfolioSnapshot.ts`, shared with the dashboard's refresh-on-open.
 */
export async function POST(request: NextRequest) {
  let userId: string | null = null;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    // No valid session — fall through to cron auth.
    const cron = verifyCronSecret(request.headers.get("x-cron-secret"));
    if (!cron.ok) return apiError(cron.error, cron.status);
  }
  if (userId && request.headers.get("x-cron-secret")) return apiError(ONE_AUTH_METHOD, 409);

  try {
    const result = await takeSnapshots(userId);
    if (!result) return apiError("No portfolios found", 404);
    return apiSuccess(result);
  } catch (error) {
    logger.error("Snapshot creation error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to create snapshot", 500);
  }
}
