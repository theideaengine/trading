import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FINANCING_TICKER, type PreviewRow } from "@/lib/services/pdfImport";

// confirmBatch (pdfImportJob.ts) and the confirm route. The first statement in
// the transaction claims the batch (ready → confirming), so of two concurrent
// confirms — double click, two tabs — exactly one writes
// 2031-10-26); the rows are re-deduped against the book inside the same
// transaction. Prisma is a hand-built tx object; nothing touches a database.

const verifyAuth = vi.fn();
vi.mock("@/lib/auth", () => ({ verifyAuth: () => verifyAuth() }));
// aiAnalyst pulls in the Ollama client; the confirm path never calls it.
vi.mock("@/lib/services/aiAnalyst", () => ({ generateJsonViaOllama: vi.fn() }));

const { tx, findFirst } = vi.hoisted(() => ({
  tx: {
    importBatch: { updateMany: vi.fn(), update: vi.fn() },
    trade: { findMany: vi.fn(), create: vi.fn() },
    lot: { findMany: vi.fn(), create: vi.fn() },
  },
  findFirst: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    importBatch: { findFirst: (...a: unknown[]) => findFirst(...a) },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  },
}));

const BATCH_ID = "clx0pdfimport0000000batch";
const PORTFOLIO = { id: "p1", name: "Second account", broker: "manual", source: null };

const row = (id: string, r: PreviewRow["row"]): PreviewRow => ({
  id,
  row: r,
  pages: "1",
  issues: [],
  duplicate: false,
  duplicateOf: null,
});
// Synthetic statement rows — invented instruments.
const PREVIEW: PreviewRow[] = [
  row("r1", { kind: "trade", ticker: "EXMPL", side: "BUY", date: "2031-08-20", shares: 10, price: 123.45, fees: 1.5, currency: "EUR" }),
  row("r2", {
    kind: "closed",
    ticker: "USA Tech 100",
    openDate: "2031-08-04",
    closeDate: "2031-08-12",
    shares: 0.5,
    openPrice: 21450.2,
    closePrice: 21612.8,
    realizedGain: 81.3,
    fees: 0,
    currency: "EUR",
  }),
  row("r3", { kind: "financing", date: "2031-08-21", amount: -3.27, currency: "EUR", label: "Overnight financing" }),
];

type WrittenRow = PreviewRow & { written: boolean };
const finalRows = (): WrittenRow[] => tx.importBatch.update.mock.calls[0][0].data.rows;

beforeEach(() => {
  for (const model of Object.values(tx)) for (const fn of Object.values(model)) fn.mockReset();
  findFirst.mockReset();
  verifyAuth.mockReset();
  tx.importBatch.updateMany.mockResolvedValue({ count: 1 });
  tx.importBatch.update.mockResolvedValue({});
  tx.trade.findMany.mockResolvedValue([]);
  tx.lot.findMany.mockResolvedValue([]);
  tx.trade.create.mockResolvedValue({});
  tx.lot.create.mockResolvedValue({});
});

describe("confirmBatch", () => {
  it("claims the batch FIRST (ready → confirming), writes the selected rows, then marks it confirmed", async () => {
    const { confirmBatch } = await import("@/lib/services/pdfImportJob");
    const r = await confirmBatch(BATCH_ID, PORTFOLIO, PREVIEW, ["r1", "r2", "r3"]);
    expect(r).toEqual({ tradesWritten: 1, lotsWritten: 2, skippedDuplicates: 0 });

    expect(tx.importBatch.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.importBatch.updateMany).toHaveBeenCalledWith({
      where: { id: BATCH_ID, status: "ready" },
      data: { status: "confirming" },
    });
    // before any read or write in the transaction
    expect(tx.importBatch.updateMany.mock.invocationCallOrder[0]).toBeLessThan(tx.trade.findMany.mock.invocationCallOrder[0]);
    expect(tx.importBatch.updateMany.mock.invocationCallOrder[0]).toBeLessThan(tx.lot.findMany.mock.invocationCallOrder[0]);

    expect(tx.trade.create).toHaveBeenCalledTimes(1);
    expect(tx.trade.create.mock.calls[0][0].data).toMatchObject({ portfolioId: "p1", ticker: "EXMPL", side: "BUY", shares: 10, fees: 1.5 });
    expect(tx.lot.create).toHaveBeenCalledTimes(2);
    expect(tx.lot.create.mock.calls[0][0].data).toMatchObject({ ticker: "USA Tech 100", status: "CLOSED", method: "IMPORT", realizedGain: 81.3 });
    expect(tx.lot.create.mock.calls[1][0].data).toMatchObject({ ticker: FINANCING_TICKER, realizedGain: -3.27 });

    expect(tx.importBatch.update).toHaveBeenCalledTimes(1);
    expect(tx.importBatch.update.mock.calls[0][0]).toMatchObject({ where: { id: BATCH_ID }, data: { status: "confirmed" } });
    expect(tx.importBatch.update.mock.calls[0][0].data.confirmedAt).toBeInstanceOf(Date);
    expect(finalRows().map((x) => x.written)).toEqual([true, true, true]);
  });

  it("the second concurrent confirm claims 0 rows → BatchNotReadyError, nothing read or written", async () => {
    const { confirmBatch, BatchNotReadyError } = await import("@/lib/services/pdfImportJob");
    tx.importBatch.updateMany.mockResolvedValue({ count: 0 });
    await expect(confirmBatch(BATCH_ID, PORTFOLIO, PREVIEW, ["r1", "r2", "r3"])).rejects.toBeInstanceOf(BatchNotReadyError);
    expect(tx.trade.findMany).not.toHaveBeenCalled();
    expect(tx.trade.create).not.toHaveBeenCalled();
    expect(tx.lot.create).not.toHaveBeenCalled();
    expect(tx.importBatch.update).not.toHaveBeenCalled();
  });

  it("re-dedupes against the book INSIDE the transaction: rows written meanwhile are skipped, not doubled", async () => {
    const { confirmBatch } = await import("@/lib/services/pdfImportJob");
    // Preview still says duplicate:false — the book has moved on since the preview was built.
    tx.trade.findMany.mockResolvedValue([{ ticker: "exmpl", side: "buy", executedAt: new Date("2031-08-20T00:00:00Z"), shares: 10 }]);
    tx.lot.findMany.mockResolvedValue([{ ticker: "USA Tech 100", closeDate: new Date("2031-08-12T00:00:00Z"), realizedGain: 81.3 }]);
    const r = await confirmBatch(BATCH_ID, PORTFOLIO, PREVIEW, ["r1", "r2", "r3"]);
    expect(r).toEqual({ tradesWritten: 0, lotsWritten: 1, skippedDuplicates: 2 });
    expect(tx.trade.create).not.toHaveBeenCalled();
    expect(tx.lot.create).toHaveBeenCalledTimes(1);
    expect(tx.lot.create.mock.calls[0][0].data.ticker).toBe(FINANCING_TICKER);
    expect(finalRows().map((x) => [x.duplicate, x.duplicateOf, x.written])).toEqual([
      [true, "book", false],
      [true, "book", false],
      [false, null, true],
    ]);
  });

  it("a row repeated within the batch is written once; unselected rows are not written", async () => {
    const { confirmBatch } = await import("@/lib/services/pdfImportJob");
    const twice = [...PREVIEW, row("r4", PREVIEW[0].row)];
    expect(await confirmBatch(BATCH_ID, PORTFOLIO, twice, ["r1", "r4"])).toEqual({ tradesWritten: 1, lotsWritten: 0, skippedDuplicates: 1 });
    expect(tx.trade.create).toHaveBeenCalledTimes(1);
    expect(tx.lot.create).not.toHaveBeenCalled();
    expect(finalRows().map((x) => x.written)).toEqual([true, false, false, false]);
  });
});

describe("POST /api/portfolio/pdf-import/[batchId]/confirm", () => {
  const post = (rowIds: string[]) =>
    new NextRequest(`http://127.0.0.1:3173/api/portfolio/pdf-import/${BATCH_ID}/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rowIds }),
    });
  const ctx = { params: Promise.resolve({ batchId: BATCH_ID }) };
  const batch = (status: string) => ({
    id: BATCH_ID,
    userId: "u1",
    status,
    error: null,
    rows: PREVIEW,
    portfolio: PORTFOLIO,
  });

  it("a ready batch is written once → 200 with the counts", async () => {
    const { POST } = await import("@/app/api/portfolio/pdf-import/[batchId]/confirm/route");
    verifyAuth.mockResolvedValue({ userId: "u1" });
    findFirst.mockResolvedValue(batch("ready"));
    const res = await POST(post(["r1", "r2", "r3"]), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ tradesWritten: 1, lotsWritten: 2, skippedDuplicates: 0 });
  });

  it("the loser of a race saw 'ready' in the pre-check but claims 0 rows → 409 'Already imported.'", async () => {
    const { POST } = await import("@/app/api/portfolio/pdf-import/[batchId]/confirm/route");
    verifyAuth.mockResolvedValue({ userId: "u1" });
    findFirst.mockResolvedValue(batch("ready"));
    tx.importBatch.updateMany.mockResolvedValue({ count: 0 });
    const res = await POST(post(["r1"]), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Already imported.");
    expect(tx.trade.create).not.toHaveBeenCalled();
    expect(tx.lot.create).not.toHaveBeenCalled();
  });

  it("confirmed or confirming → 409 before the transaction is opened", async () => {
    const { POST } = await import("@/app/api/portfolio/pdf-import/[batchId]/confirm/route");
    verifyAuth.mockResolvedValue({ userId: "u1" });
    for (const status of ["confirmed", "confirming"]) {
      findFirst.mockResolvedValue(batch(status));
      const res = await POST(post(["r1"]), ctx);
      expect(res.status, status).toBe(409);
      expect((await res.json()).error).toBe("Already imported.");
    }
    expect(tx.importBatch.updateMany).not.toHaveBeenCalled();
  });
});
