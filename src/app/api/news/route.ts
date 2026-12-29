import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getNews } from "@/lib/services/yahooFinance";
import { routeLogger as logger } from "@/lib/routeLogger";
import { tickerParamSchema } from "@/lib/validation/schemas";

export async function GET(request: NextRequest) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  const raw = request.nextUrl.searchParams.get("ticker");
  if (!raw) {
    return apiError("ticker query parameter is required", 400);
  }
  const parsed = tickerParamSchema.safeParse(raw);
  if (!parsed.success) return apiError("Invalid ticker", 400);
  const ticker = parsed.data;

  try {
    const news = await getNews(ticker.toUpperCase());
    return apiSuccess(news);
  } catch (error) {
    logger.error("News fetch failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to load news", 500);
  }
}
