import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { scanSignalsSchema } from "@/lib/validation/schemas";
import { getCached, setCache, TTL } from "@/lib/services/cache";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { getHistoricalPrices, getQuote } from "@/lib/services/yahooFinance";
import {
  computeSignal,
  rankSignals,
  classifyWeeklyTrend,
  confluenceOf,
  type Signal,
} from "@/lib/services/signals";
import {
  resolveScanTickers,
  mapLimit,
  CONCURRENCY,
} from "@/lib/services/scanUtils";
import { routeLogger as logger } from "@/lib/routeLogger";

// Need ~200 closes for SMA200; 1y of daily bars (~252) covers it.
const HISTORY_PERIOD = "1y" as const;

interface ScanResult {
  source: string;
  generatedAt: string;
  count: number;
  signals: Signal[];
  skipped: { ticker: string; reason: string }[];
}

const lastScanKey = (userId: string) => `signals:last:${userId}`;

/** GET /api/signals — the user's most recent scan (cached). */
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
    signals: [],
    skipped: [],
  });
}

/** POST /api/signals — scan a ticker set and generate ranked signals. */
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

    const { signals, skipped } = await scanTickers(resolved);

    const result: ScanResult = {
      source,
      generatedAt: new Date().toISOString(),
      count: signals.length,
      signals: rankSignals(signals),
      skipped,
    };

    await setCache(lastScanKey(userId), result, TTL.SIGNALS_LAST);
    return apiSuccess(result);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    logger.error("Signal scan error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to generate signals", 500);
  }
}

/** Fetch history + quote per ticker (bounded concurrency) and compute signals. */
async function scanTickers(tickers: string[]): Promise<{
  signals: Signal[];
  skipped: { ticker: string; reason: string }[];
}> {
  const signals: Signal[] = [];
  const skipped: { ticker: string; reason: string }[] = [];

  await mapLimit(tickers, CONCURRENCY, async (ticker) => {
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

      const highs = history.map((h) => h.high);
      const lows = history.map((h) => h.low);
      const asOf = history[history.length - 1]?.date ?? null;

      const sig = computeSignal({
        ticker,
        name: quote?.name ?? ticker,
        closes,
        highs,
        lows,
        currentPrice: quote?.price && quote.price > 0 ? quote.price : undefined,
        asOf,
      });

      // Higher-timeframe filter: resample daily closes to weekly, classify the
      // weekly trend, and flag whether it agrees with the daily trend.
      const weeklyCloses = resampleWeekly(history);
      sig.currency = quote?.currency;
      sig.weeklyTrend = classifyWeeklyTrend(weeklyCloses);
      sig.confluence = confluenceOf(sig.indicators.trend, sig.weeklyTrend);

      signals.push(sig);
    } catch (error) {
      skipped.push({
        ticker,
        reason: error instanceof Error ? error.message : "Fetch failed",
      });
    }
  });

  return { signals, skipped };
}

/** Resample daily bars to weekly closes (last close per 7-day bucket). */
function resampleWeekly(history: { date: string; close: number }[]): number[] {
  const out: number[] = [];
  let curKey = -1;
  let curClose = 0;
  for (const bar of history) {
    if (!bar.close || bar.close <= 0) continue;
    const key = Math.floor(new Date(bar.date).getTime() / (7 * 86_400_000));
    if (curKey === -1) curKey = key;
    if (key !== curKey) {
      out.push(curClose);
      curKey = key;
    }
    curClose = bar.close;
  }
  if (curClose > 0) out.push(curClose);
  return out;
}
