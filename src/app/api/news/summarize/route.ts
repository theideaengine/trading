import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { aiChatRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { apiSuccess, apiError } from "@/lib/api-response";
import { summarize, SUMMARY_PROVIDERS } from "@/lib/services/newsSummary";
import { routeLogger as logger } from "@/lib/routeLogger";

/* POST /api/news/summarize — OPT-IN AI read of one headline. Provider is
 * explicit ("ai" | "finbert") so the two can be compared directly. Rate-limited
 * per user. */

const schema = z.object({
  headline: z.string().min(3).max(500),
  symbol: z.string().max(12).nullable().optional(),
  provider: z.enum(SUMMARY_PROVIDERS),
});

export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const limit = await aiChatRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  let body: z.infer<typeof schema>;
  try {
    body = schema.parse(await request.json());
  } catch {
    return apiError("Invalid summary payload", 400);
  }

  try {
    const result = await summarize(
      body.provider,
      body.headline,
      body.symbol ?? null,
    );
    return apiSuccess(result);
  } catch (err) {
    logger.error("News summarize failed", {
      provider: body.provider,
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Summary failed", 500);
  }
}
