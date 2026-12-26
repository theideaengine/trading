import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { updatePortfolioSchema, isSafeId } from "@/lib/validation/schemas";
import { z } from "zod";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;
    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const data = updatePortfolioSchema.parse(await request.json());

    // Verify ownership
    const existing = await prisma.portfolio.findFirst({
      where: { id, userId },
    });
    if (!existing) return apiError("Portfolio not found", 404);

    const portfolio = await prisma.portfolio.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.baseCurrency !== undefined && {
          baseCurrency: data.baseCurrency,
        }),
        ...(data.accountCurrency !== undefined && {
          accountCurrency: data.accountCurrency,
        }),
        ...(data.cash !== undefined && { cash: data.cash }),
        ...(data.accountValue !== undefined && {
          accountValue: data.accountValue,
        }),
        ...(data.marginUsed !== undefined && { marginUsed: data.marginUsed }),
        ...(data.healthPct !== undefined && { healthPct: data.healthPct }),
        ...(data.netDeposits !== undefined && { netDeposits: data.netDeposits }),
        ...(data.interestPaid !== undefined && { interestPaid: data.interestPaid }),
      },
    });

    return apiSuccess(portfolio);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    return apiError("Failed to update portfolio", 500);
  }
}

// Delete a portfolio and everything under it (positions, trades, …) via the
// schema's onDelete: Cascade.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;

    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const existing = await prisma.portfolio.findFirst({
      where: { id, userId },
    });
    if (!existing) return apiError("Portfolio not found", 404);

    await prisma.portfolio.delete({ where: { id } });
    return apiSuccess({ deleted: id });
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    return apiError("Failed to delete portfolio", 500);
  }
}
