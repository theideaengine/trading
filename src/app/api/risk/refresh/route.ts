import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { createRateLimiter, standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { kickRefresh, refreshStatusFor } from "@/lib/services/risk/service";
import { routeLogger as logger } from "@/lib/routeLogger";

/** Starting a backfill hits Yahoo ~60 times — a handful per hour is plenty. */
const refreshLimit = createRateLimiter({ maxRequests: 6, windowMs: 60 * 60 * 1000, keyPrefix: "rl:risk-refresh" });

const body = z.object({ force: z.boolean().optional() });

/** GET /api/risk/refresh — backfill progress + data freshness for your symbols. */
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);
  try {
    return apiSuccess(await refreshStatusFor(userId));
  } catch (error) {
    logger.error("Risk refresh status error", { error: error instanceof Error ? error.message : String(error) });
    return apiError("Failed to read refresh status", 500);
  }
}

/** POST /api/risk/refresh { force? } — start the background backfill (idempotent:
 * symbols refreshed in the last 20 h are skipped unless force). Returns at once. */
export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const limit = await refreshLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit, "Refresh limit reached — try again later.");

  const parsed = body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);
  try {
    const refresh = await kickRefresh(userId, parsed.data.force ?? false);
    return apiSuccess({ refresh }, 202);
  } catch (error) {
    logger.error("Risk refresh start error", { error: error instanceof Error ? error.message : String(error) });
    return apiError("Failed to start the refresh", 500);
  }
}
