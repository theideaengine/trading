import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getNewsFeed } from "@/lib/services/news";
import { routeLogger as logger } from "@/lib/routeLogger";

/* GET /api/news/feed?assetClass=stock|crypto|all — free, zero-token news feed
 * (breaking/macro RSS + mover catalysts). The assetClass filters ONLY the
 * mover catalysts (breaking news is asset-agnostic). Defaults to "stock".
 * Auth + 5-min cache per asset class. No LLM is called here. */
export async function GET(request: NextRequest) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  const raw = request.nextUrl.searchParams.get("assetClass");
  const assetClass =
    raw === "crypto" || raw === "all" ? raw : "stock"; // default + validate

  try {
    const feed = await getNewsFeed(assetClass);
    return apiSuccess(feed);
  } catch (err) {
    logger.error("News feed failed", {
      assetClass,
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Failed to load news feed", 500);
  }
}
