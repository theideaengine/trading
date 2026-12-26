import { NextRequest } from "next/server";
import { getHistoricalPrices } from "@/lib/services/yahooFinance";
import { apiSuccess, apiError } from "@/lib/api-response";
import { verifyAuth } from "@/lib/auth";
import { tickerParamSchema } from "@/lib/validation/schemas";

type Period = "1mo" | "3mo" | "6mo" | "1y" | "2y" | "5y";

export async function GET(
  request: NextRequest,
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
  const period = (request.nextUrl.searchParams.get("period") || "1y") as Period;
  const prices = await getHistoricalPrices(parsedTicker.data.toUpperCase(), period);
  return apiSuccess(prices);
}
