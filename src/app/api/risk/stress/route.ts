import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { getStress } from "@/lib/services/risk/service";
import { routeLogger as logger } from "@/lib/routeLogger";

const query = z.object({
  book: z.enum(["actual"]).default("actual"),
  basis: z.enum(["own", "proxy"]).default("own"),
});

/** GET /api/risk/stress?book=actual&basis=own|proxy — historical replays,
 * your hypothetical scenarios and the USD −10% row. 202 while backfilling. */
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  const sp = request.nextUrl.searchParams;
  const parsed = query.safeParse({ book: sp.get("book") ?? undefined, basis: sp.get("basis") ?? undefined });
  if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);

  try {
    const res = await getStress(userId, parsed.data.book, parsed.data.basis);
    if (!res.ready) return apiSuccess(res.pending, 202);
    return apiSuccess({ pending: false, stress: res.stress, data: res.data, refresh: res.refresh });
  } catch (error) {
    logger.error("Stress test error", { error: error instanceof Error ? error.message : String(error) });
    return apiError("Failed to compute the stress test", 500);
  }
}
