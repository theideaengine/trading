import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { watchlistSchema } from "@/lib/validation/schemas";
import { z } from "zod";

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const watchlists = await prisma.watchlist.findMany({
      where: { userId },
      include: { items: { orderBy: { addedAt: "desc" } } },
      orderBy: { updatedAt: "desc" },
    });
    return apiSuccess(watchlists);
  } catch {
    return apiError("Failed to fetch watchlists", 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { userId } = await verifyAuth();
    const body = await request.json();
    const { name } = watchlistSchema.parse(body);

    const watchlist = await prisma.watchlist.create({
      data: { userId, name },
      include: { items: true },
    });

    return apiSuccess(watchlist, 201);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    return apiError("Failed to create watchlist", 500);
  }
}
