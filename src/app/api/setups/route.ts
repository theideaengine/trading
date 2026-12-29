import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { scanSignalsSchema } from "@/lib/validation/schemas";
import { getCached, setCache, TTL } from "@/lib/services/cache";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { getHistoricalPrices, getQuote } from "@/lib/services/yahooFinance";
import { detectSetups, type Setup } from "@/lib/services/setups";
import {
  resolveScanTickers,
  mapLimit,
  CONCURRENCY,
} from "@/lib/services/scanUtils";
import { routeLogger as logger } from "@/lib/routeLogger";

const HISTORY_PERIOD = "1y" as const;

interface SetupResult {
  ticker: string;
  name: string;
  price: number | null;
  changePercent: number | null;
  asOf: string | null;
  currency?: string;
  setups: Setup[];
}

interface ScanResult {
  source: string;
  generatedAt: string | null;
  count: number; // tickers with >= 1 setup
  results: SetupResult[];
  skipped: { ticker: string; reason: string }[];
}

const lastScanKey = (userId: string) => `setups:last:${userId}`;

/** GET /api/setups — the user's most recent setup scan (cached). */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const cached = await getCached<ScanResult>(lastScanKey(userId));
  if (cached) return apiSuccess(cached);
  return apiSuccess({
    source: "market",
    generatedAt: null,
    count: 0,
    results: [],
    skipped: [],
  });
}

/** POST /api/setups — scan a ticker set and flag named chart setups. */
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
    const { source, tickers } = scanSignalsSchema.parse(body);

    const resolved = await resolveScanTickers(userId, source, tickers);
    if (resolved.length === 0) {
      return apiError(
        source === "custom"
          ? "No valid tickers provided"
          : `No tickers found in your ${source === "all" ? "watchlists or portfolio" : source}`,
        400,
      );
    }

    const results: SetupResult[] = [];
    const skipped: { ticker: string; reason: string }[] = [];

    await mapLimit(resolved, CONCURRENCY, async (ticker) => {
      try {
        const [history, quote] = await Promise.all([
          getHistoricalPrices(ticker, HISTORY_PERIOD),
          getQuote(ticker),
        ]);
        const closes = history.map((h) => h.close).filter((c) => c > 0);
        if (closes.length < 30) {
          skipped.push({ ticker, reason: "Not enough price history" });
          return;
        }
        const setups = detectSetups(
          history.map((h) => h.close),
          history.map((h) => h.high),
          history.map((h) => h.low),
          history.map((h) => h.volume),
        );
        results.push({
          ticker,
          name: quote?.name ?? ticker,
          price: quote?.price ?? closes[closes.length - 1],
          changePercent: quote?.changePercent ?? null,
          asOf: history[history.length - 1]?.date ?? null,
          currency: quote?.currency,
          setups,
        });
      } catch (error) {
        skipped.push({
          ticker,
          reason: error instanceof Error ? error.message : "Fetch failed",
        });
      }
    });

    // Most setups first; tickers with none drop to the bottom.
    results.sort((a, b) => b.setups.length - a.setups.length);

    const result: ScanResult = {
      source,
      generatedAt: new Date().toISOString(),
      count: results.filter((r) => r.setups.length > 0).length,
      results,
      skipped,
    };

    await setCache(lastScanKey(userId), result, TTL.SIGNALS_LAST);
    return apiSuccess(result);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    logger.error("Setup scan error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to scan setups", 500);
  }
}
