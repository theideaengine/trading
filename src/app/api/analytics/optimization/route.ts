import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { optimizationSchema } from "@/lib/validation/schemas";
import { getCached, setCache, TTL } from "@/lib/services/cache";
import { buildReturnsMatrix, periodsPerYear } from "@/lib/services/analytics/returns";
import { optimizePortfolio } from "@/lib/services/analytics/optimization";
import { routeLogger as logger } from "@/lib/routeLogger";

// POST { tickers: string[] (>=2), period?, riskFree? } -> optimal portfolios + frontier
export async function POST(request: NextRequest) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const { tickers, period, riskFree } = optimizationSchema.parse(body);
    const upper = tickers.map((t) => t.toUpperCase());

    const cacheKey = `analytics:opt:${upper.join(",")}:${period}:${riskFree}`;
    const cached = await getCached(cacheKey);
    if (cached) return apiSuccess(cached);

    const matrix = await buildReturnsMatrix(upper, period);

    // Need every ticker to have aligned return data.
    const usable = matrix.returns.every((r) => r.length > 1);
    if (!usable || matrix.dates.length < 2) {
      return apiError(
        "Insufficient aligned price history for these tickers",
        422,
      );
    }

    const result = optimizePortfolio(matrix.tickers, matrix.returns, riskFree, 50, periodsPerYear(matrix.tickers));
    await setCache(cacheKey, result, TTL.ANALYTICS);
    return apiSuccess(result);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    logger.error("Optimization error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to optimize portfolio", 500);
  }
}
