import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { standardRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { listScenarios } from "@/lib/services/risk/service";

const shocksSchema = z
  .record(z.string().min(1).max(60), z.number().finite().min(-100).max(300))
  .refine((o) => Object.keys(o).length <= 30, "Too many sleeves");

const createSchema = z.object({
  name: z.string().trim().min(1).max(80),
  shocks: shocksSchema.default({}),
});

/** GET /api/risk/scenarios — your hypothetical stress scenarios. */
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);
  try {
    return apiSuccess(await listScenarios(userId));
  } catch {
    return apiError("Failed to load scenarios", 500);
  }
}

/** POST /api/risk/scenarios { name, shocks } — add a scenario (max 20). */
export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const limit = await standardRateLimit(request, userId);
  if (!limit.success) return rateLimitResponse(limit);

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(parsed.error.issues[0].message, 400);
  try {
    const count = await prisma.stressScenario.count({ where: { userId } });
    if (count >= 20) return apiError("Keep it to 20 scenarios", 400);
    const row = await prisma.stressScenario.create({
      data: { userId, name: parsed.data.name, shocks: parsed.data.shocks, sortOrder: count },
    });
    return apiSuccess({ id: row.id, name: row.name, shocks: row.shocks }, 201);
  } catch {
    return apiError("Failed to save the scenario", 500);
  }
}
