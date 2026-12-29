import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { getHistoricalPrices, getQuote } from "@/lib/services/yahooFinance";
import { runBacktest, type StrategyId } from "@/lib/services/backtest";
import { periodsPerYear } from "@/lib/services/analytics/returns";
import { getCached, setCache, TTL } from "@/lib/services/cache";
import { routeLogger as logger } from "@/lib/routeLogger";

const schema = z.object({
  ticker: z
    .string()
    .trim()
    .min(1)
    .max(12)
    .regex(/^[A-Za-z0-9.\-]+$/, "Invalid ticker"),
  strategy: z.enum(["sma_cross", "rsi_reversal", "signal"]),
  period: z.enum(["1y", "2y", "5y"]).default("2y"),
  params: z
    .object({
      fast: z.number().int().min(2).max(100).optional(),
      slow: z.number().int().min(5).max(400).optional(),
      rsiBuy: z.number().min(5).max(50).optional(),
      rsiExit: z.number().min(40).max(95).optional(),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  try {
    const body = await request.json().catch(() => ({}));
    const { ticker, strategy, period, params } = schema.parse(body);
    const sym = ticker.toUpperCase();

    const cacheKey = `bt:${sym}:${strategy}:${period}:${JSON.stringify(params ?? {})}`;
    const cached = await getCached(cacheKey);
    if (cached) return apiSuccess(cached);

    const history = await getHistoricalPrices(sym, period);
    const bars = history
      .filter((h) => h.close > 0)
      .map((h) => ({ date: h.date, close: h.close, high: h.high, low: h.low }));
    if (bars.length < 60)
      return apiError("Not enough price history to backtest", 400);

    const result = runBacktest(bars, strategy as StrategyId, params, periodsPerYear([sym]));
    const payload = { ticker: sym, period, currency: (await getQuote(sym))?.currency, ...result };
    await setCache(cacheKey, payload, TTL.SCREENER); // 1h
    return apiSuccess(payload);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    logger.error("Backtest error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Backtest failed", 500);
  }
}
