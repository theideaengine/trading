import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getSeries } from "@/lib/services/economic/imf";
import { routeLogger as logger } from "@/lib/routeLogger";

// GET /api/economic/imf/IFS?key=M.US.PMP_IX
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ dataset: string }> },
) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const { dataset } = await params;
    const key = request.nextUrl.searchParams.get("key");
    if (!/^[A-Za-z0-9_]{1,20}$/.test(dataset)) {
      return apiError("Invalid dataset", 400);
    }
    if (!key || !/^[A-Za-z0-9._-]{1,60}$/.test(key)) {
      return apiError("Missing or invalid 'key' query param", 400);
    }
    const series = await getSeries(dataset, key);
    if (!series) return apiError("Series not found", 404);
    return apiSuccess(series);
  } catch (error) {
    logger.error("IMF route error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to fetch IMF series", 500);
  }
}
