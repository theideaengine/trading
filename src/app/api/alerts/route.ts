import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { createAlertSchema } from "@/lib/validation/schemas";
import { z } from "zod";

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const alerts = await prisma.alert.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
    return apiSuccess(alerts);
  } catch {
    return apiError("Failed to fetch alerts", 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { userId } = await verifyAuth();
    const body = await request.json();
    const data = createAlertSchema.parse(body);

    const alert = await prisma.alert.create({
      data: {
        userId,
        ticker: data.ticker,
        condition: data.condition,
        threshold: data.threshold,
        cooldownMinutes: data.cooldownMinutes ?? 60,
        notifyTelegram: data.notifyTelegram ?? true,
        notifyInApp: data.notifyInApp ?? true,
        notes: data.notes,
      },
    });

    return apiSuccess(alert, 201);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    return apiError("Failed to create alert", 500);
  }
}
