import { NextRequest } from "next/server";
import { isSafeId } from "@/lib/validation/schemas";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;

    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const watchlist = await prisma.watchlist.findFirst({
      where: { id, userId },
    });
    if (!watchlist) return apiError("Watchlist not found", 404);

    await prisma.watchlist.delete({ where: { id } });
    return apiSuccess({ deleted: true });
  } catch {
    return apiError("Failed to delete watchlist", 500);
  }
}
