import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { checkAlerts } from "@/lib/services/alertCheck";
import { ONE_AUTH_METHOD, verifyCronSecret } from "@/lib/cronAuth";
import { routeLogger as logger } from "@/lib/routeLogger";

/**
 * POST /api/alerts/check
 * Cron endpoint to check all active alerts against current prices.
 * Auth: valid user session, OR x-cron-secret validated fail-closed
 * (timing-safe match against CRON_SECRET; 503 when CRON_SECRET is unset).
 * Both at once → 409 (ONE_AUTH_METHOD). The check itself lives in
 * `lib/services/alertCheck.ts` (shared with the dashboard's refresh-on-open).
 */
export async function POST(request: NextRequest) {
  let sessionUser = false;
  try {
    const { verifyAuth } = await import("@/lib/auth");
    await verifyAuth();
    sessionUser = true;
  } catch {
    // No valid session — fall through to cron auth.
  }
  if (!sessionUser) {
    const cron = verifyCronSecret(request.headers.get("x-cron-secret"));
    if (!cron.ok) return apiError(cron.error, cron.status);
  } else if (request.headers.get("x-cron-secret")) {
    return apiError(ONE_AUTH_METHOD, 409);
  }

  try {
    return apiSuccess(await checkAlerts());
  } catch (error) {
    logger.error("Alert check failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Alert check failed", 500);
  }
}
