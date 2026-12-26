import { NextRequest } from "next/server";
import {
  getIncomeStatement,
  getBalanceSheet,
  getCashFlow,
} from "@/lib/services/fmp";
import { apiSuccess, apiError } from "@/lib/api-response";
import { verifyAuth } from "@/lib/auth";
import { tickerParamSchema } from "@/lib/validation/schemas";

const NO_FMP_KEY =
  "Financial statements need a free Financial Modeling Prep key. Put FMP_API_KEY in the .env file (see the README).";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ ticker: string }> },
) {
  // Session check (not just the JWT): a logged-out token must not keep reading market data.
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  const { ticker } = await params;
  const parsedTicker = tickerParamSchema.safeParse(ticker);
  if (!parsedTicker.success) return apiError("Invalid ticker", 400);
  const upper = parsedTicker.data.toUpperCase();

  if (!process.env.FMP_API_KEY) {
    // Feature off, not a failure: answer 200 so the browser logs no error; the page shows the message.
    return apiError(NO_FMP_KEY, 200, { configured: false });
  }

  const [income, balance, cashFlow] = await Promise.all([
    getIncomeStatement(upper),
    getBalanceSheet(upper),
    getCashFlow(upper),
  ]);

  if (!income.length && !balance.length) {
    return apiError("Financial data not available", 404);
  }

  return apiSuccess({ income, balance, cashFlow });
}
