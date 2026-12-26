import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { manualPortfolioSchema } from "@/lib/validation/schemas";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { z } from "zod";

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const portfolios = await prisma.portfolio.findMany({
      where: { userId },
      include: {
        positions: { orderBy: { ticker: "asc" } },
        trades: { orderBy: { executedAt: "desc" }, take: 50 },
      },
      orderBy: { updatedAt: "desc" },
    });
    return apiSuccess(portfolios);
  } catch {
    return apiError("Failed to fetch portfolios", 500);
  }
}

// Create an empty manual portfolio (broker="manual"). Positions are added by
// hand and never re-priced from Yahoo — see the live route.
export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const data = manualPortfolioSchema.parse(await request.json());
    const portfolio = await prisma.portfolio.create({
      data: {
        userId,
        name: data.name,
        broker: "manual",
        source: "MANUAL",
        baseCurrency: data.baseCurrency ?? (await getBaseCurrency(userId)),
        accountCurrency: data.accountCurrency ?? null,
        cash: data.cash ?? null,
        accountValue: data.accountValue ?? null,
        marginUsed: data.marginUsed ?? null,
        healthPct: data.healthPct ?? null,
        netDeposits: data.netDeposits ?? null,
        interestPaid: data.interestPaid ?? null,
        importedAt: new Date(),
      },
    });
    return apiSuccess(portfolio, 201);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    return apiError("Failed to create portfolio", 500);
  }
}
