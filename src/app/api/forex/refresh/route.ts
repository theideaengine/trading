import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { refreshRates } from "@/lib/services/forex";
import { ONE_AUTH_METHOD, verifyCronSecret } from "@/lib/cronAuth";

/**
 * POST /api/forex/refresh
 * Refresh all FX rates. Auth: valid user session, OR x-cron-secret validated
 * fail-closed (timing-safe match against CRON_SECRET; 503 when unset).
 * Both at once → 409 (ONE_AUTH_METHOD).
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
    const rates = await refreshRates();
    return apiSuccess({ refreshed: rates.length, rates });
  } catch {
    return apiError("Failed to refresh exchange rates", 500);
  }
}
