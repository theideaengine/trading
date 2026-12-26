import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { verifyAuth } from "@/lib/auth";
import { tickerParamSchema } from "@/lib/validation/schemas";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { getInsiders } from "@/lib/services/secForm4";
import { routeLogger as logger } from "@/lib/routeLogger";

/** GET /api/stocks/[ticker]/insiders — Form 4 insider transactions from SEC
 * EDGAR (last ≤ 40 filings) + the 90-day net of open-market buys/sales.
 * Non-US / unknown tickers → {available:false, reason}.
 * `?refresh=1` drops the 12 h cache entry and re-reads EDGAR (up to 81 SEC
 * calls) — the Ownership tab's Retry after a deadline-capped partial read. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ ticker: string }> },
) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const { ticker } = await params;
  const parsed = tickerParamSchema.safeParse(ticker);
  if (!parsed.success) return apiError("Invalid ticker", 400);

  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  const refresh = request.nextUrl.searchParams.get("refresh") === "1";
  try {
    return apiSuccess(await getInsiders(parsed.data.toUpperCase(), { refresh }));
  } catch (err) {
    logger.warn("Insiders fetch failed", {
      ticker: parsed.data,
      refresh,
      error: err instanceof Error ? err.message : String(err),
    });
    return apiSuccess({ available: false, reason: "SEC EDGAR did not answer — try again later" });
  }
}
