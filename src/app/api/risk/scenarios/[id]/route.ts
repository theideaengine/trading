import { NextRequest } from "next/server";
import { isSafeId } from "@/lib/validation/schemas";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";

const shocks = z
  .record(z.string().min(1).max(60), z.number().finite().min(-100).max(300))
  .refine((o) => Object.keys(o).length <= 30, "Too many sleeves");

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    shocks: shocks.optional(),
  })
  .refine((b) => b.name !== undefined || b.shocks !== undefined, "Nothing to update");

/** PUT /api/risk/scenarios/[id] { name?, shocks? } — edit one of your scenarios. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  const { id } = await params;

  if (!isSafeId(id)) return apiError("Invalid id", 400);
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);
  try {
    const existing = await prisma.stressScenario.findFirst({ where: { id, userId } });
    if (!existing) return apiError("Scenario not found", 404);
    const row = await prisma.stressScenario.update({
      where: { id },
      data: {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.shocks !== undefined ? { shocks: parsed.data.shocks } : {}),
      },
    });
    return apiSuccess({ id: row.id, name: row.name, shocks: row.shocks });
  } catch {
    return apiError("Failed to update the scenario", 500);
  }
}

/** DELETE /api/risk/scenarios/[id] — remove a scenario (the last one stays). */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  const { id } = await params;

  if (!isSafeId(id)) return apiError("Invalid id", 400);
  try {
    const existing = await prisma.stressScenario.findFirst({ where: { id, userId } });
    if (!existing) return apiError("Scenario not found", 404);
    const count = await prisma.stressScenario.count({ where: { userId } });
    if (count <= 1) return apiError("Keep at least one hypothetical scenario — edit it instead", 400);
    await prisma.stressScenario.delete({ where: { id } });
    return apiSuccess({ id });
  } catch {
    return apiError("Failed to delete the scenario", 500);
  }
}
