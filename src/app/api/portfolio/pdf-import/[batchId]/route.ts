import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { isSafeId } from "@/lib/validation/schemas";
import { previewStats, type PreviewRow } from "@/lib/services/pdfImport";
import { STALE_PROCESSING_MS, isRunning } from "@/lib/services/pdfImportJob";

type Ctx = { params: Promise<{ batchId: string }> };

/** GET /api/portfolio/pdf-import/[batchId] — status, progress and (once ready)
 * the preview rows with verifier flags + duplicate marks. A batch left
 * "processing" by a restart is marked failed so it can be uploaded again. */
export async function GET(_request: NextRequest, { params }: Ctx) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const { batchId } = await params;
  if (!isSafeId(batchId)) return apiError("Invalid batch id", 400);

  let batch = await prisma.importBatch.findFirst({
    where: { id: batchId, userId },
    include: { portfolio: { select: { name: true } } },
  });
  if (!batch) return apiError("Import not found", 404);

  if (
    batch.status === "processing" &&
    !isRunning(batch.id) &&
    Date.now() - batch.updatedAt.getTime() > STALE_PROCESSING_MS
  ) {
    batch = await prisma.importBatch.update({
      where: { id: batch.id },
      data: { status: "failed", error: "Interrupted (app restarted) — upload the file again." },
      include: { portfolio: { select: { name: true } } },
    });
  }

  const rows = (batch.rows as unknown as PreviewRow[]) ?? [];
  return apiSuccess({
    id: batch.id,
    portfolioId: batch.portfolioId,
    portfolioName: batch.portfolio.name,
    fileName: batch.fileName,
    status: batch.status,
    error: batch.error,
    pages: batch.pages,
    chunksTotal: batch.chunksTotal,
    chunksDone: batch.chunksDone,
    createdAt: batch.createdAt,
    confirmedAt: batch.confirmedAt,
    rows,
    stats: previewStats(rows),
  });
}

/** DELETE /api/portfolio/pdf-import/[batchId] — discard an unconfirmed batch
 * (frees the file for a fresh upload). Confirmed batches stay as the record. */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const { batchId } = await params;
  if (!isSafeId(batchId)) return apiError("Invalid batch id", 400);
  const batch = await prisma.importBatch.findFirst({ where: { id: batchId, userId } });
  if (!batch) return apiError("Import not found", 404);
  if (batch.status === "confirmed") return apiError("A confirmed import is kept as the record.", 409);
  if (isRunning(batch.id)) return apiError("Still reading — wait until it finishes.", 409);
  await prisma.importBatch.delete({ where: { id: batch.id } });
  return apiSuccess({ deleted: true });
}
