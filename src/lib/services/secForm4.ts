/* SEC Form 4 (insider transactions) — dependency-free reader + EDGAR fetch.
 *
 * Path: company_tickers.json (ticker → CIK) → submissions JSON (recent filings)
 * → each Form 4's raw ownership XML. The submissions `primaryDocument` of a
 * Form 4 is usually the XSL-rendered path ("xslF345X05/doc.xml"); the raw XML
 * sits at the same name without the xsl folder. When the name does not end in
 * .xml, the filing index (index.json) is read to find it.
 *
 * SEC rules: declared User-Agent (SEC_EDGAR_USER_AGENT, no default → "SEC not
 * configured"), ≤ 10 req/s — we space requests 150 ms and read at most 40
 * filings. Result cached in Redis 12 h per CIK. US filers only.
 */

import { deleteCache, getCached, setCache } from "./cache";
import { logger } from "../logger";

/* ------------------------------------------------------------------ */
/* Pure XML reader                                                     */
/* ------------------------------------------------------------------ */

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};
const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(amp|lt|gt|quot|apos);/g, (e) => ENTITIES[e])
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();

/** Inner XML of every <tag>…</tag> (non-nested use only). */
export function xmlBlocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g");
  return [...xml.matchAll(re)].map((m) => m[1]);
}

function first(xml: string, tag: string): string | null {
  return xmlBlocks(xml, tag)[0] ?? null;
}

/** Text of <tag><value>x</value></tag> or <tag>x</tag>; null when absent/empty. */
export function xmlValue(xml: string, tag: string): string | null {
  const block = first(xml, tag);
  if (block === null) return null;
  const inner = first(block, "value");
  const text = decode(inner ?? (block.includes("<") ? "" : block));
  return text === "" ? null : text;
}

const num = (s: string | null): number | null => {
  if (s === null) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

const truthy = (s: string | null) => s !== null && /^(1|true)$/i.test(s);

export interface InsiderTransaction {
  filingDate: string | null;
  accession: string | null;
  owner: string;
  role: string;
  security: string;
  date: string | null;
  /** SEC transaction code: P open-market buy, S open-market sale, A grant, M/X exercise, F tax withholding, G gift … */
  code: string;
  /** "A" acquired / "D" disposed. */
  acquiredDisposed: "A" | "D" | null;
  shares: number | null;
  price: number | null;
  value: number | null;
  sharesAfter: number | null;
  directIndirect: "D" | "I" | null;
  derivative: boolean;
  /** Under a Rule 10b5-1 trading plan (checkbox or a referenced footnote). */
  plan10b51: boolean;
}

export const CODE_LABELS: Record<string, string> = {
  P: "Open-market buy",
  S: "Open-market sale",
  A: "Grant / award",
  M: "Option exercise",
  X: "Option exercise",
  C: "Conversion",
  F: "Tax withholding",
  G: "Gift",
  D: "Disposed to issuer",
  J: "Other",
  W: "Will / inheritance",
};

function roleOf(rel: string | null): string {
  if (!rel) return "";
  const parts: string[] = [];
  if (truthy(xmlValue(rel, "isDirector"))) parts.push("Director");
  if (truthy(xmlValue(rel, "isOfficer"))) parts.push(xmlValue(rel, "officerTitle") || "Officer");
  if (truthy(xmlValue(rel, "isTenPercentOwner"))) parts.push("10% owner");
  if (truthy(xmlValue(rel, "isOther"))) parts.push(xmlValue(rel, "otherText") || "Other");
  return parts.join(", ");
}

/** Parse one Form 4 ownership document. Unknown/broken XML → []. */
export function parseForm4(
  xml: string,
  meta: { filingDate?: string | null; accession?: string | null } = {},
): InsiderTransaction[] {
  if (!xml || !/<ownershipDocument[\s>]/.test(xml)) return [];

  const owners = xmlBlocks(xml, "reportingOwner");
  const ownerNames = owners
    .map((o) => xmlValue(o, "rptOwnerName"))
    .filter((n): n is string => !!n);
  const owner = ownerNames.join(" / ") || "Unknown";
  const role = [...new Set(owners.map((o) => roleOf(first(o, "reportingOwnerRelationship"))).filter(Boolean))].join(
    " / ",
  );

  const footnotes = new Map<string, string>();
  for (const m of xml.matchAll(/<footnote\s+id="([^"]+)"\s*>([\s\S]*?)<\/footnote>/g)) {
    footnotes.set(m[1], decode(m[2]));
  }
  const docPlan = truthy(xmlValue(xml, "aff10b5One"));

  const read = (block: string, derivative: boolean): InsiderTransaction => {
    const refs = [...block.matchAll(/<footnoteId\s+id="([^"]+)"\s*\/?>/g)].map((m) => m[1]);
    const footPlan = refs.some((id) => /10b5-?1/i.test(footnotes.get(id) ?? ""));
    const shares = num(xmlValue(block, "transactionShares"));
    const price = num(xmlValue(block, "transactionPricePerShare"));
    const ad = xmlValue(block, "transactionAcquiredDisposedCode");
    const di = xmlValue(block, "directOrIndirectOwnership");
    return {
      filingDate: meta.filingDate ?? null,
      accession: meta.accession ?? null,
      owner,
      role,
      security: xmlValue(block, "securityTitle") ?? "",
      date: xmlValue(block, "transactionDate")?.slice(0, 10) ?? null,
      code: xmlValue(block, "transactionCode") ?? "",
      acquiredDisposed: ad === "A" || ad === "D" ? ad : null,
      shares,
      price: price !== null && price > 0 ? price : null,
      value: shares !== null && price !== null && price > 0 ? Math.round(shares * price * 100) / 100 : null,
      sharesAfter: num(xmlValue(block, "sharesOwnedFollowingTransaction")),
      directIndirect: di === "D" || di === "I" ? di : null,
      derivative,
      plan10b51: docPlan || footPlan,
    };
  };

  return [
    ...xmlBlocks(xml, "nonDerivativeTransaction").map((b) => read(b, false)),
    ...xmlBlocks(xml, "derivativeTransaction").map((b) => read(b, true)),
  ];
}

export interface SubmissionsRecent {
  form?: string[];
  accessionNumber?: string[];
  filingDate?: string[];
  primaryDocument?: string[];
}

export interface Form4Filing {
  accession: string;
  filingDate: string;
  primaryDocument: string;
}

/** The most recent original Form 4 filings (amendments skipped), newest first. */
export function pickForm4Filings(recent: SubmissionsRecent, cap = 40): Form4Filing[] {
  const out: Form4Filing[] = [];
  const n = recent.form?.length ?? 0;
  for (let i = 0; i < n && out.length < cap; i++) {
    if (recent.form![i] !== "4") continue;
    const accession = recent.accessionNumber?.[i];
    const filingDate = recent.filingDate?.[i];
    if (!accession || !filingDate) continue;
    out.push({ accession, filingDate, primaryDocument: recent.primaryDocument?.[i] ?? "" });
  }
  return out.sort((a, b) => (a.filingDate < b.filingDate ? 1 : -1));
}

/** Raw-XML file name from a submissions primaryDocument, or null when the index is needed. */
export function rawXmlName(primaryDocument: string): string | null {
  const name = primaryDocument.split("/").pop() ?? "";
  return /\.xml$/i.test(name) ? name : null;
}

export interface InsiderSummary {
  days: number;
  buys: number;
  sells: number;
  sharesBought: number;
  sharesSold: number;
  valueBought: number;
  valueSold: number;
  /** valueBought − valueSold (open-market P/S only). */
  netValue: number;
  netShares: number;
}

/** Net open-market activity (codes P and S only — grants, exercises and tax
 * withholding are not decisions to buy or sell) over the last `days`. */
export function summarizeInsiders(
  rows: InsiderTransaction[],
  today: Date,
  days = 90,
): InsiderSummary {
  const cutoff = new Date(today.getTime() - days * 86_400_000).toISOString().slice(0, 10);
  const s: InsiderSummary = {
    days,
    buys: 0,
    sells: 0,
    sharesBought: 0,
    sharesSold: 0,
    valueBought: 0,
    valueSold: 0,
    netValue: 0,
    netShares: 0,
  };
  for (const r of rows) {
    if (r.derivative || !r.date || r.date < cutoff) continue;
    if (r.code === "P") {
      s.buys++;
      s.sharesBought += r.shares ?? 0;
      s.valueBought += r.value ?? 0;
    } else if (r.code === "S") {
      s.sells++;
      s.sharesSold += r.shares ?? 0;
      s.valueSold += r.value ?? 0;
    }
  }
  s.valueBought = Math.round(s.valueBought);
  s.valueSold = Math.round(s.valueSold);
  s.netValue = s.valueBought - s.valueSold;
  s.netShares = s.sharesBought - s.sharesSold;
  return s;
}

/** Tickers SEC can answer for: plain US symbols (BRK-B ok; .L / ^ / = no). */
export function isUsSymbol(ticker: string): boolean {
  return /^[A-Z][A-Z0-9-]{0,9}$/.test(ticker.toUpperCase()) && !/[.^=]/.test(ticker);
}

/* ------------------------------------------------------------------ */
/* EDGAR fetch                                                          */
/* ------------------------------------------------------------------ */

/** Same env + rule as risk/data.ts secUserAgent (kept local so this module
 * stays free of the Prisma import chain). */
function secUserAgent(): string | null {
  const v = process.env.SEC_EDGAR_USER_AGENT?.trim();
  return v ? v : null;
}

const SPACING_MS = 150;
const CACHE_TTL = 12 * 60 * 60;
let lastSecCall = 0;

async function secFetch(url: string, ua: string, kind: "json" | "text"): Promise<unknown> {
  const wait = lastSecCall + SPACING_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastSecCall = Date.now();
  const res = await fetch(url, {
    headers: { "User-Agent": ua, Accept: kind === "json" ? "application/json" : "application/xml,text/xml" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`SEC HTTP ${res.status}`);
  return kind === "json" ? res.json() : res.text();
}

async function cikFor(ticker: string, ua: string): Promise<number | null> {
  const key = "sec:cikmap:v1";
  let map = await getCached<Record<string, number>>(key);
  if (!map) {
    const j = (await secFetch("https://www.sec.gov/files/company_tickers.json", ua, "json")) as Record<
      string,
      { cik_str: number; ticker: string }
    >;
    map = {};
    for (const r of Object.values(j)) map[r.ticker.toUpperCase()] = r.cik_str;
    await setCache(key, map, 24 * 60 * 60);
  }
  return map[ticker.toUpperCase()] ?? null;
}

export type InsidersResult =
  | { available: false; reason: string }
  | {
      available: true;
      cik: number;
      filingsRead: number;
      filingsFailed: number;
      transactions: InsiderTransaction[];
      summary90d: InsiderSummary;
      fetchedAt: string;
      source: "SEC EDGAR Form 4";
    };

/** `refresh` drops the 12 h cache entry first and re-reads EDGAR — the Retry
 * button after a partial (deadline-capped) read. */
export async function getInsiders(ticker: string, opts: { refresh?: boolean } = {}): Promise<InsidersResult> {
  const symbol = ticker.toUpperCase();
  if (!isUsSymbol(symbol)) return { available: false, reason: "n/a — US filers only" };
  const ua = secUserAgent();
  if (!ua) return { available: false, reason: "SEC not configured (SEC_EDGAR_USER_AGENT)" };

  const cik = await cikFor(symbol, ua);
  if (!cik) return { available: false, reason: "n/a — US filers only (no SEC CIK for this ticker)" };

  const cacheKey = `sec:form4:${cik}`;
  if (opts.refresh) await deleteCache(cacheKey);
  const cached = opts.refresh ? null : await getCached<Extract<InsidersResult, { available: true }>>(cacheKey);
  if (cached) return { ...cached, summary90d: summarizeInsiders(cached.transactions, new Date()) };

  const cik10 = String(cik).padStart(10, "0");
  const subs = (await secFetch(`https://data.sec.gov/submissions/CIK${cik10}.json`, ua, "json")) as {
    filings?: { recent?: SubmissionsRecent };
  };
  const filings = pickForm4Filings(subs.filings?.recent ?? {}, 40);

  const transactions: InsiderTransaction[] = [];
  let failed = 0;
  // Up to 81 sequential SEC calls at 20 s each — cap the whole read;
  // filings not reached count as failed, so the page says the list is incomplete.
  const deadline = Date.now() + 60_000;
  for (const f of filings) {
    if (Date.now() > deadline) {
      failed++;
      continue;
    }
    const accPath = f.accession.replace(/-/g, "");
    const base = `https://www.sec.gov/Archives/edgar/data/${cik}/${accPath}`;
    try {
      let name = rawXmlName(f.primaryDocument);
      if (!name) {
        const idx = (await secFetch(`${base}/index.json`, ua, "json")) as {
          directory?: { item?: { name: string }[] };
        };
        name = idx.directory?.item?.map((i) => i.name).find((n) => /\.xml$/i.test(n)) ?? null;
      }
      if (!name) {
        failed++;
        continue;
      }
      const xml = (await secFetch(`${base}/${name}`, ua, "text")) as string;
      transactions.push(...parseForm4(xml, { filingDate: f.filingDate, accession: f.accession }));
    } catch (err) {
      failed++;
      logger.warn("Form 4 read failed", {
        cik,
        accession: f.accession,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  transactions.sort((a, b) => ((a.date ?? "") < (b.date ?? "") ? 1 : -1));
  const result: Extract<InsidersResult, { available: true }> = {
    available: true,
    cik,
    filingsRead: filings.length - failed,
    filingsFailed: failed,
    transactions,
    summary90d: summarizeInsiders(transactions, new Date()),
    fetchedAt: new Date().toISOString(),
    source: "SEC EDGAR Form 4",
  };
  // Do not pin a mostly-failed read for 12 h.
  if (failed <= filings.length / 2) await setCache(cacheKey, result, CACHE_TTL);
  return result;
}
