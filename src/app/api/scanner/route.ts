import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { scanRequestSchema } from "@/lib/validation/schemas";
import { getCached, setCache, TTL } from "@/lib/services/cache";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { runScan, type ScanOutput } from "@/lib/services/scanner";
import { routeLogger as logger } from "@/lib/routeLogger";

const lastScanKey = (userId: string) => `scanner:last:${userId}`;

/** GET /api/scanner — the user's most recent scan (cached). */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const cached = await getCached<ScanOutput>(lastScanKey(userId));
  if (cached) return apiSuccess(cached);
  return apiSuccess({
    assetClass: "stock",
    screen: "top_gainers",
    generatedAt: null,
    universeSize: 0,
    count: 0,
    hits: [],
  });
}

/** POST /api/scanner — run a momentum scan (stocks + crypto, full market). */
export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  try {
    const body = await request.json().catch(() => ({}));
    const config = scanRequestSchema.parse(body);

    const result = await runScan(config);

    await setCache(lastScanKey(userId), result, TTL.SCANNER_LAST);
    return apiSuccess(result);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    logger.error("Scanner error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to run scan", 500);
  }
}
