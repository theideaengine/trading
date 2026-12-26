import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiError, apiSuccess } from "@/lib/api-response";
import { routeLogger as logger } from "@/lib/routeLogger";
import { baseCurrencySchema } from "@/lib/validation/schemas";
import { changeBaseCurrency, getBaseCurrency, RateUnavailableError } from "@/lib/services/baseCurrency";

/** GET /api/settings: the settings of the signed-in user. */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  return apiSuccess({ baseCurrency: await getBaseCurrency(userId) });
}

/**
 * PUT /api/settings { baseCurrency }: switch the currency of every total. Stored history (daily
 * snapshots, cash flows) is converted at today's rate in the same step; no rate, no change.
 */
export async function PUT(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const body = baseCurrencySchema.safeParse(await request.json());
    if (!body.success) return apiError(body.error.issues[0]?.message ?? "Invalid settings", 400);
    const change = await changeBaseCurrency(userId, body.data.baseCurrency);
    return apiSuccess({ baseCurrency: change.to, previous: change.from, rate: change.rate });
  } catch (err) {
    if (err instanceof RateUnavailableError) return apiError(err.message, 503);
    if (err instanceof SyntaxError) return apiError("Invalid JSON", 400);
    logger.error("Settings update failed", { error: err instanceof Error ? err.message : String(err) });
    return apiError("Failed to save the settings", 500);
  }
}
