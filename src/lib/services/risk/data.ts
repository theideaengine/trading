/** Risk-views data layer: Yahoo daily history + ECB reference rates + Yahoo
 * calendar/look-through, cached in Postgres (price_daily, price_series,
 * fx_daily_ecb, event_cache, etf_lookthrough).
 *
 * The DB holds the feed as delivered (only the GBp → GBP /100 fix applied);
 * cleaning (unit switches, bad launch prints) happens on load in `series.ts`,
 * so a cleaning rule can change without a refetch. */

import YahooFinance from "yahoo-finance2";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { BASE_CURRENCIES } from "@/lib/currencies";
import { cleanBars, normalizeCurrency, type CleanNote, type RawBar, type Series } from "./series";
import { CURRENCY_OVERRIDE, ISSUER_ALIASES, instrumentFor, type Kind } from "./instruments";

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey", "ripHistorical"] });

const ECB_URL = (ccy: string) =>
  `https://data-api.ecb.europa.eu/service/data/EXR/D.${encodeURIComponent(ccy)}.EUR.SP00.A?format=csvdata`;

/** A symbol is refetched when its last refresh is older than this. */
export const STALE_HOURS = 20;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* Fetchers                                                            */
/* ------------------------------------------------------------------ */

export interface FetchedHistory {
  bars: RawBar[];
  currency: string;
  scale: number;
  /** Cash dividends per share in the quote currency (after the GBp fix). */
  dividends: { date: string; amount: number }[];
}

/** Full daily history (period1 = epoch) from Yahoo chart, exchange-local dates. */
/** The part of yahoo-finance2's chart() result we read. Typed locally because
 * `validateResult: false` (needed: ^990100-USD-STRD has meta.currency = null
 * and fails the library schema) makes the call return `unknown`. */
interface ChartShape {
  meta: { currency?: string | null; gmtoffset?: number | null };
  quotes?: {
    date: Date | string;
    close?: number | null;
    adjclose?: number | null;
    high?: number | null;
    low?: number | null;
  }[];
  events?: {
    dividends?:
      | { date: Date | string | number; amount?: number | null }[]
      | Record<string, { date: Date | string | number; amount?: number | null }>;
  };
}

function toMs(d: Date | string | number): number {
  if (d instanceof Date) return d.getTime();
  if (typeof d === "number") return d < 1e12 ? d * 1000 : d;
  return new Date(d).getTime();
}

export async function fetchYahooDaily(symbol: string): Promise<FetchedHistory> {
  const r = (await yf.chart(
    symbol,
    { period1: new Date(0), period2: new Date(), interval: "1d", events: "div|split" },
    { validateResult: false },
  )) as unknown as ChartShape;
  const meta = r.meta ?? {};
  const rawCcy = meta.currency || CURRENCY_OVERRIDE[symbol] || "";
  if (!rawCcy) throw new Error(`Yahoo returned no currency for ${symbol}`);
  const { ccy, scale } = normalizeCurrency(rawCcy);
  const off = (meta.gmtoffset ?? 0) * 1000;
  const bars: RawBar[] = [];
  for (const q of r.quotes ?? []) {
    const t = q.date instanceof Date ? q.date.getTime() : new Date(q.date).getTime();
    if (!Number.isFinite(t)) continue;
    const date = new Date(t + off).toISOString().slice(0, 10);
    const close = q.close != null ? q.close * scale : null;
    bars.push({
      date,
      close,
      adjclose: q.adjclose != null ? q.adjclose * scale : null,
      high: q.high != null && q.high > 0 ? q.high * scale : null,
      low: q.low != null && q.low > 0 ? q.low * scale : null,
    });
  }
  const rawDivs = r.events?.dividends;
  const divList = Array.isArray(rawDivs) ? rawDivs : rawDivs ? Object.values(rawDivs) : [];
  const dividends = divList
    .map((d) => {
      const t = toMs(d.date);
      return Number.isFinite(t) && d.amount != null && d.amount > 0
        ? { date: new Date(t + off).toISOString().slice(0, 10), amount: d.amount * scale }
        : null;
    })
    .filter((d): d is { date: string; amount: number } => !!d)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { bars, currency: ccy, scale, dividends };
}

/** ECB reference rates, units of `ccy` per 1 EUR, all history (since 1999). */
export async function fetchEcb(ccy: string): Promise<{ dates: string[]; values: number[] }> {
  const res = await fetch(ECB_URL(ccy), {
    headers: { Accept: "text/csv", "User-Agent": "trading-desk/1.0" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`ECB ${ccy} HTTP ${res.status}`);
  return parseEcbCsv(await res.text());
}

/** Parse the ECB SDMX csvdata format (header row; TIME_PERIOD + OBS_VALUE). */
export function parseEcbCsv(csv: string): { dates: string[]; values: number[] } {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length);
  if (lines.length < 2) return { dates: [], values: [] };
  const header = splitCsvLine(lines[0]);
  const ti = header.indexOf("TIME_PERIOD");
  const vi = header.indexOf("OBS_VALUE");
  if (ti < 0 || vi < 0) return { dates: [], values: [] };
  const pts: [string, number][] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const d = cols[ti];
    const v = Number(cols[vi]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d ?? "") && Number.isFinite(v) && v > 0) pts.push([d, v]);
  }
  pts.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { dates: pts.map((p) => p[0]), values: pts.map((p) => p[1]) };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (ch === "," && !q) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** event_cache.payload — written by three producers and MERGED key by key
 * (calendar step, price step → dividends, SEC step → secReports), so every
 * field may be missing: read through the helpers, never assume. */
export interface EventPayload {
  /** Upcoming earnings dates (ISO datetime), first = next. */
  earningsDates?: string[];
  isEarningsDateEstimate?: boolean | null;
  /** Next ex-dividend date (ISO date) if in the future at fetch time. */
  exDividendDate?: string | null;
  /** Next dividend payment date (ISO date) if in the future at fetch time. */
  dividendDate?: string | null;
  dividendRate?: number | null;
  /** Past report timestamps (ISO datetime, UTC) from Yahoo — last 4 quarters. */
  reported?: { reportedAt: string; period: string }[];
  /** Past cash dividends per share (quote currency), from the chart feed. */
  dividends?: { date: string; amount: number }[];
  /** SEC EDGAR 8-K item 2.02 (results of operations) filings, US filers. */
  secReports?: { accepted: string; filingDate: string }[];
  secCik?: number | null;
  secFetchedAt?: string | null;
}

export async function fetchEvents(symbol: string, wantEarnings: boolean): Promise<EventPayload> {
  const modules = wantEarnings
    ? (["calendarEvents", "earnings", "summaryDetail"] as const)
    : (["calendarEvents", "summaryDetail"] as const);
  const r = (await yf.quoteSummary(symbol, { modules: [...modules] }, { validateResult: false })) as unknown as {
    calendarEvents?: {
      earnings?: { earningsDate?: (string | Date)[]; isEarningsDateEstimate?: boolean };
      exDividendDate?: string | Date;
      dividendDate?: string | Date;
    };
    earnings?: { earningsChart?: { quarterly?: { date?: string; reportedDate?: number | string | Date }[] } };
    summaryDetail?: { exDividendDate?: string | Date; dividendRate?: number };
  };
  const iso = (x: string | Date | undefined | null) => {
    if (!x) return null;
    const d = x instanceof Date ? x : new Date(x);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  };
  const now = Date.now();
  const exRaw = iso(r.calendarEvents?.exDividendDate ?? r.summaryDetail?.exDividendDate ?? null);
  const payRaw = iso(r.calendarEvents?.dividendDate ?? null);
  // The library coerces reportedDate to a Date; the raw feed has epoch seconds.
  const reported = (r.earnings?.earningsChart?.quarterly ?? [])
    .map((q) => {
      const v = q.reportedDate;
      const at = typeof v === "number" ? (v > 0 ? new Date(v * 1000).toISOString() : null) : iso(v ?? null);
      return at ? { reportedAt: at, period: q.date ?? "" } : null;
    })
    .filter((x): x is { reportedAt: string; period: string } => !!x);
  return {
    earningsDates: (r.calendarEvents?.earnings?.earningsDate ?? [])
      .map((d) => iso(d))
      .filter((d): d is string => !!d)
      .sort(),
    isEarningsDateEstimate: r.calendarEvents?.earnings?.isEarningsDateEstimate ?? null,
    exDividendDate: exRaw && new Date(exRaw).getTime() >= now - 86_400_000 ? exRaw.slice(0, 10) : null,
    dividendDate: payRaw && new Date(payRaw).getTime() >= now - 86_400_000 ? payRaw.slice(0, 10) : null,
    dividendRate: r.summaryDetail?.dividendRate ?? null,
    reported,
  };
}

export interface LookthroughRow {
  kind: "holding" | "sector";
  holding: string;
  name: string | null;
  weight: number;
}

export async function fetchLookthrough(symbol: string): Promise<LookthroughRow[]> {
  const r = (await yf.quoteSummary(symbol, { modules: ["topHoldings"] }, { validateResult: false })) as unknown as {
    topHoldings?: {
      holdings?: { symbol?: string; holdingName?: string; holdingPercent?: number }[];
      sectorWeightings?: Record<string, number>[];
    };
  };
  const out: LookthroughRow[] = [];
  for (const h of r.topHoldings?.holdings ?? []) {
    if (!h.symbol || !(typeof h.holdingPercent === "number")) continue;
    const alias = ISSUER_ALIASES[h.symbol.toUpperCase()];
    out.push({
      kind: "holding",
      holding: h.symbol.toUpperCase(),
      name: alias?.name ?? h.holdingName ?? null,
      weight: h.holdingPercent,
    });
  }
  for (const s of r.topHoldings?.sectorWeightings ?? []) {
    for (const [k, v] of Object.entries(s)) {
      if (typeof v === "number") out.push({ kind: "sector", holding: k, name: null, weight: v });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

function kindOf(symbol: string): Kind {
  return instrumentFor(symbol).kind;
}

/** Replace a symbol's stored history with a fresh full fetch (idempotent). */
/** A download can list one day twice (the last bar is often repeated with the newest quote). One row per day, the later bar wins, order kept. */
export function lastBarPerDate<T extends { date: string }>(bars: T[]): T[] {
  const byDate = new Map<string, T>();
  for (const b of bars) byDate.set(b.date, b);
  return [...byDate.values()];
}

export async function storeHistory(symbol: string, h: FetchedHistory): Promise<{ rows: number; notes: CleanNote[] }> {
  const rows = lastBarPerDate(h.bars.filter((b) => b.close != null && Number.isFinite(b.close) && (b.close as number) > 0));
  const dates = rows.map((b) => b.date);
  const closes = rows.map((b) => b.close as number);
  const adj = rows.map((b) => (b.adjclose != null && Number.isFinite(b.adjclose) ? b.adjclose : null));
  const fin = (v: number | null | undefined) => (v != null && Number.isFinite(v) && v > 0 ? v : null);
  const highs = rows.map((b) => fin(b.high));
  const lows = rows.map((b) => fin(b.low));
  const { series, notes } = cleanBars(rows, kindOf(symbol));
  await prisma.$transaction([
    prisma.$executeRaw`DELETE FROM price_daily WHERE ticker = ${symbol}`,
    prisma.$executeRaw`
      INSERT INTO price_daily (ticker, date, close, adjclose, high, low, currency)
      SELECT ${symbol}, t.d::date, t.c, t.a, t.h, t.l, ${h.currency}
      FROM unnest(${dates}::text[], ${closes}::float8[], ${adj}::float8[], ${highs}::float8[], ${lows}::float8[]) AS t(d, c, a, h, l)
      ON CONFLICT (ticker, date) DO UPDATE SET close = EXCLUDED.close, adjclose = EXCLUDED.adjclose,
        high = EXCLUDED.high, low = EXCLUDED.low, currency = EXCLUDED.currency`,
    prisma.priceSeries.upsert({
      where: { ticker: symbol },
      create: {
        ticker: symbol,
        currency: h.currency,
        firstDate: series.dates.length ? new Date(`${series.dates[0]}T00:00:00Z`) : null,
        lastDate: series.dates.length ? new Date(`${series.dates[series.dates.length - 1]}T00:00:00Z`) : null,
        rows: rows.length,
        notes: notes as unknown as object,
        error: null,
        refreshedAt: new Date(),
      },
      update: {
        currency: h.currency,
        firstDate: series.dates.length ? new Date(`${series.dates[0]}T00:00:00Z`) : null,
        lastDate: series.dates.length ? new Date(`${series.dates[series.dates.length - 1]}T00:00:00Z`) : null,
        rows: rows.length,
        notes: notes as unknown as object,
        error: null,
        refreshedAt: new Date(),
      },
    }),
  ]);
  if (h.dividends.length) {
    const since = new Date(Date.now() - 6 * 365.25 * 86_400_000).toISOString().slice(0, 10);
    await mergeEventPayload(symbol, { dividends: h.dividends.filter((d) => d.date >= since) }, false);
  }
  return { rows: rows.length, notes };
}

/** Merge keys into event_cache.payload (JSONB `||`). Only the calendar step
 * stamps fetched_at; the other producers leave it (a new row gets epoch, so the
 * calendar step still treats it as due). */
export async function mergeEventPayload(symbol: string, patch: Partial<EventPayload>, stampFetched: boolean) {
  const json = JSON.stringify(patch);
  if (stampFetched) {
    await prisma.$executeRaw`
      INSERT INTO event_cache (ticker, payload, fetched_at)
      VALUES (${symbol}, ${json}::jsonb, (now() AT TIME ZONE 'UTC'))
      ON CONFLICT (ticker) DO UPDATE SET payload = event_cache.payload || EXCLUDED.payload, fetched_at = EXCLUDED.fetched_at`;
  } else {
    await prisma.$executeRaw`
      INSERT INTO event_cache (ticker, payload, fetched_at)
      VALUES (${symbol}, ${json}::jsonb, 'epoch')
      ON CONFLICT (ticker) DO UPDATE SET payload = event_cache.payload || EXCLUDED.payload`;
  }
}

/* ------------------------------------------------------------------ */
/* SEC EDGAR: 8-K item 2.02 acceptance times = earnings release times   */
/* ------------------------------------------------------------------ */

/** SEC requires a declared User-Agent with a contact. Read from the setting
 * SEC_EDGAR_USER_AGENT; no default — without it SEC is skipped and the
 * events view falls back to Yahoo's last four report dates. */
export function secUserAgent(): string | null {
  const v = process.env.SEC_EDGAR_USER_AGENT?.trim();
  return v ? v : null;
}

async function secGet<T>(url: string, ua: string): Promise<T> {
  const res = await fetch(url, {
    headers: { "User-Agent": ua, Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`SEC HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchSecCikMap(ua: string): Promise<Map<string, number>> {
  const j = await secGet<Record<string, { cik_str: number; ticker: string }>>(
    "https://www.sec.gov/files/company_tickers.json",
    ua,
  );
  return new Map(Object.values(j).map((r) => [r.ticker.toUpperCase(), r.cik_str]));
}

/** Pick the 8-K filings that carry item 2.02 out of a submissions `recent` block. */
export function parseSecEarnings(recent: {
  form?: string[];
  items?: string[];
  acceptanceDateTime?: string[];
  filingDate?: string[];
}): { accepted: string; filingDate: string }[] {
  const out: { accepted: string; filingDate: string }[] = [];
  const n = recent.form?.length ?? 0;
  for (let i = 0; i < n; i++) {
    if (recent.form![i] !== "8-K") continue;
    const items = (recent.items?.[i] ?? "").split(",").map((x) => x.trim());
    if (!items.includes("2.02")) continue;
    const acc = recent.acceptanceDateTime?.[i];
    const fd = recent.filingDate?.[i];
    if (acc && fd) out.push({ accepted: acc, filingDate: fd });
  }
  // One per release day (an 8-K/A or a same-day second filing would double count).
  const byDay = new Map<string, { accepted: string; filingDate: string }>();
  for (const r of out) if (!byDay.has(r.filingDate) || r.accepted < byDay.get(r.filingDate)!.accepted) byDay.set(r.filingDate, r);
  return [...byDay.values()].sort((a, b) => (a.accepted < b.accepted ? -1 : 1));
}

export async function fetchSecEarnings(cik: number, ua: string) {
  const j = await secGet<{ filings?: { recent?: Parameters<typeof parseSecEarnings>[0] } }>(
    `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`,
    ua,
  );
  return parseSecEarnings(j.filings?.recent ?? {});
}

async function markError(symbol: string, error: string) {
  await prisma.priceSeries.upsert({
    where: { ticker: symbol },
    create: { ticker: symbol, error, rows: 0, refreshedAt: new Date() },
    update: { error, refreshedAt: new Date() },
  });
}

export async function storeFx(ccy: string, s: { dates: string[]; values: number[] }) {
  await prisma.$transaction([
    prisma.$executeRaw`DELETE FROM fx_daily_ecb WHERE currency = ${ccy}`,
    prisma.$executeRaw`
      INSERT INTO fx_daily_ecb (currency, date, per_eur)
      SELECT ${ccy}, t.d::date, t.v FROM unnest(${s.dates}::text[], ${s.values}::float8[]) AS t(d, v)
      ON CONFLICT (currency, date) DO UPDATE SET per_eur = EXCLUDED.per_eur`,
  ]);
}

/* ------------------------------------------------------------------ */
/* Loaders                                                             */
/* ------------------------------------------------------------------ */

export interface LoadedSeries {
  symbol: string;
  currency: string;
  /** Cleaned local-currency series (adjclose-preferred). */
  series: Series;
  /** Raw last close (local currency) + its date — for valuation. */
  lastClose: number | null;
  lastCloseDate: string | null;
  notes: CleanNote[];
  refreshedAt: string | null;
  error: string | null;
}

/** Load cleaned series for many symbols in one round trip. Missing symbols are
 * simply absent from the map — callers flag them. */
export async function loadSeries(symbols: string[]): Promise<Map<string, LoadedSeries>> {
  const out = new Map<string, LoadedSeries>();
  const syms = [...new Set(symbols.filter(Boolean))];
  if (!syms.length) return out;
  const [rows, meta] = await Promise.all([
    prisma.$queryRaw<{ ticker: string; currency: string; d: string[]; c: number[]; a: (number | null)[] }[]>`
      SELECT ticker, max(currency) AS currency,
             array_agg(to_char(date, 'YYYY-MM-DD') ORDER BY date) AS d,
             array_agg(close ORDER BY date) AS c,
             array_agg(adjclose ORDER BY date) AS a
      FROM price_daily WHERE ticker = ANY(${syms}::text[]) GROUP BY ticker`,
    prisma.priceSeries.findMany({ where: { ticker: { in: syms } } }),
  ]);
  const metaBy = new Map(meta.map((m) => [m.ticker, m]));
  for (const r of rows) {
    const bars: RawBar[] = r.d.map((date, i) => ({ date, close: r.c[i], adjclose: r.a[i] }));
    const { series, notes } = cleanBars(bars, kindOf(r.ticker));
    const m = metaBy.get(r.ticker);
    out.set(r.ticker, {
      symbol: r.ticker,
      currency: r.currency,
      series,
      lastClose: r.c.length ? r.c[r.c.length - 1] : null,
      lastCloseDate: r.d.length ? r.d[r.d.length - 1] : null,
      notes,
      refreshedAt: m?.refreshedAt ? m.refreshedAt.toISOString() : null,
      error: m?.error ?? null,
    });
  }
  // Symbols that only have an error row.
  for (const m of meta) {
    if (!out.has(m.ticker) && m.error) {
      out.set(m.ticker, {
        symbol: m.ticker,
        currency: m.currency ?? "",
        series: { dates: [], values: [] },
        lastClose: null,
        lastCloseDate: null,
        notes: [],
        refreshedAt: m.refreshedAt.toISOString(),
        error: m.error,
      });
    }
  }
  return out;
}

export async function loadFx(currencies: string[]): Promise<Map<string, Series>> {
  const out = new Map<string, Series>();
  const ccys = [...new Set(currencies.filter((c) => c && c !== "EUR"))];
  if (!ccys.length) return out;
  const rows = await prisma.$queryRaw<{ currency: string; d: string[]; v: number[] }[]>`
    SELECT currency, array_agg(to_char(date, 'YYYY-MM-DD') ORDER BY date) AS d, array_agg(per_eur ORDER BY date) AS v
    FROM fx_daily_ecb WHERE currency = ANY(${ccys}::text[]) GROUP BY currency`;
  for (const r of rows) out.set(r.currency, { dates: r.d, values: r.v });
  return out;
}

export async function loadEvents(symbols: string[]): Promise<Map<string, { payload: EventPayload; fetchedAt: string }>> {
  const rows = await prisma.eventCache.findMany({ where: { ticker: { in: [...new Set(symbols)] } } });
  return new Map(
    rows.map((r) => [r.ticker, { payload: r.payload as unknown as EventPayload, fetchedAt: r.fetchedAt.toISOString() }]),
  );
}

export async function loadLookthrough(etfs: string[]) {
  return prisma.etfLookthrough.findMany({ where: { etf: { in: [...new Set(etfs)] } } });
}

/* ------------------------------------------------------------------ */
/* Refresh job (background, idempotent, one at a time per process)     */
/* ------------------------------------------------------------------ */

export interface RefreshPlan {
  /** Price-history symbols (plan/holdings + proxies). */
  prices: string[];
  /** Symbols to fetch calendarEvents for, with whether they report earnings. */
  events: { symbol: string; earnings: boolean }[];
  /** ETFs to fetch top holdings for. */
  lookthrough: string[];
}

export interface RefreshProgress {
  state: "idle" | "running" | "done" | "error";
  startedAt: string | null;
  finishedAt: string | null;
  total: number;
  done: number;
  current: string | null;
  skipped: number;
  failures: { item: string; error: string }[];
  notes: string[];
}

const g = globalThis as unknown as {
  __riskRefresh?: { promise: Promise<void> | null; progress: RefreshProgress };
};
if (!g.__riskRefresh) {
  g.__riskRefresh = {
    promise: null,
    progress: { state: "idle", startedAt: null, finishedAt: null, total: 0, done: 0, current: null, skipped: 0, failures: [], notes: [] },
  };
}

export function refreshProgress(): RefreshProgress {
  const pr = g.__riskRefresh!.progress;
  return { ...pr, failures: [...pr.failures], notes: [...(pr.notes ?? [])] };
}

async function isFresh(symbols: string[], table: "price" | "event"): Promise<Set<string>> {
  const cutoff = new Date(Date.now() - STALE_HOURS * 3600_000);
  if (table === "price") {
    const rows = await prisma.priceSeries.findMany({
      where: { ticker: { in: symbols }, refreshedAt: { gte: cutoff }, error: null, rows: { gt: 0 } },
      select: { ticker: true },
    });
    return new Set(rows.map((r) => r.ticker));
  }
  const rows = await prisma.eventCache.findMany({
    where: { ticker: { in: symbols }, fetchedAt: { gte: cutoff } },
    select: { ticker: true },
  });
  return new Set(rows.map((r) => r.ticker));
}

/** Start (or join) the background refresh. Returns immediately. */
export function startRefresh(plan: RefreshPlan, force = false): RefreshProgress {
  const st = g.__riskRefresh!;
  if (st.promise) return refreshProgress();
  st.progress = {
    state: "running",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    total: 0,
    done: 0,
    current: "checking cache",
    skipped: 0,
    failures: [],
    notes: [],
  };
  st.promise = runRefresh(plan, force)
    .then(() => {
      st.progress.state = "done";
    })
    .catch((e) => {
      st.progress.state = "error";
      st.progress.failures.push({ item: "refresh", error: e instanceof Error ? e.message : String(e) });
      logger.error("Risk refresh failed", { error: e instanceof Error ? e.message : String(e) });
    })
    .finally(() => {
      st.progress.finishedAt = new Date().toISOString();
      st.progress.current = null;
      st.promise = null;
    });
  return refreshProgress();
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    await sleep(2000);
    try {
      return await fn();
    } catch {
      throw e;
    }
  }
}

async function runRefresh(plan: RefreshPlan, force: boolean): Promise<void> {
  const p = g.__riskRefresh!.progress;
  const prices = [...new Set(plan.prices)];
  const events = plan.events.filter((e, i, a) => a.findIndex((x) => x.symbol === e.symbol) === i);
  const etfs = [...new Set(plan.lookthrough)];

  const freshPrices = force ? new Set<string>() : await isFresh(prices, "price");
  const freshEvents = force ? new Set<string>() : await isFresh(events.map((e) => e.symbol), "event");
  const todoPrices = prices.filter((s) => !freshPrices.has(s));
  const todoEvents = events.filter((e) => !freshEvents.has(e.symbol));
  // Look-through changes slowly: refetch when older than 7 days.
  const ltCut = new Date(Date.now() - 7 * 86_400_000);
  const ltFresh = force
    ? new Set<string>()
    : new Set(
        (
          await prisma.etfLookthrough.findMany({
            where: { etf: { in: etfs }, asOf: { gte: ltCut } },
            select: { etf: true },
            distinct: ["etf"],
          })
        ).map((r) => r.etf),
      );
  const todoLt = etfs.filter((e) => !ltFresh.has(e));

  // SEC: US-listed earnings reporters whose 8-K list is older than 7 days.
  const ua = secUserAgent();
  const secCandidates = events.filter((e) => e.earnings && /^[A-Z]{1,5}$/.test(e.symbol)).map((e) => e.symbol);
  const secCut = Date.now() - 7 * 86_400_000;
  const existing = new Map(
    (await prisma.eventCache.findMany({ where: { ticker: { in: secCandidates } } })).map((r) => [
      r.ticker,
      r.payload as unknown as EventPayload,
    ]),
  );
  const todoSec = ua
    ? secCandidates.filter((s) => {
        const at = existing.get(s)?.secFetchedAt;
        return force || !at || Date.parse(at) < secCut;
      })
    : [];
  if (!ua && secCandidates.length)
    p.notes.push("SEC EDGAR skipped: SEC_EDGAR_USER_AGENT is not set — past earnings dates fall back to Yahoo (last 4 reports).");

  p.skipped =
    prices.length - todoPrices.length + (events.length - todoEvents.length) + (etfs.length - todoLt.length) + (secCandidates.length - todoSec.length);
  // +1 for the FX step.
  p.total = todoPrices.length + 1 + todoEvents.length + todoLt.length + todoSec.length;

  const currencies = new Set<string>();
  for (const sym of todoPrices) {
    p.current = `price history ${sym}`;
    try {
      const h = await withRetry(() => fetchYahooDaily(sym));
      await storeHistory(sym, h);
      currencies.add(h.currency);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      p.failures.push({ item: sym, error: msg.slice(0, 200) });
      await markError(sym, msg.slice(0, 500)).catch(() => undefined);
    }
    p.done++;
    await sleep(300);
  }

  // FX: every non-EUR currency any stored series is quoted in, plus every base currency.
  p.current = "ECB reference rates";
  const stored = await prisma.priceSeries.findMany({
    where: { ticker: { in: prices } },
    select: { currency: true },
  });
  for (const s of stored) if (s.currency) currencies.add(s.currency);
  for (const c of BASE_CURRENCIES) currencies.add(c); // every base currency a user can pick
  const fxFresh = force
    ? new Set<string>()
    : new Set(
        (
          await prisma.$queryRaw<{ currency: string }[]>`
            SELECT currency FROM fx_daily_ecb GROUP BY currency
            HAVING max(date) >= (current_date - interval '4 days')`
        ).map((r) => r.currency),
      );
  for (const ccy of currencies) {
    if (ccy === "EUR" || !ccy || fxFresh.has(ccy)) continue;
    try {
      const s = await withRetry(() => fetchEcb(ccy));
      if (s.dates.length) await storeFx(ccy, s);
      else p.failures.push({ item: `ECB ${ccy}`, error: "no observations" });
    } catch (e) {
      p.failures.push({ item: `ECB ${ccy}`, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
    }
  }
  p.done++;

  for (const ev of todoEvents) {
    p.current = `calendar ${ev.symbol}`;
    try {
      const payload = await withRetry(() => fetchEvents(ev.symbol, ev.earnings));
      await mergeEventPayload(ev.symbol, payload, true);
    } catch (e) {
      p.failures.push({ item: `calendar ${ev.symbol}`, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
    }
    p.done++;
    await sleep(250);
  }

  for (const etf of todoLt) {
    p.current = `look-through ${etf}`;
    try {
      const rows = await withRetry(() => fetchLookthrough(etf));
      if (rows.length) {
        const asOf = new Date();
        await prisma.$transaction([
          prisma.etfLookthrough.deleteMany({ where: { etf } }),
          prisma.etfLookthrough.createMany({ data: rows.map((r) => ({ etf, ...r, asOf })) }),
        ]);
      } else {
        p.failures.push({ item: `look-through ${etf}`, error: "Yahoo returned no holdings" });
      }
    } catch (e) {
      p.failures.push({ item: `look-through ${etf}`, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
    }
    p.done++;
    await sleep(250);
  }

  let cikMap: Map<string, number> | null = null;
  for (const sym of todoSec) {
    p.current = `SEC filings ${sym}`;
    try {
      let cik = existing.get(sym)?.secCik ?? null;
      if (!cik) {
        if (!cikMap) cikMap = await withRetry(() => fetchSecCikMap(ua!));
        cik = cikMap.get(sym) ?? null;
      }
      const reports = cik ? await withRetry(() => fetchSecEarnings(cik!, ua!)) : [];
      await mergeEventPayload(sym, { secCik: cik, secReports: reports, secFetchedAt: new Date().toISOString() }, false);
    } catch (e) {
      p.failures.push({ item: `SEC ${sym}`, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
    }
    p.done++;
    await sleep(150); // SEC fair access: well under 10 requests / second
  }
}

/** Freshness summary for a set of symbols (for the status line). */
export async function dataStatus(symbols: string[]) {
  const rows = await prisma.priceSeries.findMany({ where: { ticker: { in: [...new Set(symbols)] } } });
  const by = new Map(rows.map((r) => [r.ticker, r]));
  const missing = symbols.filter((s) => !by.get(s) || (by.get(s)!.rows === 0 && !by.get(s)!.error));
  const failed = rows.filter((r) => r.error && r.rows === 0).map((r) => ({ symbol: r.ticker, error: r.error }));
  const cutoff = Date.now() - STALE_HOURS * 3600_000;
  const stale = rows.filter((r) => r.refreshedAt.getTime() < cutoff).map((r) => r.ticker);
  const refreshedAt = rows.length ? new Date(Math.max(...rows.map((r) => r.refreshedAt.getTime()))).toISOString() : null;
  const oldest = rows.length ? new Date(Math.min(...rows.map((r) => r.refreshedAt.getTime()))).toISOString() : null;
  return { missing, failed, stale, refreshedAt, oldest };
}

/* ------------------------------------------------------------------ */
/* Journal / replay: daily bars with the high-low range    */
/* ------------------------------------------------------------------ */

export interface BarNeed {
  /** Yahoo price symbol (instrumentFor(t).priceSymbol). */
  symbol: string;
  /** Bars are needed up to this day (YYYY-MM-DD). */
  until: string;
}

/** Fetch history for symbols that are missing, carry no high/low yet (rows
 * stored before the columns existed) or end before `until`. Sequential with
 * 250 ms spacing, capped per call so a page load stays bounded; the rest are
 * returned as `pending` and picked up on the next call. */
export async function ensureDaily(
  needs: BarNeed[],
  max = 8,
): Promise<{ fetched: string[]; failed: { symbol: string; error: string }[]; pending: string[] }> {
  const want = new Map<string, string>();
  for (const n of needs) {
    if (!n.symbol) continue;
    const prev = want.get(n.symbol);
    if (!prev || n.until > prev) want.set(n.symbol, n.until);
  }
  const syms = [...want.keys()];
  const out = { fetched: [] as string[], failed: [] as { symbol: string; error: string }[], pending: [] as string[] };
  if (!syms.length) return out;
  const have = await prisma.$queryRaw<{ ticker: string; hi_last: string | null }[]>`
    SELECT ticker, to_char(max(date) FILTER (WHERE high IS NOT NULL), 'YYYY-MM-DD') AS hi_last
    FROM price_daily WHERE ticker = ANY(${syms}::text[]) GROUP BY ticker`;
  const errored = new Map(
    (
      await prisma.priceSeries.findMany({
        where: { ticker: { in: syms }, error: { not: null }, refreshedAt: { gte: new Date(Date.now() - STALE_HOURS * 3600_000) } },
        select: { ticker: true, error: true },
      })
    ).map((r) => [r.ticker, r.error ?? "fetch failed"]),
  );
  const last = new Map(have.map((h) => [h.ticker, h.hi_last]));
  const today = new Date().toISOString().slice(0, 10);
  const todo = syms.filter((s) => {
    if (errored.has(s)) {
      out.failed.push({ symbol: s, error: errored.get(s)!.slice(0, 200) });
      return false;
    }
    const hl = last.get(s);
    // A bar for `until` may not exist (weekend/holiday): accept the last bar if it is within 4 days.
    const need = want.get(s)! > today ? today : want.get(s)!;
    return !hl || Date.parse(hl) < Date.parse(need) - 4 * 86_400_000;
  });
  for (const [i, sym] of todo.entries()) {
    if (i >= max) {
      out.pending.push(sym);
      continue;
    }
    try {
      await storeHistory(sym, await withRetry(() => fetchYahooDaily(sym)));
      out.fetched.push(sym);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      out.failed.push({ symbol: sym, error: msg.slice(0, 200) });
      await markError(sym, msg.slice(0, 500)).catch(() => undefined);
    }
    await sleep(250);
  }
  return out;
}

/** Raw daily bars (quote currency, not dividend-adjusted — fills are raw
 * prices) from `from` on. A missing high/low falls back to the close. */
export async function loadBars(
  symbols: string[],
  from: string,
): Promise<Map<string, { date: string; high: number; low: number; close: number }[]>> {
  const out = new Map<string, { date: string; high: number; low: number; close: number }[]>();
  const syms = [...new Set(symbols.filter(Boolean))];
  if (!syms.length) return out;
  const rows = await prisma.$queryRaw<{ ticker: string; d: string; h: number | null; l: number | null; c: number }[]>`
    SELECT ticker, to_char(date, 'YYYY-MM-DD') AS d, high AS h, low AS l, close AS c
    FROM price_daily WHERE ticker = ANY(${syms}::text[]) AND date >= ${from}::date
    ORDER BY ticker, date`;
  for (const r of rows) {
    if (!out.has(r.ticker)) out.set(r.ticker, []);
    const hi = r.h ?? r.c;
    const lo = r.l ?? r.c;
    out.get(r.ticker)!.push({ date: r.d, high: Math.max(hi, r.c), low: Math.min(lo, r.c), close: r.c });
  }
  return out;
}
