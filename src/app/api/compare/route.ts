import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getQuote, getKeyStats } from "@/lib/services/yahooFinance";
import { getProfile, getRatios, hasFmpKey } from "@/lib/services/fmp";
import { routeLogger as logger } from "@/lib/routeLogger";
import { verifyAuth } from "@/lib/auth";
import { tickerParamSchema } from "@/lib/validation/schemas";

export async function GET(request: NextRequest) {
  // Session check (not just the JWT): a logged-out token must not keep reading market data.
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const tickersParam = request.nextUrl.searchParams.get("tickers");
    if (!tickersParam) return apiError("tickers parameter required", 400);

    const tickers = tickersParam
      .split(",")
      .map((t) => t.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 3);

    if (!tickers.every((t) => tickerParamSchema.safeParse(t).success)) {
      return apiError("Invalid ticker", 400);
    }
    if (tickers.length < 2) return apiError("At least 2 tickers required", 400);

    // Parallel fetch per ticker. FMP's stable /ratios still has the margins but
    // dropped P/B and ROE → fill those from Yahoo (free).
    const results = await Promise.all(
      tickers.map(async (ticker) => {
        const [quote, profile, ratios, keyStats] = await Promise.all([
          getQuote(ticker),
          getProfile(ticker),
          getRatios(ticker, 1),
          getKeyStats(ticker),
        ]);
        const base = ratios[0] || null;
        const merged =
          base || keyStats
            ? {
                ...(base ?? {}),
                pbRatio: base?.pbRatio ?? keyStats?.priceToBook ?? null,
                returnOnEquity:
                  base?.returnOnEquity ?? keyStats?.returnOnEquity ?? null,
              }
            : null;
        return { ticker, quote, profile, ratios: merged };
      }),
    );

    return apiSuccess(results, 200, { needsKey: !hasFmpKey() });
  } catch (error) {
    logger.error("Compare error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Compare failed", 500);
  }
}
