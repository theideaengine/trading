/** Journal I/O: executions → FIFO round-trips (tradeJournal) joined to the
 * user's journal entries (plan, tags, notes) and daily bars (MAE/MFE, R).
 * Shared by GET /api/trades/journal and /api/trades/journal/replay. */

import { prisma } from "@/lib/prisma";
import { buildJournal, type ClosedTrade, type JournalStats, type OpenLot } from "./tradeJournal";
import { excursions, rExpectancy, rMultiple, signature, type DailyBar, type Excursions } from "./journalMetrics";
import { ensureDaily, loadBars } from "./risk/data";
import { instrumentFor } from "./risk/instruments";
import { getRate } from "./forex";
import { isMinorUnit } from "./fxUnits";

export interface JournalEntryView {
  id: string;
  portfolioId: string;
  ticker: string;
  entryDate: string;
  exitDate: string | null;
  direction: "long" | "short";
  plannedStop: number | null;
  plannedTarget: number | null;
  tags: string[];
  notes: string | null;
  hasScreenshot: boolean;
}

export interface EnrichedTrade extends ClosedTrade {
  signature: string;
  portfolioName: string;
  priceSymbol: string;
  entry: JournalEntryView | null;
  rMultiple: number | null;
  excursions: Excursions | null;
}

export interface EnrichedJournal {
  closedTrades: EnrichedTrade[];
  openLots: (OpenLot & { signature: string; entry: JournalEntryView | null; portfolioName: string })[];
  unmatched: JournalEntryView[];
  stats: JournalStats & { rExpectancy: number | null; rCount: number };
  tags: string[];
  priceData: { fetched: string[]; failed: { symbol: string; error: string }[]; pending: string[] };
  bars: Map<string, DailyBar[]>;
}

const day = (iso: string) => iso.slice(0, 10);

export async function loadJournal(userId: string, opts: { fetchPrices?: boolean } = {}): Promise<EnrichedJournal> {
  const [trades, entries, books] = await Promise.all([
    prisma.trade.findMany({
      where: { portfolio: { userId } },
      orderBy: { executedAt: "asc" },
      select: { portfolioId: true, ticker: true, side: true, shares: true, price: true, fees: true, executedAt: true, currency: true },
    }),
    prisma.journalEntry.findMany({ where: { userId } }),
    prisma.portfolio.findMany({ where: { userId }, select: { id: true, name: true } }),
  ]);
  const bookName = new Map(books.map((b) => [b.id, b.name]));
  // Totals are shown in USD: convert each currency once (null rate = left out and counted).
  const major = (c: string) => (isMinorUnit(c) ? c : c.toUpperCase());
  const ccys = [...new Set(trades.map((t) => major((t.currency || "").trim())).filter(Boolean))];
  const usdRates = new Map<string, number | null>();
  await Promise.all(ccys.map(async (c) => usdRates.set(c, c === "USD" ? 1 : await getRate(c, "USD").catch(() => null))));
  const { closedTrades, openLots, stats } = buildJournal(trades, (c) => usdRates.get(major(c)) ?? null);

  const views = new Map<string, JournalEntryView>();
  for (const e of entries) {
    const v: JournalEntryView = {
      id: e.id,
      portfolioId: e.portfolioId,
      ticker: e.ticker,
      entryDate: e.entryDate.toISOString(),
      exitDate: e.exitDate ? e.exitDate.toISOString() : null,
      direction: e.direction === "short" ? "short" : "long",
      plannedStop: e.plannedStop,
      plannedTarget: e.plannedTarget,
      tags: e.tags,
      notes: e.notes,
      hasScreenshot: !!e.screenshot,
    };
    views.set(signature(e.portfolioId, e.ticker, e.entryDate, v.direction), v);
  }

  const symOf = (t: string) => instrumentFor(t).priceSymbol;
  const today = new Date().toISOString().slice(0, 10);
  const priceData =
    opts.fetchPrices === false || !closedTrades.length
      ? { fetched: [], failed: [], pending: [] }
      : await ensureDaily(closedTrades.map((t) => ({ symbol: symOf(t.ticker), until: today })));

  const earliest = closedTrades.reduce((m, t) => (day(t.entryDate) < m ? day(t.entryDate) : m), today);
  // 60 calendar days of warm-up before the first entry for ATR(14).
  const from = new Date(Date.parse(`${earliest}T00:00:00Z`) - 60 * 86_400_000).toISOString().slice(0, 10);
  const bars = closedTrades.length
    ? await loadBars([...new Set(closedTrades.map((t) => symOf(t.ticker)))], from)
    : new Map<string, DailyBar[]>();

  const used = new Set<string>();
  const enriched: EnrichedTrade[] = closedTrades.map((t) => {
    const sig = signature(t.portfolioId, t.ticker, t.entryDate, t.direction);
    const entry = views.get(sig) ?? null;
    if (entry) used.add(sig);
    const sym = symOf(t.ticker);
    return {
      ...t,
      signature: sig,
      portfolioName: bookName.get(t.portfolioId) ?? "",
      priceSymbol: sym,
      entry,
      rMultiple: rMultiple(t.entryPrice, t.exitPrice, entry?.plannedStop, t.direction),
      excursions: excursions(bars.get(sym) ?? [], t.entryPrice, t.direction, {
        entryDay: day(t.entryDate),
        exitDay: day(t.exitDate),
        exit: t.exitPrice,
        stop: entry?.plannedStop,
      }),
    };
  });
  const open = openLots.map((l) => {
    const sig = signature(l.portfolioId, l.ticker, l.entryDate, l.direction);
    const entry = views.get(sig) ?? null;
    if (entry) used.add(sig);
    return { ...l, signature: sig, entry, portfolioName: bookName.get(l.portfolioId) ?? "" };
  });
  // An entry whose round-trip no longer exists (trade date edited, trade deleted) is
  // listed, never deleted.
  const unmatched = [...views.entries()].filter(([sig]) => !used.has(sig)).map(([, v]) => v);
  const rx = rExpectancy(enriched.map((t) => t.rMultiple));
  const tags = [...new Set(entries.flatMap((e) => e.tags))].sort();

  return {
    closedTrades: enriched,
    openLots: open,
    unmatched,
    stats: { ...stats, rExpectancy: rx.avgR, rCount: rx.count },
    tags,
    priceData,
    bars,
  };
}
