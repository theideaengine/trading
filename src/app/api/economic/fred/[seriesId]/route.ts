import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getSeries } from "@/lib/services/economic/fred";
import { routeLogger as logger } from "@/lib/routeLogger";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ seriesId: string }> },
) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const { seriesId } = await params;
    if (!/^[A-Za-z0-9._-]{1,40}$/.test(seriesId)) {
      return apiError("Invalid series id", 400);
    }
    if (!process.env.FRED_API_KEY) {
      // Feature off, not a failure: answer 200 so the browser logs no error; the card shows the message.
      return apiError("FRED series need a free FRED key. Put FRED_API_KEY in the .env file (see the README).", 200, {
        configured: false,
      });
    }
    const series = await getSeries(seriesId);
    if (!series) {
      return apiError(
        "Series not found (or FRED_API_KEY not configured)",
        404,
      );
    }
    return apiSuccess(series);
  } catch (error) {
    logger.error("FRED route error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to fetch FRED series", 500);
  }
}
