import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { getExposure } from "@/lib/services/risk/service";
import { routeLogger as logger } from "@/lib/routeLogger";

const query = z.object({ book: z.enum(["actual"]).default("actual") });

/** GET /api/risk/exposure?book=actual — issuer look-through, theme × sleeve, currency by underlying.
 * Answers `{ pending: true, … }` (HTTP 202) while prices are being backfilled. */
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  const parsed = query.safeParse({ book: request.nextUrl.searchParams.get("book") ?? undefined });
  if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);

  try {
    const res = await getExposure(userId, parsed.data.book);
    if (!res.ready) return apiSuccess(res.pending, 202);
    return apiSuccess({ pending: false, exposure: res.exposure, data: res.data, refresh: res.refresh });
  } catch (error) {
    logger.error("Exposure view error", { error: error instanceof Error ? error.message : String(error) });
    return apiError("Failed to compute the exposure view", 500);
  }
}
