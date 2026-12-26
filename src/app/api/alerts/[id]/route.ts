import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { updateAlertSchema, isSafeId } from "@/lib/validation/schemas";
import { z } from "zod";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;
    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const body = await request.json();
    const data = updateAlertSchema.parse(body);

    // Verify ownership
    const existing = await prisma.alert.findFirst({
      where: { id, userId },
    });
    if (!existing) return apiError("Alert not found", 404);

    // If reactivating, reset triggered state
    const updateData: Record<string, unknown> = { ...data };
    if (data.isActive === true && existing.triggered) {
      updateData.triggered = false;
      updateData.triggeredAt = null;
    }

    const alert = await prisma.alert.update({
      where: { id },
      data: updateData,
    });

    return apiSuccess(alert);
  } catch (error) {
    if (error instanceof z.ZodError)
      return apiError(error.issues[0].message, 400);
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    return apiError("Failed to update alert", 500);
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { userId } = await verifyAuth();
    const { id } = await params;

    if (!isSafeId(id)) return apiError("Invalid id", 400);
    const alert = await prisma.alert.findFirst({
      where: { id, userId },
    });
    if (!alert) return apiError("Alert not found", 404);

    await prisma.alert.delete({ where: { id } });
    return apiSuccess({ deleted: true });
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized")
      return apiError("Unauthorized", 401);
    return apiError("Failed to delete alert", 500);
  }
}
