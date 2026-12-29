import { NextRequest } from "next/server";
import { getQuote, getKeyStats } from "@/lib/services/yahooFinance";
import { getProfile, getRatios, getDCFValue } from "@/lib/services/fmp";
import { apiSuccess, apiError } from "@/lib/api-response";
import { verifyAuth } from "@/lib/auth";
import { tickerParamSchema } from "@/lib/validation/schemas";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ ticker: string }> },
) {
  // Session check (not just the JWT): a logged-out token must not keep reading market data.
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  const { ticker } = await params;
  const parsedTicker = tickerParamSchema.safeParse(ticker);
  if (!parsedTicker.success) return apiError("Invalid ticker", 400);
  const upper = parsedTicker.data.toUpperCase();

  // Short interest is FINRA data (US listings only) — skip suffixed / index / FX symbols.
  const usListed = /^[A-Z]{1,5}$/.test(upper);
  const [quote, profile, ratios, dcf, keyStats] = await Promise.all([
    getQuote(upper),
    getProfile(upper),
    getRatios(upper, 1),
    getDCFValue(upper),
    getKeyStats(upper),
  ]);

  if (!quote) return apiError("Stock not found", 404);

  return apiSuccess({
    quote,
    profile,
    // The provider's ratio list has no return on equity: it is Yahoo's, as on the compare page.
    ratios: ratios[0] ? { ...ratios[0], returnOnEquity: ratios[0].returnOnEquity ?? keyStats?.returnOnEquity ?? null } : null,
    dcfValue: dcf,
    shortInterest: usListed ? (keyStats?.shortInterest ?? null) : null,
  });
}
