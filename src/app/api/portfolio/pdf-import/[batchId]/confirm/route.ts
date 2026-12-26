import { NextRequest } from "next/server";
import { z } from "zod";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { isSafeId } from "@/lib/validation/schemas";
import type { PreviewRow } from "@/lib/services/pdfImport";
import { BatchNotReadyError, confirmBatch } from "@/lib/services/pdfImportJob";
import { routeLogger as logger } from "@/lib/routeLogger";

const bodySchema = z.object({
  rowIds: z.array(z.string().regex(/^r\d{1,5}$/)).min(1).max(5000),
});

type Ctx = { params: Promise<{ batchId: string }> };

/** POST /api/portfolio/pdf-import/[batchId]/confirm {rowIds} — write the
 * selected preview rows into the hand-kept book in one transaction (trades +
 * CLOSED lots, no trade ids → rebuild-protected). Duplicates are skipped.
 * 422 for a failed batch, 409 while processing or once confirmed — the status
 * checks here are a fast path; the transaction's own claim (ready → confirming)
 * is what makes two concurrent confirms safe. */
export async function POST(request: NextRequest, { params }: Ctx) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const { batchId } = await params;
  if (!isSafeId(batchId)) return apiError("Invalid batch id", 400);

  let body: z.infer<typeof bodySchema>;
  try {
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) return apiError("Select at least one row", 400);
    body = parsed.data;
  } catch {
    return apiError("Invalid JSON body", 400);
  }

  const batch = await prisma.importBatch.findFirst({
    where: { id: batchId, userId },
    include: { portfolio: { select: { id: true, name: true, broker: true, source: true } } },
  });
  if (!batch) return apiError("Import not found", 404);
  if (batch.status === "failed")
    return apiError(batch.error || "The extraction failed — nothing to confirm.", 422);
  if (batch.status === "processing") return apiError("Still reading the statement.", 409);
  if (batch.status === "confirmed" || batch.status === "confirming")
    return apiError("Already imported.", 409);
  if (batch.portfolio.broker !== "manual")
    return apiError("PDF import is for hand-kept books only.", 409);

  try {
    const result = await confirmBatch(
      batch.id,
      batch.portfolio,
      (batch.rows as unknown as PreviewRow[]) ?? [],
      body.rowIds,
    );
    logger.info("PDF import confirmed", { batchId: batch.id, ...result });
    return apiSuccess(result);
  } catch (err) {
    if (err instanceof BatchNotReadyError) return apiError("Already imported.", 409);
    logger.error("PDF import confirm failed", {
      batchId: batch.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Could not write the rows — nothing was changed.", 500);
  }
}
