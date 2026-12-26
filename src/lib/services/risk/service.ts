/** Orchestration for the risk API routes: build your book, make sure
 * the data exists (starting a background backfill when it does not), compute,
 * and cache the result in Redis keyed by book + data version.
 *
 * Never blocks on the network: if prices are missing the caller gets a
 * `pending` payload with refresh progress and the page polls. */

import { prisma } from "@/lib/prisma";
import { getCached, setCache } from "@/lib/services/cache";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import {
  loadActualBook,
  positionTickers,
  proxySymbols,
  type Book,
  type BookKind,
} from "./book";
import {
  dataStatus,
  loadEvents,
  loadFx,
  loadLookthrough,
  loadSeries,
  refreshProgress,
  startRefresh,
  type RefreshPlan,
} from "./data";
import { computeExposure, type ExposureResult } from "./exposure";
import { computeEvents, type EventsResult } from "./events";
import { computeRiskSheet, computeStress, type EngineInput, type ScenarioInput } from "./engine";
import { SLEEVES, canonicalTicker, instrumentFor } from "./instruments";
import type { DataState, PendingPayload, RefreshStatus, RiskSheet, StressResult } from "./types";

const CACHE_TTL = 12 * 3600;
const CACHE_VERSION = "v3";

export const DEFAULT_SCENARIO = {
  name: "Companies −30 / Index funds −20 / Crypto −50",
  shocks: { [SLEEVES.companies]: -30, [SLEEVES.index]: -20, [SLEEVES.crypto]: -50 },
};

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Everything the refresh job should fetch for this user (holdings + proxies). */
export async function refreshPlanFor(userId: string): Promise<RefreshPlan> {
  const pos = await positionTickers(userId);
  const tickers = [...new Set(pos.tickers.map(canonicalTicker))];
  const insts = tickers.map((t) => instrumentFor(t));
  return {
    prices: [...new Set([...insts.map((i) => i.priceSymbol), ...proxySymbols()])],
    events: insts
      .filter((i) => i.earnings || i.distributes)
      .map((i) => ({ symbol: i.priceSymbol, earnings: !!i.earnings })),
    lookthrough: insts.filter((i) => i.lookthrough).map((i) => i.priceSymbol),
  };
}

export async function kickRefresh(userId: string, force = false): Promise<RefreshStatus> {
  return startRefresh(await refreshPlanFor(userId), force);
}

interface Loaded {
  book: Book;
  input: EngineInput;
  data: DataState;
  stamp: string;
}

type LoadResult = { ok: true; value: Loaded } | { ok: false; pending: PendingPayload };

async function load(userId: string, _kind: BookKind): Promise<LoadResult> {
  const refresh = refreshProgress();
  const pos = await positionTickers(userId);
  const symbols = [...new Set([...pos.symbols, ...proxySymbols()])];

  const data = await dataStatus(symbols);
  if (data.missing.length) {
    // First visit (or a new ticker): backfill in the background, answer now.
    const r = refresh.state === "running" ? refresh : await kickRefresh(userId);
    return { ok: false, pending: { pending: true, reason: "backfilling", data, refresh: r } };
  }
  // Stale but present: compute on what is stored, refresh behind the scenes.
  if (data.stale.length && refresh.state !== "running") void kickRefresh(userId).catch(() => undefined);

  const series = await loadSeries(symbols);
  const base = await getBaseCurrency(userId);
  const currencies = [...new Set([...series.values()].map((s) => s.currency)), "USD", base];
  const fx = await loadFx(currencies);
  // A base currency chosen a moment ago may have no ECB rates stored yet: fetch them, answer "pending".
  if (base !== "EUR" && !fx.get(base)?.dates.length) {
    const r = refresh.state === "running" ? refresh : await kickRefresh(userId);
    return { ok: false, pending: { pending: true, reason: "backfilling", data, refresh: r } };
  }
  const book = await loadActualBook(userId, (s) => series.get(s), fx, base);
  if (!book) return { ok: false, pending: { pending: true, reason: "no_book", data, refresh } };
  const events = await loadEvents(symbols);
  const stamp = fnv(
    JSON.stringify([
      book.lines.map((l) => [l.key, l.ticker, l.sleeve, Math.round(l.value * 100)]),
      base,
      data.refreshedAt,
      data.oldest,
    ]),
  );
  return {
    ok: true,
    value: { book: book, input: { book: book, series, fx, events, base, today: new Date().toISOString().slice(0, 10) }, data, stamp },
  };
}

export async function getRiskSheet(
  userId: string,
  kind: BookKind,
): Promise<{ ready: true; sheet: RiskSheet; data: DataState; refresh: RefreshStatus } | { ready: false; pending: PendingPayload }> {
  const res = await load(userId, kind);
  if (!res.ok) return { ready: false, pending: res.pending };
  const { input, data, stamp } = res.value;
  const key = `risk:sheet:${CACHE_VERSION}:${userId}:${kind}:${stamp}`;
  let sheet = await getCached<RiskSheet>(key);
  if (!sheet) {
    sheet = computeRiskSheet(input);
    await setCache(key, sheet, CACHE_TTL);
  }
  return { ready: true, sheet, data, refresh: refreshProgress() };
}

/** The your hypothetical scenarios; seeds the default one the first time. */
export async function listScenarios(userId: string): Promise<ScenarioInput[]> {
  let rows = await prisma.stressScenario.findMany({ where: { userId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  if (!rows.length) {
    await prisma.stressScenario.create({
      data: { userId, name: DEFAULT_SCENARIO.name, shocks: DEFAULT_SCENARIO.shocks, sortOrder: 0 },
    });
    rows = await prisma.stressScenario.findMany({ where: { userId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  }
  return rows.map((r) => ({ id: r.id, name: r.name, shocks: (r.shocks as Record<string, number>) ?? {} }));
}

export async function getStress(
  userId: string,
  kind: BookKind,
  basis: "own" | "proxy",
): Promise<{ ready: true; stress: StressResult; data: DataState; refresh: RefreshStatus } | { ready: false; pending: PendingPayload }> {
  const res = await load(userId, kind);
  if (!res.ok) return { ready: false, pending: res.pending };
  const { input, data, stamp } = res.value;
  const scenarios = await listScenarios(userId);
  const key = `risk:stress:${CACHE_VERSION}:${userId}:${kind}:${basis}:${stamp}:${fnv(JSON.stringify(scenarios))}`;
  let stress = await getCached<StressResult>(key);
  if (!stress) {
    stress = computeStress(input, basis, scenarios);
    await setCache(key, stress, CACHE_TTL);
  }
  return { ready: true, stress, data, refresh: refreshProgress() };
}

type Ready<K extends string, T> = { ready: true; data: DataState; refresh: RefreshStatus } & Record<K, T>;
type NotReady = { ready: false; pending: PendingPayload };

/** Exposure after ETF look-through for your book. */
export async function getExposure(userId: string, kind: BookKind): Promise<Ready<"exposure", ExposureResult & { book: RiskSheet["book"] }> | NotReady> {
  const res = await load(userId, kind);
  if (!res.ok) return { ready: false, pending: res.pending };
  const { book, data, stamp } = res.value;
  const etfs = book.lines.filter((l) => l.ticker && instrumentFor(l.ticker).lookthrough).map((l) => l.priceSymbol!);
  const look = await loadLookthrough(etfs);
  const ltStamp = look.reduce((m, r) => Math.max(m, r.asOf.getTime()), 0);
  const key = `risk:exposure:${CACHE_VERSION}:${userId}:${kind}:${stamp}:${ltStamp}`;
  let exposure = await getCached<ExposureResult & { book: RiskSheet["book"] }>(key);
  if (!exposure) {
    exposure = {
      ...computeExposure({ lines: book.lines, lookthrough: look, base: book.currency }),
      book: { kind: book.kind, currency: book.currency, name: book.name, totalValue: book.totalValue, asOf: book.asOf, notes: book.notes, sleeves: book.sleeves },
    };
    await setCache(key, exposure, CACHE_TTL);
  }
  return { ready: true, exposure, data, refresh: refreshProgress() };
}

/** Earnings + dividends over the next 12 months with the amounts at stake. */
export async function getEvents(userId: string, kind: BookKind): Promise<Ready<"events", EventsResult & { book: RiskSheet["book"] }> | NotReady> {
  const res = await load(userId, kind);
  if (!res.ok) return { ready: false, pending: res.pending };
  const { book, input, data, stamp } = res.value;
  const evStamp = [...(input.events?.values() ?? [])].reduce((m, e) => Math.max(m, Date.parse(e.fetchedAt) || 0), 0);
  const secStamp = [...(input.events?.values() ?? [])].reduce((m, e) => Math.max(m, Date.parse(e.payload.secFetchedAt ?? "") || 0), 0);
  const key = `risk:events:${CACHE_VERSION}:${userId}:${kind}:${stamp}:${evStamp}:${secStamp}:${input.today}`;
  let events = await getCached<EventsResult & { book: RiskSheet["book"] }>(key);
  if (!events) {
    events = {
      ...computeEvents({
        lines: book.lines,
        events: input.events ?? new Map(),
        series: input.series,
        fx: input.fx,
        today: input.today,
        base: book.currency,
      }),
      book: { kind: book.kind, currency: book.currency, name: book.name, totalValue: book.totalValue, asOf: book.asOf, notes: book.notes, sleeves: book.sleeves },
    };
    await setCache(key, events, CACHE_TTL);
  }
  return { ready: true, events, data, refresh: refreshProgress() };
}

/** Status for the refresh endpoint: progress + freshness of your symbols. */
export async function refreshStatusFor(userId: string): Promise<{ refresh: RefreshStatus; data: DataState }> {
  const plan = await refreshPlanFor(userId);
  return { refresh: refreshProgress(), data: await dataStatus(plan.prices) };
}
