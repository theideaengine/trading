import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import {
  getCryptoTicker,
  getCryptoDepth,
  getCryptoRecentTrades,
  getCryptoBars,
} from "@/lib/services/crypto";
import { routeLogger as logger } from "@/lib/routeLogger";

const symbolSchema = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[A-Za-z0-9]+$/, "Invalid symbol");

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  const parsed = symbolSchema.safeParse(
    request.nextUrl.searchParams.get("symbol") ?? "BTC",
  );
  if (!parsed.success) return apiError("Invalid symbol", 400);
  const symbol = parsed.data.toUpperCase();

  try {
    const [ticker, depth, trades, bars] = await Promise.all([
      getCryptoTicker(symbol),
      getCryptoDepth(symbol, 20),
      getCryptoRecentTrades(symbol, 40),
      getCryptoBars(symbol, "1m", 120),
    ]);
    if (!ticker) return apiError(`No crypto market for ${symbol}`, 404);
    return apiSuccess({ symbol, ticker, depth, trades, bars });
  } catch (error) {
    logger.error("Crypto desk failed", {
      symbol,
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to load crypto desk", 500);
  }
}
