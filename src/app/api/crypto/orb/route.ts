import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { scanCryptoORB } from "@/lib/services/cryptoScan";
import { routeLogger as logger } from "@/lib/routeLogger";

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  const rl = await standardRateLimit(request, userId);
  if (!rl.success) return rateLimitResponse(rl);

  const raw = Number(request.nextUrl.searchParams.get("limit") ?? 30);
  const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, 5), 100) : 30;

  try {
    const result = await scanCryptoORB(limit);
    return apiSuccess(result);
  } catch (error) {
    logger.error("Crypto ORB scan failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to run ORB scan", 500);
  }
}
