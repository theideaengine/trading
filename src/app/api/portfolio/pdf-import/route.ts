import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { isSafeId } from "@/lib/validation/schemas";
import { MAX_PDF_BYTES, isPdf } from "@/lib/services/pdfImport";
import { checkDeclaredSize } from "@/lib/uploadSize";
import { extractPdfText, startImportJob } from "@/lib/services/pdfImportJob";
import { routeLogger as logger } from "@/lib/routeLogger";

/** GET /api/portfolio/pdf-import — the user's recent import batches (no rows). */
export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  const batches = await prisma.importBatch.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      portfolioId: true,
      fileName: true,
      status: true,
      error: true,
      pages: true,
      chunksTotal: true,
      chunksDone: true,
      createdAt: true,
      confirmedAt: true,
      portfolio: { select: { name: true } },
    },
  });
  return apiSuccess({ batches });
}

/** POST /api/portfolio/pdf-import (multipart: file, portfolioId) — upload a
 * broker statement PDF for a HAND-KEPT book (broker = "manual"; synced books
 * → 409). ≤ 10 MB, %PDF magic. Text is read with pdftotext, then the local
 * model extracts rows in the background; poll GET …/[batchId] for the preview.
 * The same file (sha256) is processed once: a ready/processing batch is
 * returned, a failed one is re-run, a confirmed one → 409. */
export async function POST(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  // Refuse on the DECLARED size before formData() buffers the body (411 without a
  // Content-Length, 413 over the limit)
  const declared = checkDeclaredSize(request.headers.get("content-length"), MAX_PDF_BYTES, "PDF");
  if (!declared.ok) return apiError(declared.error, declared.status);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return apiError("Expected multipart form data", 400);
  }
  const portfolioId = form.get("portfolioId");
  const file = form.get("file");
  if (!isSafeId(portfolioId)) return apiError("Invalid portfolio id", 400);
  if (!(file instanceof File)) return apiError("No file uploaded", 400);
  if (file.size > MAX_PDF_BYTES) return apiError("PDF larger than 10 MB", 413);

  const portfolio = await prisma.portfolio.findFirst({
    where: { id: portfolioId, userId },
    select: { id: true, broker: true, name: true },
  });
  if (!portfolio) return apiError("Portfolio not found", 404);
  if (portfolio.broker !== "manual")
    return apiError("PDF import is for hand-kept books only — this book is synced from the broker.", 409);

  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.length > MAX_PDF_BYTES) return apiError("PDF larger than 10 MB", 413);
  if (!isPdf(buf)) return apiError("Not a PDF file", 415);
  const sha = createHash("sha256").update(buf).digest("hex");
  const fileName = (file.name || "statement.pdf").replace(/[^\w.\- ]+/g, "_").slice(0, 120);

  const existing = await prisma.importBatch.findUnique({ where: { fileSha256: sha } });
  if (existing) {
    if (existing.userId !== userId || existing.portfolioId !== portfolio.id)
      return apiError("This statement was already uploaded for another book.", 409);
    if (existing.status === "confirmed")
      return apiError("This statement was already imported.", 409, { batchId: existing.id });
    if (existing.status === "ready" || existing.status === "processing")
      return apiSuccess({ batchId: existing.id, status: existing.status, reused: true });
  }

  let text: string;
  try {
    text = await extractPdfText(buf);
  } catch (err) {
    return apiError(err instanceof Error ? err.message : "Could not read the PDF", 422);
  }
  if (!text.trim()) return apiError("The PDF has no text layer (scanned image?) — nothing to read.", 422);

  const batch = existing
    ? await prisma.importBatch.update({
        where: { id: existing.id },
        data: { status: "processing", error: null, rows: [], chunksDone: 0, fileName },
      })
    : await prisma.importBatch.create({
        data: { userId, portfolioId: portfolio.id, fileSha256: sha, fileName, status: "processing" },
      });

  startImportJob(batch.id, portfolio.id, text);
  logger.info("PDF import started", { batchId: batch.id, portfolioId: portfolio.id, bytes: buf.length });
  return apiSuccess({ batchId: batch.id, status: "processing", reused: false }, 202);
}
