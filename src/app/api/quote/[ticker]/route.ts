import { NextRequest } from "next/server";
import { getQuote } from "@/lib/services/yahooFinance";
import { apiSuccess, apiError } from "@/lib/api-response";
import { verifyAuth } from "@/lib/auth";
import { tickerParamSchema } from "@/lib/validation/schemas";

/** GET /api/quote/[ticker] — lightweight live quote (just the Yahoo quote),
 * for the Charts page header etc. This is the app's source-of-truth price and
 * tracks the broker far more closely than the free embedded TradingView feed,
 * which can be ~15 min delayed. */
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
  const q = await getQuote(parsedTicker.data.toUpperCase());
  if (!q) return apiError("Quote not found", 404);
  return apiSuccess(q);
}
