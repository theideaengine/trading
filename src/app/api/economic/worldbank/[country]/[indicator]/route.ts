import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getIndicator } from "@/lib/services/economic/worldBank";
import { routeLogger as logger } from "@/lib/routeLogger";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ country: string; indicator: string }> },
) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const { country, indicator } = await params;
    if (
      !/^[A-Za-z]{2,3}$/.test(country) ||
      !/^[A-Za-z0-9._-]{1,40}$/.test(indicator)
    ) {
      return apiError("Invalid country or indicator", 400);
    }
    const series = await getIndicator(country, indicator);
    if (!series) return apiError("Indicator not found", 404);
    return apiSuccess(series);
  } catch (error) {
    logger.error("World Bank route error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to fetch World Bank indicator", 500);
  }
}
