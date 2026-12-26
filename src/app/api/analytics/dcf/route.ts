import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { dcfSchema } from "@/lib/validation/schemas";
import { getCached, setCache, TTL } from "@/lib/services/cache";
import { computeDcf } from "@/lib/services/analytics/dcf";
import { routeLogger as logger } from "@/lib/routeLogger";

// POST { ticker, growthRate?, terminalGrowth?, discountRate?, projectionYears? }
export async function POST(request: NextRequest) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const { ticker, ...overrides } = dcfSchema.parse(body);
    const hasOverrides = Object.values(overrides).some((v) => v !== undefined);

    // Cache only the default-assumptions valuation (24h). Custom assumptions
    // bypass the cache so users can tweak freely.
    const cacheKey = `analytics:dcf:${ticker.toUpperCase()}`;
    if (!hasOverrides) {
      const cached = await getCached(cacheKey);
      if (cached) return apiSuccess(cached);
    }

    const result = await computeDcf(ticker, overrides);

    if (!hasOverrides && !result.error) {
      await setCache(cacheKey, result, TTL.FUNDAMENTALS);
    }
    return apiSuccess(result);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    logger.error("DCF error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to compute DCF", 500);
  }
}
