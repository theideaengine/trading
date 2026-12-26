import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { ASSET_CLASSES } from "@/lib/validation/schemas";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { getCatalystFeed } from "@/lib/services/catalysts";
import type { AssetClass } from "@/lib/services/marketData";
import { routeLogger as logger } from "@/lib/routeLogger";

/** GET /api/catalysts?assetClass=stock|crypto|all — market-wide catalyst feed. */
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  const raw = request.nextUrl.searchParams.get("assetClass") || "all";
  const assetClass = (
    (ASSET_CLASSES as readonly string[]).includes(raw) ? raw : "all"
  ) as AssetClass | "all";

  try {
    const feed = await getCatalystFeed(assetClass);
    return apiSuccess(feed);
  } catch (error) {
    logger.error("Catalyst feed error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to build catalyst feed", 500);
  }
}
