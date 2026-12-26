import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { watchlistItemSchema, isSafeId } from "@/lib/validation/schemas";
import { z } from "zod";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;
    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const body = await request.json();
    const { ticker, notes, targetPrice } = watchlistItemSchema.parse(body);

    const watchlist = await prisma.watchlist.findFirst({
      where: { id, userId },
    });
    if (!watchlist) return apiError("Watchlist not found", 404);

    const item = await prisma.watchlistItem.create({
      data: {
        watchlistId: id,
        ticker: ticker.toUpperCase(),
        notes,
        targetPrice,
      },
    });

    return apiSuccess(item, 201);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    return apiError("Failed to add item", 500);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;
    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const { itemId } = await request.json();

    if (!itemId || typeof itemId !== "string")
      return apiError("itemId required", 400);

    const watchlist = await prisma.watchlist.findFirst({
      where: { id, userId },
    });
    if (!watchlist) return apiError("Watchlist not found", 404);

    const result = await prisma.watchlistItem.deleteMany({
      where: { id: itemId, watchlistId: id },
    });
    if (result.count === 0) return apiError("Item not found", 404);
    return apiSuccess({ deleted: true });
  } catch {
    return apiError("Failed to remove item", 500);
  }
}
