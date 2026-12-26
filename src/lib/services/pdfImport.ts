/* Broker PDF import — pure, no I/O (hand-kept books only).
 *
 * Flow: pdftotext -layout → pages → chunks → local model extracts JSON rows →
 * parseExtraction (zod) → verifyRow (every number, the date and the ticker
 * must appear in the statement text, else the row is FLAGGED) → dedupeRows
 * against the book's existing trades / CLOSED lots → preview → you
 * confirm the rows you keep.
 *
 * Three row kinds:
 *   trade     — one execution → `trades`
 *   closed    — one closed position with the broker's own result → CLOSED lot
 *   financing — overnight financing / interest charge or credit → CLOSED lot
 *               (ticker "Overnight financing", category financing)
 * Statement text holds account numbers — callers never log it.
 */

import { z } from "zod";

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_CHUNKS = 25;
export const CHUNK_CHARS = 6000;

/** "%PDF-" magic bytes. */
export function isPdf(buf: Uint8Array): boolean {
  return (
    buf.length >= 5 &&
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46 &&
    buf[4] === 0x2d
  );
}

/* ------------------------------------------------------------------ */
/* Chunking                                                            */
/* ------------------------------------------------------------------ */

export interface TextChunk {
  /** 1-based first and last page in the chunk. */
  fromPage: number;
  toPage: number;
  text: string;
}

/** pdftotext separates pages with form feeds. Pages are packed into chunks of
 * ≤ maxChars (a single longer page is split on line breaks). Blank pages drop. */
export function chunkPages(fullText: string, maxChars = CHUNK_CHARS): { pages: number; chunks: TextChunk[] } {
  const pages = fullText.split("\f");
  if (pages.length && pages[pages.length - 1].trim() === "") pages.pop();

  // 1. Pieces ≤ maxChars, each tagged with its page (long pages split on lines).
  const pieces: { page: number; text: string }[] = [];
  pages.forEach((raw, i) => {
    const page = raw.replace(/[ \t]+$/gm, "");
    if (!page.trim()) return;
    let buf = "";
    for (const line of page.split("\n")) {
      const l = line.slice(0, maxChars);
      if (buf && buf.length + l.length + 1 > maxChars) {
        pieces.push({ page: i + 1, text: buf });
        buf = "";
      }
      buf += (buf ? "\n" : "") + l;
    }
    if (buf.trim()) pieces.push({ page: i + 1, text: buf });
  });

  // 2. Pack consecutive pieces greedily.
  const chunks: TextChunk[] = [];
  for (const piece of pieces) {
    const last = chunks[chunks.length - 1];
    if (last && last.text.length + piece.text.length + 2 <= maxChars) {
      last.text += `\n\n${piece.text}`;
      last.toPage = piece.page;
    } else {
      chunks.push({ fromPage: piece.page, toPage: piece.page, text: piece.text });
    }
  }
  return { pages: pages.length, chunks };
}

/* ------------------------------------------------------------------ */
/* Model output                                                         */
/* ------------------------------------------------------------------ */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.number().finite();
const ccy = z.string().regex(/^[A-Za-z]{3}$/).transform((s) => s.toUpperCase());

const tradeSchema = z.object({
  kind: z.literal("trade"),
  ticker: z.string().trim().min(1).max(40),
  side: z.enum(["BUY", "SELL"]),
  date: day,
  shares: z.number().finite().positive(),
  price: z.number().finite().nonnegative(),
  fees: z.number().finite().default(0),
  currency: ccy,
});

const closedSchema = z.object({
  kind: z.literal("closed"),
  ticker: z.string().trim().min(1).max(40),
  openDate: day.nullable().optional(),
  closeDate: day,
  shares: z.number().finite().positive(),
  openPrice: z.number().finite().nonnegative().nullable().optional(),
  closePrice: z.number().finite().nonnegative().nullable().optional(),
  realizedGain: money,
  fees: z.number().finite().default(0),
  currency: ccy,
});

const financingSchema = z.object({
  kind: z.literal("financing"),
  date: day,
  /** Signed: negative = charge, positive = credit. */
  amount: money,
  currency: ccy,
  label: z.string().trim().max(80).optional(),
});

export const extractedRowSchema = z.discriminatedUnion("kind", [tradeSchema, closedSchema, financingSchema]);
export type ExtractedRow = z.infer<typeof extractedRowSchema>;

/**
 * JSON schema handed to Ollama's `format` so the model can only answer in shape.
 * One branch per row kind with EVERY field required: Ollama's grammar only forces the
 * required keys, and with a single loose object (required = kind + currency) small models
 * answered `{"kind":"trade","currency":"USD"}` rows that the zod check then dropped
 *.
 */
export const EXTRACTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    rows: {
      type: "array",
      items: {
        anyOf: [
          {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["trade"] },
              ticker: { type: "string" },
              side: { type: "string", enum: ["BUY", "SELL"] },
              date: { type: "string" },
              shares: { type: "number" },
              price: { type: "number" },
              fees: { type: "number" },
              currency: { type: "string" },
            },
            required: ["kind", "ticker", "side", "date", "shares", "price", "fees", "currency"],
          },
          {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["closed"] },
              ticker: { type: "string" },
              openDate: { type: ["string", "null"] },
              closeDate: { type: "string" },
              shares: { type: "number" },
              openPrice: { type: ["number", "null"] },
              closePrice: { type: ["number", "null"] },
              realizedGain: { type: "number" },
              fees: { type: "number" },
              currency: { type: "string" },
            },
            required: ["kind", "ticker", "openDate", "closeDate", "shares", "openPrice", "closePrice", "realizedGain", "fees", "currency"],
          },
          {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["financing"] },
              date: { type: "string" },
              amount: { type: "number" },
              currency: { type: "string" },
              label: { type: "string" },
            },
            required: ["kind", "date", "amount", "currency", "label"],
          },
        ],
      },
    },
  },
  required: ["rows"],
} as const;

export const EXTRACTION_SYSTEM = [
  "You extract rows from ONE part of a broker account statement. Output JSON only: {\"rows\": [...]}.",
  "Row kinds:",
  '- "trade": one executed buy or sell. Fields: ticker (instrument name or symbol exactly as printed), side BUY|SELL, date YYYY-MM-DD, shares (positive), price per share, fees (0 if none), currency (ISO 3 letters).',
  '- "closed": one closed position with the broker\'s realised result. Fields: ticker, openDate YYYY-MM-DD or null, closeDate YYYY-MM-DD, shares (positive), openPrice, closePrice, realizedGain (signed, loss negative), fees, currency.',
  '- "financing": overnight financing, swap or interest charged or credited. Fields: date YYYY-MM-DD, amount (signed, charge negative), currency, label.',
  "Copy numbers exactly as printed (convert the decimal separator only). Never compute, round or invent a value; skip a row you cannot read fully.",
  "Ignore totals, balances, deposits, withdrawals, account details and headers. If the part has no such rows, return {\"rows\": []}.",
].join("\n");

export class ExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtractionError";
  }
}

/** Parse one model answer. Malformed JSON / wrong top-level shape → ExtractionError.
 * Individual rows that fail the schema are dropped and counted. */
export function parseExtraction(text: string): { rows: ExtractedRow[]; dropped: number } {
  let raw: unknown;
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    raw = JSON.parse(trimmed);
  } catch {
    throw new ExtractionError("model answer is not valid JSON");
  }
  const list = (raw as { rows?: unknown })?.rows;
  if (!Array.isArray(list)) throw new ExtractionError("model answer has no rows array");
  const rows: ExtractedRow[] = [];
  let dropped = 0;
  for (const item of list) {
    const p = extractedRowSchema.safeParse(item);
    if (p.success) rows.push(p.data);
    else dropped++;
  }
  return { rows, dropped };
}

/* ------------------------------------------------------------------ */
/* Verifier                                                             */
/* ------------------------------------------------------------------ */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Every number printed in the text, as |value| keys (micro-units), under both
 * decimal conventions ("1,234.56" and "1.234,56"). */
export function numbersInText(text: string): Set<number> {
  const out = new Set<number>();
  const key = (n: number) => Math.round(Math.abs(n) * 1e6);
  // No space in the separator class: layout text separates columns with spaces.
  for (const m of text.matchAll(/\d[\d.,'’]*\d|\d/g)) {
    const tok = m[0].replace(/['’]/g, "");
    const candidates = new Set<string>();
    candidates.add(tok.replace(/,/g, "")); // 1,234.56 → 1234.56
    candidates.add(tok.replace(/\./g, "").replace(",", ".")); // 1.234,56 → 1234.56
    if (!/[.,]/.test(tok)) candidates.add(tok);
    for (const c of candidates) {
      if (!/^\d+(\.\d+)?$/.test(c)) continue;
      const n = Number(c);
      if (Number.isFinite(n)) out.add(key(n));
    }
  }
  return out;
}

/** Date spellings a statement may use for one ISO day. */
export function dateSpellings(iso: string): string[] {
  const [y, m, d] = iso.split("-");
  const mi = Number(m);
  const di = Number(d);
  const mon = MONTHS[mi - 1] ?? "";
  const y2 = y.slice(2);
  return [
    iso,
    `${d}.${m}.${y}`,
    `${di}.${mi}.${y}`,
    `${d}/${m}/${y}`,
    `${m}/${d}/${y}`,
    `${di}/${mi}/${y}`,
    `${mi}/${di}/${y}`,
    `${d}-${m}-${y}`,
    `${d}.${m}.${y2}`,
    `${d}/${m}/${y2}`,
    `${m}/${d}/${y2}`,
    `${y}${m}${d}`,
    `${y}/${m}/${d}`,
    `${di} ${mon} ${y}`,
    `${d} ${mon} ${y}`,
    `${mon} ${di}, ${y}`,
    `${mon} ${d}, ${y}`,
    `${di}-${mon}-${y}`,
    `${d}-${mon}-${y}`,
  ].map((s) => s.toLowerCase());
}

export interface TextIndex {
  numbers: Set<number>;
  lower: string;
}

export function indexText(text: string): TextIndex {
  return { numbers: numbersInText(text), lower: text.toLowerCase().replace(/[ \t]+/g, " ") };
}

function hasNumber(idx: TextIndex, n: number): boolean {
  return idx.numbers.has(Math.round(Math.abs(n) * 1e6));
}

function hasDate(idx: TextIndex, iso: string): boolean {
  return dateSpellings(iso).some((s) => idx.lower.includes(s));
}

/** Reasons a row is not backed by the statement text ([] = verified). Zero
 * values are not checked (a missing fee is printed as nothing). */
export function verifyRow(row: ExtractedRow, idx: TextIndex): string[] {
  const issues: string[] = [];
  const num = (label: string, v: number | null | undefined) => {
    if (v === null || v === undefined || v === 0) return;
    if (!hasNumber(idx, v)) issues.push(`${label} ${v} not found in the statement`);
  };
  const date = (label: string, v: string | null | undefined) => {
    if (v && !hasDate(idx, v)) issues.push(`${label} ${v} not found in the statement`);
  };
  if (row.kind === "trade") {
    if (!idx.lower.includes(row.ticker.toLowerCase())) issues.push(`ticker "${row.ticker}" not found`);
    date("date", row.date);
    num("shares", row.shares);
    num("price", row.price);
    num("fees", row.fees);
  } else if (row.kind === "closed") {
    if (!idx.lower.includes(row.ticker.toLowerCase())) issues.push(`ticker "${row.ticker}" not found`);
    date("open date", row.openDate);
    date("close date", row.closeDate);
    num("shares", row.shares);
    num("open price", row.openPrice);
    num("close price", row.closePrice);
    num("result", row.realizedGain);
    num("fees", row.fees);
  } else {
    date("date", row.date);
    num("amount", row.amount);
  }
  if (!idx.lower.includes(row.currency.toLowerCase())) issues.push(`currency ${row.currency} not found`);
  return issues;
}

/* ------------------------------------------------------------------ */
/* Dedupe                                                               */
/* ------------------------------------------------------------------ */

export const FINANCING_TICKER = "Overnight financing";

export interface PreviewRow {
  /** Stable within the batch (r1, r2, …). */
  id: string;
  row: ExtractedRow;
  /** Pages the row was read from. */
  pages: string;
  /** Verifier reasons; non-empty = flagged, unselected by default. */
  issues: string[];
  /** Already in the book (or earlier in this batch) — never written twice. */
  duplicate: boolean;
  duplicateOf: "book" | "batch" | null;
}

export interface ExistingTrade {
  ticker: string;
  side: string;
  executedAt: Date;
  shares: number;
}

export interface ExistingLot {
  ticker: string;
  closeDate: Date | null;
  realizedGain: number | null;
}

const norm = (t: string) => t.trim().toUpperCase().replace(/\s+/g, " ");
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const sharesKey = (n: number) => Math.round(n * 1e6);

/** Trade key = ticker + side + day + shares; closed lot key = ticker + close day
 * (the brokerSync adoption rule); financing key = day + amount. */
export function rowKey(row: ExtractedRow): string {
  if (row.kind === "trade") return `t|${norm(row.ticker)}|${row.side}|${row.date}|${sharesKey(row.shares)}`;
  if (row.kind === "closed") return `c|${norm(row.ticker)}|${row.closeDate}`;
  return `f|${row.date}|${Math.round(row.amount * 100)}`;
}

export function dedupeRows(
  rows: Omit<PreviewRow, "duplicate" | "duplicateOf">[],
  existingTrades: ExistingTrade[],
  existingLots: ExistingLot[],
): PreviewRow[] {
  const book = new Set<string>();
  for (const t of existingTrades) {
    const side = t.side.toUpperCase() === "SELL" ? "SELL" : "BUY";
    book.add(`t|${norm(t.ticker)}|${side}|${isoOf(t.executedAt)}|${sharesKey(Math.abs(t.shares))}`);
  }
  for (const l of existingLots) {
    if (!l.closeDate) continue;
    if (norm(l.ticker) === norm(FINANCING_TICKER))
      book.add(`f|${isoOf(l.closeDate)}|${Math.round((l.realizedGain ?? 0) * 100)}`);
    else book.add(`c|${norm(l.ticker)}|${isoOf(l.closeDate)}`);
  }
  const seen = new Set<string>();
  return rows.map((r) => {
    const k = rowKey(r.row);
    const inBook = book.has(k);
    const inBatch = !inBook && seen.has(k);
    seen.add(k);
    return { ...r, duplicate: inBook || inBatch, duplicateOf: inBook ? "book" : inBatch ? "batch" : null };
  });
}

/** Rows you may confirm: selected ids that are not duplicates. */
export function rowsToWrite(preview: PreviewRow[], selectedIds: string[]): PreviewRow[] {
  const want = new Set(selectedIds);
  return preview.filter((r) => want.has(r.id) && !r.duplicate);
}

export interface PreviewStats {
  total: number;
  verified: number;
  flagged: number;
  duplicates: number;
}

export function previewStats(preview: PreviewRow[]): PreviewStats {
  return {
    total: preview.length,
    verified: preview.filter((r) => !r.issues.length && !r.duplicate).length,
    flagged: preview.filter((r) => r.issues.length > 0 && !r.duplicate).length,
    duplicates: preview.filter((r) => r.duplicate).length,
  };
}
