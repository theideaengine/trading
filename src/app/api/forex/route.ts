import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getRate, getAllRates } from "@/lib/services/forex";
import { isMinorUnit } from "@/lib/services/fxUnits";

const CCY = /^[A-Za-z]{3}$/;
/** Upper-case ISO codes, but keep minor units ("GBp" = pence) as sent. */
const normalize = (c: string) => (isMinorUnit(c) ? c : c.toUpperCase());

export async function GET(request: NextRequest) {
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const { searchParams } = new URL(request.url);
    const rawFrom = searchParams.get("from")?.trim();
    const rawTo = searchParams.get("to")?.trim();

    // If specific pair requested
    if (rawFrom || rawTo) {
      if (!rawFrom || !rawTo || !CCY.test(rawFrom) || !CCY.test(rawTo)) {
        return apiError("from and to must both be 3-letter currency codes", 400);
      }
      const from = normalize(rawFrom);
      const to = normalize(rawTo);
      const rate = await getRate(from, to);
      return apiSuccess({
        rates: [{ from, to, rate, fetchedAt: new Date() }],
      });
    }

    // Return all rates
    const rates = await getAllRates();
    return apiSuccess({ rates });
  } catch {
    return apiError("Failed to fetch exchange rates", 500);
  }
}
