import { NextRequest } from "next/server";
import { getQuote } from "@/lib/services/yahooFinance";
import { apiSuccess, apiError } from "@/lib/api-response";
import { verifyAuth } from "@/lib/auth";
import { tickerParamSchema } from "@/lib/validation/schemas";

/** GET /api/quote?symbols=AMD,NVDA,^NDX - batch live quotes for the ticker
 * strip. One call per poll instead of N. Unresolved symbols are silently
 * dropped (free-text CFD labels, dead tickers). Same Yahoo source/cache as the
 * single-quote route. */
export async function GET(request: NextRequest) {
  // Session check (not just the JWT): a logged-out token must not keep reading market data.
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  const raw = request.nextUrl.searchParams.get("symbols") || "";
  const symbols = [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter((s) => tickerParamSchema.safeParse(s).success),
    ),
  ].slice(0, 30);

  if (symbols.length === 0) return apiError("No symbols provided", 400);

  try {
    const quotes = await Promise.all(symbols.map((s) => getQuote(s)));
    return apiSuccess(quotes.filter((q) => q !== null));
  } catch {
    return apiError("Quote lookup failed", 502);
  }
}
