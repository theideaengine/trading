import { NextRequest } from "next/server";
import { isSafeId } from "@/lib/validation/schemas";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { z } from "zod";

const targetAllocationsSchema = z
  .record(z.string(), z.number().min(0).max(100))
  .refine(
    (obj) => {
      const total = Object.values(obj).reduce((sum, v) => sum + v, 0);
      return total <= 100;
    },
    {
      message: "Target allocations must sum to 100% or less (remainder = cash)",
    },
  );

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;

    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const portfolio = await prisma.portfolio.findFirst({
      where: { id, userId },
      select: { targetAllocations: true },
    });

    if (!portfolio) return apiError("Portfolio not found", 404);

    return apiSuccess(portfolio.targetAllocations ?? {});
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    return apiError("Failed to fetch target allocations", 500);
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;
    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const body = await request.json();

    const targets = targetAllocationsSchema.parse(body);

    const existing = await prisma.portfolio.findFirst({
      where: { id, userId },
    });
    if (!existing) return apiError("Portfolio not found", 404);

    const portfolio = await prisma.portfolio.update({
      where: { id },
      data: { targetAllocations: targets },
      select: { id: true, targetAllocations: true },
    });

    return apiSuccess(portfolio.targetAllocations);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    return apiError("Failed to save target allocations", 500);
  }
}
