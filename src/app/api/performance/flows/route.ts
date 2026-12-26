import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { isSafeId } from "@/lib/validation/schemas";
import { routeLogger as logger } from "@/lib/routeLogger";

/* External cash flows (deposits +, withdrawals −, in the base currency) per portfolio — the
 * input to XIRR and the flow stripped from the TWR. Broker rows arrive via the
 * sync (source ibkr/t212, external_id set); these routes manage MANUAL rows.
 *   GET    /api/performance/flows?portfolioId=   list (all sources)
 *   POST   /api/performance/flows {portfolioId, date, amount, note?}  add a manual row
 *   DELETE /api/performance/flows {id}             remove a manual row */

const createSchema = z.object({
  portfolioId: z.string().refine(isSafeId, "Invalid portfolio id"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date: YYYY-MM-DD"),
  amount: z.number().finite().refine((n) => n !== 0, "amount must not be 0").refine((n) => Math.abs(n) <= 1e9),
  note: z.string().trim().max(120).optional(),
});

const deleteSchema = z.object({ id: z.string().refine(isSafeId, "Invalid id") });

async function owner() {
  try {
    return (await verifyAuth()).userId;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const userId = await owner();
  if (!userId) return apiError("Unauthorized", 401);
  const portfolioId = request.nextUrl.searchParams.get("portfolioId");
  if (portfolioId && !isSafeId(portfolioId)) return apiError("Invalid portfolio id", 400);
  try {
    const rows = await prisma.cashFlow.findMany({
      where: { portfolio: { userId }, ...(portfolioId ? { portfolioId } : {}) },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 500,
      select: { id: true, portfolioId: true, date: true, amount: true, source: true, externalId: true, note: true },
    });
    return apiSuccess({
      flows: rows.map((r) => ({ ...r, date: r.date.toISOString().slice(0, 10) })),
      net: rows.reduce((s, r) => s + r.amount, 0),
    });
  } catch (err) {
    logger.error("Cash flows list failed", { error: err instanceof Error ? err.message : String(err) });
    return apiError("Failed to list cash flows", 500);
  }
}

export async function POST(request: NextRequest) {
  const userId = await owner();
  if (!userId) return apiError("Unauthorized", 401);
  let body: z.infer<typeof createSchema>;
  try {
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) return apiError(parsed.error.issues[0]?.message ?? "Invalid flow", 400);
    body = parsed.data;
  } catch {
    return apiError("Invalid JSON", 400);
  }
  const date = new Date(`${body.date}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return apiError("Invalid date", 400);
  const book = await prisma.portfolio.findFirst({ where: { id: body.portfolioId, userId }, select: { id: true } });
  if (!book) return apiError("Portfolio not found", 404);
  try {
    const row = await prisma.cashFlow.create({
      data: { portfolioId: book.id, date, amount: body.amount, source: "manual", note: body.note || null },
      select: { id: true },
    });
    return apiSuccess({ id: row.id }, 201);
  } catch (err) {
    logger.error("Cash flow create failed", { error: err instanceof Error ? err.message : String(err) });
    return apiError("Failed to add the cash flow", 500);
  }
}

export async function DELETE(request: NextRequest) {
  const userId = await owner();
  if (!userId) return apiError("Unauthorized", 401);
  let id: string;
  try {
    const parsed = deleteSchema.safeParse(await request.json());
    if (!parsed.success) return apiError("Invalid id", 400);
    id = parsed.data.id;
  } catch {
    return apiError("Invalid JSON", 400);
  }
  try {
    const row = await prisma.cashFlow.findFirst({
      where: { id, portfolio: { userId } },
      select: { id: true, source: true },
    });
    if (!row) return apiError("Cash flow not found", 404);
    if (row.source !== "manual") return apiError("Broker-synced flows are not deleted here — they come back on the next sync", 409);
    await prisma.cashFlow.delete({ where: { id: row.id } });
    return apiSuccess({ deleted: row.id });
  } catch (err) {
    logger.error("Cash flow delete failed", { error: err instanceof Error ? err.message : String(err) });
    return apiError("Failed to delete the cash flow", 500);
  }
}
