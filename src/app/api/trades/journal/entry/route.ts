import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { isSafeId } from "@/lib/validation/schemas";
import { normaliseTags } from "@/lib/services/journalMetrics";
import { routeLogger as logger } from "@/lib/routeLogger";

/* PUT /api/trades/journal/entry — upsert the plan + notes for one round-trip,
 * keyed by its signature (portfolio, ticker, entry instant, direction).
 * Owner-scoped: the portfolio must belong to the caller. */

const price = z.number().positive().max(1e7).nullable().optional();

const entrySchema = z.object({
  portfolioId: z.string().refine(isSafeId, "Invalid portfolio id"),
  ticker: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9 .^=_-]{1,30}$/)
    .transform((t) => t.toUpperCase()),
  entryDate: z.string().datetime(),
  exitDate: z.string().datetime().nullable().optional(),
  direction: z.enum(["long", "short"]),
  plannedStop: price,
  plannedTarget: price,
  tags: z
    .array(z.string().trim().regex(/^[\p{L}\p{N} _-]{1,30}$/u, "Tags: letters, digits, space, _ or -"))
    .max(12)
    .default([]),
  notes: z.string().max(4000).nullable().optional(),
});

export async function PUT(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  let body: z.infer<typeof entrySchema>;
  try {
    const parsed = entrySchema.safeParse(await request.json());
    if (!parsed.success) return apiError(parsed.error.issues[0]?.message ?? "Invalid entry", 400);
    body = parsed.data;
  } catch {
    return apiError("Invalid JSON", 400);
  }

  const book = await prisma.portfolio.findFirst({
    where: { id: body.portfolioId, userId },
    select: { id: true },
  });
  if (!book) return apiError("Portfolio not found", 404);

  const entryDate = new Date(body.entryDate);
  const data = {
    exitDate: body.exitDate ? new Date(body.exitDate) : null,
    plannedStop: body.plannedStop ?? null,
    plannedTarget: body.plannedTarget ?? null,
    tags: normaliseTags(body.tags),
    notes: body.notes?.trim() ? body.notes.trim() : null,
  };

  try {
    const entry = await prisma.journalEntry.upsert({
      where: {
        portfolioId_ticker_entryDate_direction: {
          portfolioId: book.id,
          ticker: body.ticker,
          entryDate,
          direction: body.direction,
        },
      },
      create: {
        userId,
        portfolioId: book.id,
        ticker: body.ticker,
        entryDate,
        direction: body.direction,
        ...data,
      },
      update: data,
    });
    return apiSuccess({ id: entry.id });
  } catch (err) {
    logger.error("Journal entry save failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Failed to save the journal entry", 500);
  }
}
