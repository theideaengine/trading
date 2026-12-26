import { NextRequest } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { verifyAuth } from "@/lib/auth";
import { tickerParamSchema } from "@/lib/validation/schemas";
import { getHolders } from "@/lib/services/yahooFinance";

/** GET /api/stocks/[ticker]/holders — institutional holders + ownership
 * breakdown. Yahoo compiles them from 13F filings (EDGAR has no per-issuer
 * 13F JSON); the source is labelled. No data → {available:false, reason}. */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ ticker: string }> },
) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  const { ticker } = await params;
  const parsed = tickerParamSchema.safeParse(ticker);
  if (!parsed.success) return apiError("Invalid ticker", 400);

  const data = await getHolders(parsed.data.toUpperCase());
  if (!data) return apiSuccess({ available: false, reason: "No holder data for this ticker" });
  return apiSuccess({ available: true, ...data });
}
