import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { riskMetricsSchema } from "@/lib/validation/schemas";
import { getCached, setCache, TTL } from "@/lib/services/cache";
import { buildReturnsMatrix, periodsPerYear } from "@/lib/services/analytics/returns";
import { computeRiskMetrics } from "@/lib/services/analytics/riskMetrics";
import { routeLogger as logger } from "@/lib/routeLogger";

// POST { tickers: string[], period?, riskFree? } -> per-ticker risk metrics
export async function POST(request: NextRequest) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const { tickers, period, riskFree } = riskMetricsSchema.parse(body);
    const upper = tickers.map((t) => t.toUpperCase());

    const cacheKey = `analytics:risk:${upper.join(",")}:${period}:${riskFree}`;
    const cached = await getCached(cacheKey);
    if (cached) return apiSuccess(cached);

    const matrix = await buildReturnsMatrix(upper, period);
    const results: Record<string, ReturnType<typeof computeRiskMetrics>> = {};
    matrix.tickers.forEach((t, i) => {
      const series = matrix.returns[i];
      if (series.length > 1) {
        results[t] = computeRiskMetrics(series, riskFree, periodsPerYear(matrix.tickers));
      }
    });

    const payload = { tickers: upper, period, riskFree, metrics: results };
    await setCache(cacheKey, payload, TTL.ANALYTICS);
    return apiSuccess(payload);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    logger.error("Risk metrics error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to compute risk metrics", 500);
  }
}
