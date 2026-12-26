import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { aiScoreSchema } from "@/lib/validation/schemas";
import { aiChatRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { scoreAsset } from "@/lib/services/aiScoring";
import { routeLogger as logger } from "@/lib/routeLogger";

/** POST /api/ai/score — bull/bear/adjudicator debate score for one asset. */
export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  // AI calls are expensive + slow — tighter limit than standard.
  const limit = await aiChatRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  try {
    const body = await request.json().catch(() => ({}));
    const input = aiScoreSchema.parse(body);

    const result = await scoreAsset({
      symbol: input.symbol.toUpperCase(),
      assetClass: input.assetClass,
      name: input.name,
      price: input.price,
      changePercent: input.changePercent,
      rvol: input.rvol ?? null,
    });

    return apiSuccess(result);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    logger.error("AI score error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to score asset", 500);
  }
}
