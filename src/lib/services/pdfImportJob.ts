/* Broker PDF import — I/O: pdftotext, the local-model extraction job, and the
 * confirm write. Pure rules live in pdfImport.ts.
 *
 * Privacy: the PDF and its text are never stored or logged. The PDF is written
 * to a temp file (tmpfs /tmp) only for pdftotext and deleted at once; the text
 * lives in memory for the job; only the verified rows reach the database.
 * The model is ALWAYS your local Ollama (generateJsonViaOllama); statement text never leaves the machine.
 */

import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { logger } from "../logger";
import { generateJsonViaOllama } from "./aiAnalyst";
import {
  EXTRACTION_JSON_SCHEMA,
  EXTRACTION_SYSTEM,
  ExtractionError,
  FINANCING_TICKER,
  MAX_CHUNKS,
  chunkPages,
  dedupeRows,
  indexText,
  parseExtraction,
  rowsToWrite,
  verifyRow,
  type PreviewRow,
} from "./pdfImport";

const PDFTOTEXT_TIMEOUT_MS = 20_000;
const CHUNK_TIMEOUT_MS = 10 * 60_000;
/** A batch still "processing" this long after its last progress was interrupted (restart). */
export const STALE_PROCESSING_MS = 45 * 60_000;

const running = new Set<string>();

export function isRunning(batchId: string): boolean {
  return running.has(batchId);
}

/** pdftotext -layout on a temp copy; the file is deleted whatever happens. */
export async function extractPdfText(pdf: Uint8Array): Promise<string> {
  const file = path.join(tmpdir(), `pdf-import-${randomUUID()}.pdf`);
  await writeFile(file, pdf, { mode: 0o600 });
  try {
    return await new Promise<string>((resolve, reject) => {
      execFile(
        "pdftotext",
        ["-layout", "-enc", "UTF-8", file, "-"],
        { timeout: PDFTOTEXT_TIMEOUT_MS, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
        (err, stdout) => {
          if (err) {
            const code = (err as NodeJS.ErrnoException).code;
            reject(
              new Error(
                code === "ENOENT"
                  ? "pdftotext is not installed (poppler-utils)"
                  : err.killed
                    ? "pdftotext timed out"
                    : "pdftotext could not read the PDF",
              ),
            );
          } else resolve(stdout);
        },
      );
    });
  } finally {
    await unlink(file).catch(() => undefined);
  }
}

function chunkPrompt(text: string, fromPage: number, toPage: number): string {
  const pages = fromPage === toPage ? `page ${fromPage}` : `pages ${fromPage}–${toPage}`;
  return `Statement text, ${pages} (pdftotext layout):\n\n<<<\n${text}\n>>>\n\nReturn {"rows": [...]} for this part only.`;
}

/** Run the extraction for one batch in the background. Progress and the
 * result go to import_batches; nothing is returned to the request. */
export function startImportJob(batchId: string, portfolioId: string, fullText: string): void {
  if (running.has(batchId)) return;
  running.add(batchId);
  void runJob(batchId, portfolioId, fullText)
    .catch(async (err) => {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn("PDF import job failed", { batchId, error: message });
      await prisma.importBatch
        .update({ where: { id: batchId }, data: { status: "failed", error: message.slice(0, 500) } })
        .catch(() => undefined);
    })
    .finally(() => running.delete(batchId));
}

async function runJob(batchId: string, portfolioId: string, fullText: string): Promise<void> {
  const { pages, chunks } = chunkPages(fullText);
  if (!chunks.length) throw new Error("The PDF has no text layer (scanned image?) — nothing to read.");
  if (chunks.length > MAX_CHUNKS)
    throw new Error(`Statement too long: ${chunks.length} parts (max ${MAX_CHUNKS}). Split the PDF.`);

  await prisma.importBatch.update({
    where: { id: batchId },
    data: { pages, chunksTotal: chunks.length, chunksDone: 0, status: "processing", error: null },
  });

  const collected: Omit<PreviewRow, "duplicate" | "duplicateOf">[] = [];
  let dropped = 0;
  let n = 0;
  for (const [i, c] of chunks.entries()) {
    const label = c.fromPage === c.toPage ? `${c.fromPage}` : `${c.fromPage}–${c.toPage}`;
    let parsed: ReturnType<typeof parseExtraction> | null = null;
    for (let attempt = 1; attempt <= 2 && !parsed; attempt++) {
      let answer: string;
      try {
        answer = await generateJsonViaOllama(
          chunkPrompt(c.text, c.fromPage, c.toPage),
          EXTRACTION_SYSTEM,
          EXTRACTION_JSON_SCHEMA,
          CHUNK_TIMEOUT_MS,
        );
      } catch (err) {
        throw new Error(
          `Local model not reachable on page ${label} (${err instanceof Error ? err.message : "error"}). Start Ollama and upload again.`,
        );
      }
      try {
        parsed = parseExtraction(answer);
      } catch (err) {
        if (!(err instanceof ExtractionError) || attempt === 2)
          throw new ExtractionError(`Page ${label}: the model returned malformed JSON twice.`);
      }
    }
    const idx = indexText(c.text);
    dropped += parsed!.dropped;
    for (const row of parsed!.rows) {
      n++;
      collected.push({ id: `r${n}`, row, pages: label, issues: verifyRow(row, idx) });
    }
    await prisma.importBatch.update({ where: { id: batchId }, data: { chunksDone: i + 1 } });
  }

  const [trades, lots] = await Promise.all([
    prisma.trade.findMany({ where: { portfolioId }, select: { ticker: true, side: true, executedAt: true, shares: true } }),
    prisma.lot.findMany({
      where: { portfolioId, status: "CLOSED" },
      select: { ticker: true, closeDate: true, realizedGain: true },
    }),
  ]);
  const preview = dedupeRows(collected, trades, lots);

  await prisma.importBatch.update({
    where: { id: batchId },
    data: {
      status: "ready",
      rows: preview as unknown as Prisma.InputJsonValue,
      error: dropped ? `${dropped} row(s) the model returned were incomplete and were dropped.` : null,
    },
  });
  logger.info("PDF import batch ready", { batchId, rows: preview.length, dropped });
}

export interface ConfirmResult {
  tradesWritten: number;
  lotsWritten: number;
  skippedDuplicates: number;
}

const dayDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** The batch was not "ready" when the confirm ran — already confirmed, or a
 * parallel confirm holds it. The route answers 409 "Already imported.". */
export class BatchNotReadyError extends Error {
  constructor() {
    super("Batch is not ready to confirm");
    this.name = "BatchNotReadyError";
  }
}

/** Write the selected rows in ONE transaction. The first statement claims the
 * batch (ready → confirming), so of two concurrent confirms — double click, two
 * tabs — exactly one proceeds and the other throws BatchNotReadyError; a failure rolls the status back to "ready". Rows are
 * re-deduped against the book inside the transaction, so a parallel sync cannot
 * write a row twice either. No trade ids on the lots → rebuild-protected. */
export async function confirmBatch(
  batchId: string,
  portfolio: { id: string; name: string; broker: string; source: string | null },
  preview: PreviewRow[],
  selectedIds: string[],
): Promise<ConfirmResult> {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.importBatch.updateMany({
      where: { id: batchId, status: "ready" },
      data: { status: "confirming" },
    });
    if (claimed.count === 0) throw new BatchNotReadyError();

    const [trades, lots] = await Promise.all([
      tx.trade.findMany({
        where: { portfolioId: portfolio.id },
        select: { ticker: true, side: true, executedAt: true, shares: true },
      }),
      tx.lot.findMany({
        where: { portfolioId: portfolio.id, status: "CLOSED" },
        select: { ticker: true, closeDate: true, realizedGain: true },
      }),
    ]);
    const fresh = dedupeRows(
      preview.map(({ id, row, pages, issues }) => ({ id, row, pages, issues })),
      trades,
      lots,
    );
    const selected = new Set(selectedIds);
    const toWrite = rowsToWrite(fresh, selectedIds);
    const skippedDuplicates = fresh.filter((r) => selected.has(r.id) && r.duplicate).length;

    let tradesWritten = 0;
    let lotsWritten = 0;
    for (const { row } of toWrite) {
      if (row.kind === "trade") {
        await tx.trade.create({
          data: {
            portfolioId: portfolio.id,
            ticker: row.ticker,
            side: row.side,
            shares: row.shares,
            price: row.price,
            fees: Math.abs(row.fees ?? 0),
            currency: row.currency,
            executedAt: dayDate(row.date),
          },
        });
        tradesWritten++;
      } else if (row.kind === "closed") {
        const closeDate = dayDate(row.closeDate);
        const openDate = row.openDate ? dayDate(row.openDate) : closeDate;
        await tx.lot.create({
          data: {
            portfolioId: portfolio.id,
            ticker: row.ticker,
            openDate,
            shares: row.shares,
            costBasis: row.openPrice ?? 0,
            closeDate,
            closePrice: row.closePrice ?? null,
            closeFees: Math.abs(row.fees ?? 0),
            realizedGain: row.realizedGain,
            status: "CLOSED",
            method: "IMPORT",
            currency: row.currency,
          },
        });
        lotsWritten++;
      } else {
        const d = dayDate(row.date);
        await tx.lot.create({
          data: {
            portfolioId: portfolio.id,
            ticker: FINANCING_TICKER,
            openDate: d,
            shares: 0,
            costBasis: 0,
            closeDate: d,
            closePrice: null,
            closeFees: 0,
            realizedGain: row.amount,
            status: "CLOSED",
            method: "IMPORT",
            currency: row.currency,
          },
        });
        lotsWritten++;
      }
    }

    const written = new Set(toWrite.map((r) => r.id));
    await tx.importBatch.update({
      where: { id: batchId },
      data: {
        status: "confirmed",
        confirmedAt: new Date(),
        rows: fresh.map((r) => ({ ...r, written: written.has(r.id) })) as unknown as Prisma.InputJsonValue,
      },
    });
    return { tradesWritten, lotsWritten, skippedDuplicates };
  });
}
