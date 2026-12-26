import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getNews } from "@/lib/services/yahooFinance";
import { routeLogger as logger } from "@/lib/routeLogger";

export async function GET(request: NextRequest) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  const ticker = request.nextUrl.searchParams.get("ticker");
  if (!ticker) {
    return apiError("ticker query parameter is required", 400);
  }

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
