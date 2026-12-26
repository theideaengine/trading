import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getLesson } from "@/lib/learn/curriculum";
import { PASS_SCORE } from "@/lib/learn/types";
import { routeLogger as logger } from "@/lib/routeLogger";

/* GET  /api/learn/progress — the user's per-lesson progress rows.
 * POST /api/learn/progress — record a quiz attempt; completes the lesson at
 * PASS_SCORE or above. Best score is kept, attempts are counted. */

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const rows = await prisma.lessonProgress.findMany({
      where: { userId },
      select: {
        lessonSlug: true,
        status: true,
        bestScore: true,
        attempts: true,
        completedAt: true,
      },
    });
    return apiSuccess(rows);
  } catch (err) {
    logger.error("Learn progress fetch failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Failed to load progress", 500);
  }
}

const attemptSchema = z.object({
  lessonSlug: z.string().min(1).max(64),
  score: z.number().int().min(0).max(100),
});

export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  let body: z.infer<typeof attemptSchema>;
  try {
    body = attemptSchema.parse(await request.json());
  } catch {
    return apiError("Invalid attempt payload", 400);
  }

  // Only real curriculum lessons can carry progress.
  if (!getLesson(body.lessonSlug)) {
    return apiError("Unknown lesson", 404);
  }

  try {
    const passed = body.score >= PASS_SCORE;
    const existing = await prisma.lessonProgress.findUnique({
      where: { userId_lessonSlug: { userId, lessonSlug: body.lessonSlug } },
    });

    const row = await prisma.lessonProgress.upsert({
      where: { userId_lessonSlug: { userId, lessonSlug: body.lessonSlug } },
      create: {
        userId,
        lessonSlug: body.lessonSlug,
        status: passed ? "COMPLETED" : "IN_PROGRESS",
        bestScore: body.score,
        attempts: 1,
        completedAt: passed ? new Date() : null,
      },
      update: {
        attempts: { increment: 1 },
        bestScore: Math.max(existing?.bestScore ?? 0, body.score),
        // A completed lesson never regresses to in-progress on a later retake.
        ...(passed && existing?.status !== "COMPLETED"
          ? { status: "COMPLETED", completedAt: new Date() }
          : {}),
      },
      select: {
        lessonSlug: true,
        status: true,
        bestScore: true,
        attempts: true,
        completedAt: true,
      },
    });

    return apiSuccess(row);
  } catch (err) {
    logger.error("Learn progress save failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Failed to save progress", 500);
  }
}
