import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { manualPositionSchema, isSafeId } from "@/lib/validation/schemas";
import { z } from "zod";

// Add a manually-entered position to a portfolio the caller owns.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;
    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const data = manualPositionSchema.parse(await request.json());

    const portfolio = await prisma.portfolio.findFirst({
      where: { id, userId },
    });
    if (!portfolio) return apiError("Portfolio not found", 404);

    const currentPrice = data.currentPrice ?? data.avgCost ?? 0;
    const avgCost = data.avgCost ?? currentPrice;
    const marketValue = data.marketValue ?? data.shares * currentPrice;

    try {
      const position = await prisma.position.create({
        data: {
          portfolioId: id,
          ticker: data.ticker,
          shares: data.shares,
          avgCost,
          currency: data.currency,
          currentPrice,
          marketValue,
          unrealizedPnl: data.unrealizedPnl ?? null,
        },
      });
      return apiSuccess(position, 201);
    } catch (e) {
      // @@unique([portfolioId, ticker]) collision — match on the Prisma error
      // code, not the message text (which changes across Prisma versions).
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2002"
      )
        return apiError(
          `"${data.ticker}" already exists in this portfolio - edit it instead`,
          409,
        );
      throw e;
    }
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    return apiError("Failed to add position", 500);
  }
}
