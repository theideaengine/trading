import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { updateManualPositionSchema, isSafeId } from "@/lib/validation/schemas";
import { z } from "zod";

// Confirm the position exists and its portfolio belongs to the caller.
async function ownPosition(userId: string, portfolioId: string, posId: string) {
  return prisma.position.findFirst({
    where: { id: posId, portfolioId, portfolio: { userId } },
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; posId: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id, posId } = await params;
    if (!isSafeId(id)) return apiError("Invalid id", 400);
    if (!isSafeId(posId)) return apiError("Invalid posId", 400);
    const data = updateManualPositionSchema.parse(await request.json());

    const existing = await ownPosition(userId, id, posId);
    if (!existing) return apiError("Position not found", 404);

    // Recompute market value from the resulting shares/price unless explicitly
    // supplied, so the row stays internally consistent after an edit.
    const shares = data.shares ?? existing.shares;
    const currentPrice =
      data.currentPrice ?? existing.currentPrice ?? existing.avgCost;
    const marketValue =
      data.marketValue ??
      (data.shares !== undefined || data.currentPrice !== undefined
        ? shares * currentPrice
        : existing.marketValue ?? shares * currentPrice);

    const position = await prisma.position.update({
      where: { id: posId },
      data: {
        ...(data.ticker !== undefined && { ticker: data.ticker }),
        ...(data.shares !== undefined && { shares: data.shares }),
        ...(data.avgCost !== undefined && { avgCost: data.avgCost }),
        ...(data.currency !== undefined && { currency: data.currency }),
        ...(data.currentPrice !== undefined && { currentPrice }),
        ...(data.unrealizedPnl !== undefined && {
          unrealizedPnl: data.unrealizedPnl,
        }),
        marketValue,
        // An edited row is a typed one: its figures are in the row's own currency from here on.
        ...(existing.valueCurrency && {
          valueCurrency: null,
          marketValue: data.marketValue ?? shares * currentPrice,
          unrealizedPnl:
            data.unrealizedPnl === undefined || data.unrealizedPnl === existing.unrealizedPnl
              ? null
              : data.unrealizedPnl,
        }),
      },
    });
    return apiSuccess(position);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    // Ticker rename colliding with an existing position in the same portfolio
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      return apiError(
        "That ticker already exists in this portfolio - edit that row instead",
        409,
      );
    return apiError("Failed to update position", 500);
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; posId: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id, posId } = await params;

    if (!isSafeId(id)) return apiError("Invalid id", 400);
    if (!isSafeId(posId)) return apiError("Invalid posId", 400);
    const existing = await ownPosition(userId, id, posId);
    if (!existing) return apiError("Position not found", 404);

    await prisma.position.delete({ where: { id: posId } });
    return apiSuccess({ deleted: posId });
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    return apiError("Failed to delete position", 500);
  }
}
