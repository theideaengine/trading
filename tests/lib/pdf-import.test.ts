import { describe, it, expect } from "vitest";
import {
  ExtractionError,
  FINANCING_TICKER,
  chunkPages,
  dateSpellings,
  dedupeRows,
  indexText,
  isPdf,
  numbersInText,
  parseExtraction,
  previewStats,
  rowKey,
  rowsToWrite,
  verifyRow,
  type ExtractedRow,
} from "@/lib/services/pdfImport";

// Synthetic statement text — invented broker, account and instruments.
const STATEMENT = [
  "EXAMPLE BROKER LTD            Account statement  01.08.2031 - 31.08.2031",
  "Account no. XX-0000000",
  "",
  "CLOSED POSITIONS",
  "Instrument        Open        Close       Qty      Open price   Close price   Result (EUR)",
  "USA Tech 100      04.08.2031  12.08.2031  0.5      21,450.20    21,612.80     81.30",
  "US Tech 100        13.08.2031  14.08.2031  2        18.115,50    18.040,00     (151.00)",
  "",
  "TRADES",
  "2031-08-20  BUY   EXMPL   10   123.45   EUR   fee 1.50",
  "",
  "OVERNIGHT FINANCING",
  "21 Aug 2031   Overnight financing   -3.27 EUR",
].join("\n");

const idx = indexText(STATEMENT);

const closedRow: ExtractedRow = {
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
};

describe("isPdf", () => {
  it("checks the %PDF- magic", () => {
    expect(isPdf(new TextEncoder().encode("%PDF-1.7\n"))).toBe(true);
    expect(isPdf(new TextEncoder().encode("<html>"))).toBe(false);
    expect(isPdf(new Uint8Array([0x25, 0x50]))).toBe(false);
  });
});

describe("chunkPages", () => {
  it("splits on form feeds, drops blank pages, packs small pages", () => {
    const r = chunkPages("page one\fpage two\f   \fpage four\f", 20);
    expect(r.pages).toBe(4);
    expect(r.chunks).toHaveLength(2);
    expect(r.chunks[0]).toMatchObject({ fromPage: 1, toPage: 2 });
    expect(r.chunks[1]).toMatchObject({ fromPage: 4, toPage: 4, text: "page four" });
  });

  it("splits one long page on line breaks under the limit", () => {
    const long = Array.from({ length: 50 }, (_, i) => `line ${i} ${"x".repeat(20)}`).join("\n");
    const r = chunkPages(long, 200);
    expect(r.chunks.length).toBeGreaterThan(5);
    expect(r.chunks.every((c) => c.text.length <= 200 && c.fromPage === 1)).toBe(true);
    expect(r.chunks.map((c) => c.text).join("\n")).toBe(long);
  });

  it("empty text → no chunks", () => {
    expect(chunkPages("").chunks).toEqual([]);
    expect(chunkPages(" \f \n").chunks).toEqual([]);
  });
});

describe("parseExtraction", () => {
  it("accepts schema rows, drops incomplete ones, upper-cases currency", () => {
    const r = parseExtraction(
      JSON.stringify({
        rows: [
          { kind: "trade", ticker: "EXMPL", side: "BUY", date: "2031-08-20", shares: 10, price: 123.45, fees: 1.5, currency: "eur" },
          { kind: "trade", ticker: "EXMPL", side: "BUY", date: "20.08.2031", shares: 10, price: 1, currency: "EUR" },
          { kind: "financing", date: "2031-08-21", amount: -3.27, currency: "EUR" },
          { kind: "dividend", amount: 1 },
        ],
      }),
    );
    expect(r.rows).toHaveLength(2);
    expect(r.dropped).toBe(2);
    expect(r.rows[0].currency).toBe("EUR");
  });

  it("tolerates a ```json fence", () => {
    expect(parseExtraction('```json\n{"rows": []}\n```').rows).toEqual([]);
  });

  it("malformed JSON or missing rows → ExtractionError (route answers 422)", () => {
    expect(() => parseExtraction("{rows: [")).toThrow(ExtractionError);
    expect(() => parseExtraction('{"items": []}')).toThrow(ExtractionError);
    expect(() => parseExtraction("null")).toThrow(ExtractionError);
  });
});

describe("numbersInText / dateSpellings", () => {
  it("reads both decimal conventions and thousands separators", () => {
    const n = numbersInText("21,450.20 and 18.115,50 and 3 and 1'234.5");
    const has = (v: number) => n.has(Math.round(v * 1e6));
    expect(has(21450.2)).toBe(true);
    expect(has(18115.5)).toBe(true);
    expect(has(3)).toBe(true);
    expect(has(1234.5)).toBe(true);
  });

  it("spells one day the common ways", () => {
    const s = dateSpellings("2031-08-04");
    expect(s).toContain("04.08.2031");
    expect(s).toContain("4 aug 2031");
    expect(s).toContain("08/04/2031");
  });
});

describe("verifyRow", () => {
  it("a row fully backed by the text is verified", () => {
    expect(verifyRow(closedRow, idx)).toEqual([]);
    expect(
      verifyRow({ kind: "trade", ticker: "EXMPL", side: "BUY", date: "2031-08-20", shares: 10, price: 123.45, fees: 1.5, currency: "EUR" }, idx),
    ).toEqual([]);
    expect(verifyRow({ kind: "financing", date: "2031-08-21", amount: -3.27, currency: "EUR" }, idx)).toEqual([]);
  });

  it("a loss printed in brackets matches the signed number; comma decimals match", () => {
    const r: ExtractedRow = {
      kind: "closed",
      ticker: "US Tech 100",
      openDate: "2031-08-13",
      closeDate: "2031-08-14",
      shares: 2,
      openPrice: 18115.5,
      closePrice: 18040,
      realizedGain: -151,
      fees: 0,
      currency: "EUR",
    };
    expect(verifyRow(r, idx)).toEqual([]);
  });

  it("flags an invented number, a wrong date, an unknown ticker and currency", () => {
    const issues = verifyRow(
      { ...closedRow, ticker: "Japan 225", realizedGain: 81.31, closeDate: "2031-08-16", currency: "USD" },
      idx,
    );
    expect(issues.some((i) => i.startsWith("ticker"))).toBe(true);
    expect(issues.some((i) => i.startsWith("result 81.31"))).toBe(true);
    expect(issues.some((i) => i.startsWith("close date"))).toBe(true);
    expect(issues.some((i) => i.startsWith("currency USD"))).toBe(true);
  });

  it("zero fees are not checked", () => {
    expect(verifyRow({ ...closedRow, fees: 0 }, idx)).toEqual([]);
  });
});

describe("dedupeRows / rowsToWrite", () => {
  const trade: ExtractedRow = { kind: "trade", ticker: "EXMPL", side: "BUY", date: "2031-08-20", shares: 10, price: 123.45, fees: 1.5, currency: "EUR" };
  const fin: ExtractedRow = { kind: "financing", date: "2031-08-21", amount: -3.27, currency: "EUR" };
  const base = [
    { id: "r1", row: trade, pages: "1", issues: [] },
    { id: "r2", row: closedRow, pages: "1", issues: [] },
    { id: "r3", row: fin, pages: "1", issues: [] },
    { id: "r4", row: { ...trade }, pages: "2", issues: [] },
    { id: "r5", row: { ...closedRow, ticker: "US Tech 100", closeDate: "2031-08-14" }, pages: "1", issues: ["x"] },
  ];

  it("marks rows already in the book and repeats within the PDF", () => {
    const out = dedupeRows(
      base,
      [{ ticker: "exmpl", side: "buy", executedAt: new Date("2031-08-20T00:00:00Z"), shares: 10 }],
      [
        { ticker: "USA Tech 100", closeDate: new Date("2031-08-12T00:00:00Z"), realizedGain: 80 },
        { ticker: FINANCING_TICKER, closeDate: new Date("2031-08-21T00:00:00Z"), realizedGain: -3.27 },
      ],
    );
    expect(out.map((r) => r.duplicateOf)).toEqual(["book", "book", "book", "book", null]);
  });

  it("first of two identical rows in a PDF is kept, the second is a repeat", () => {
    const out = dedupeRows(base, [], []);
    expect(out.map((r) => r.duplicateOf)).toEqual([null, null, null, "batch", null]);
    const write = rowsToWrite(out, ["r1", "r4", "r5", "r9"]);
    expect(write.map((r) => r.id)).toEqual(["r1", "r5"]);
    expect(previewStats(out)).toEqual({ total: 5, verified: 3, flagged: 1, duplicates: 1 });
  });

  it("a different share count is a different trade", () => {
    expect(rowKey(trade)).not.toBe(rowKey({ ...trade, shares: 11 }));
    expect(rowKey(fin)).toBe("f|2031-08-21|-327");
  });
});

describe("EXTRACTION_JSON_SCHEMA (page check 2031-10-19)", () => {
  it("requires every field of each row kind, so the model cannot answer kind + currency only", async () => {
    const { EXTRACTION_JSON_SCHEMA } = await import("@/lib/services/pdfImport");
    const branches = EXTRACTION_JSON_SCHEMA.properties.rows.items.anyOf;
    const byKind = Object.fromEntries(branches.map((b) => [b.properties.kind.enum[0], [...b.required]]));
    expect(byKind.trade).toEqual(["kind", "ticker", "side", "date", "shares", "price", "fees", "currency"]);
    expect(byKind.closed).toContain("realizedGain");
    expect(byKind.closed).toContain("closeDate");
    expect(byKind.financing).toEqual(["kind", "date", "amount", "currency", "label"]);
  });
});
