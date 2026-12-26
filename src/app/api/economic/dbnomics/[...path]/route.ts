import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getSeries } from "@/lib/services/economic/dbnomics";
import { routeLogger as logger } from "@/lib/routeLogger";

// GET /api/economic/dbnomics/{provider}/{dataset}/{seriesCode}
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const { path } = await params;
    if (!Array.isArray(path) || path.length !== 3) {
      return apiError(
        "Path must be {provider}/{dataset}/{seriesCode}",
        400,
      );
    }
    const [provider, dataset, seriesCode] = path;
    // Dots are allowed inside a code, but a segment of only dots ("." or "..") is refused.
    const valid = (s: string) => /^[A-Za-z0-9._:-]{1,60}$/.test(s) && !/^\.+$/.test(s);
    if (!valid(provider) || !valid(dataset) || !valid(seriesCode)) {
      return apiError("Invalid path segment", 400);
    }
    const series = await getSeries(provider, dataset, seriesCode);
    if (!series) return apiError("Series not found", 404);
    return apiSuccess(series);
  } catch (error) {
    logger.error("DBnomics route error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to fetch DBnomics series", 500);
  }
}
