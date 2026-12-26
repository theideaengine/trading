import { NextRequest } from "next/server";
import { searchStocks } from "@/lib/services/yahooFinance";
import { apiSuccess, apiError } from "@/lib/api-response";
import { verifyAuth } from "@/lib/auth";

export async function GET(request: NextRequest) {
  // Session check (not just the JWT): a logged-out token must not keep reading market data.
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  const q = request.nextUrl.searchParams.get("q");
  if (!q || q.length < 1) return apiError("Query parameter required", 400);
  if (q.length > 50) return apiError("Query too long", 400);

  const results = await searchStocks(q);
  return apiSuccess(results);
}
