/** Build the book the risk views analyse — READ ONLY on every source table.
 *
 * - "actual": positions across your portfolios, valued at the latest
 *             stored close; each line carries the age of its price and of the
 *             position mirror, because the manual mirrors go stale. */

import { prisma } from "@/lib/prisma";
import {
  PROXIES,
  canonicalTicker,
  instrumentFor,
  proxyForLine,
  sleeveForTheme,
  SLEEVES,
  type ProxyKey,
} from "./instruments";
import { normalizeCurrency, unitValue, type Series } from "./series";
import { listingCurrency, quoteSymbol, samePrice, sameListing } from "../listing";
import type { LoadedSeries } from "./data";

export type BookKind = "actual";

/** Sleeve order for the book. */
const SLEEVE_ORDER = Object.values(SLEEVES);

export interface BookLine {
  key: string;
  /** Ticker as the source shows it (null = cash / unlisted). */
  ticker: string | null;
  label: string;
  sleeve: string;
  value: number;
  /** Fraction of book value. */
  weight: number;
  /** Yahoo symbol carrying the price history (null = cash). */
  priceSymbol: string | null;
  proxy: ProxyKey;
  aliasNote?: string;
  /** Actual book only: where the value came from and how old it is. */
  valuation?: {
    shares: number;
    source: "latest close" | "mirror price" | "cost basis";
    priceDate: string | null;
    mirrorAsOf: string;
    accounts: string[];
    /** Per account: shares or a CFD (no shares). */
    parts?: { account: string; shares: number; hold: "shares" | "cfd" }[];
  };
}

export interface Book {
  kind: BookKind;
  /** The currency of every value in the book: the user's base currency. */
  currency: string;
  name: string;
  totalValue: number;
  lines: BookLine[];
  /** Sleeve order, by value. */
  sleeves: string[];
  notes: string[];
  /** The oldest position mirror date. */
  asOf: string;
}

/** Price symbols the book needs. */
export function bookSymbols(book: Book): string[] {
  return book.lines.map((l) => l.priceSymbol).filter((s): s is string => !!s);
}

export function proxySymbols(): string[] {
  return Object.values(PROXIES)
    .map((p) => p.symbol)
    .filter((s): s is string => !!s);
}

/** Positions → book. Needs the loaded series to value lines at the latest close. */
export async function loadActualBook(
  userId: string,
  priceOf: (symbol: string) => LoadedSeries | undefined,
  fx: Map<string, Series>,
  base: string = "EUR",
): Promise<Book | null> {
  const portfolios = await prisma.portfolio.findMany({
    where: { userId },
    include: { positions: true, trades: { select: { ticker: true, currency: true }, distinct: ["ticker"] } },
    orderBy: { createdAt: "asc" },
  });
  const holdOf = (p: { name: string; source: string | null }): "shares" | "cfd" =>
    /cfd/i.test(p.name) || /cfd/i.test(p.source ?? "") ? "cfd" : "shares";
  const positions = portfolios.flatMap((p) =>
    p.positions.map((x) => ({ ...x, listing: listingCurrency(x, p.trades), portfolioName: p.name, mirrorAsOf: p.updatedAt, hold: holdOf(p) })),
  );
  if (!positions.length) return null;

  /** Base-currency value of one unit of `ccy` (on `date`, or the latest rate). */
  const baseRate = (ccy: string, date: string | null): number | null => unitValue(fx, ccy, base, date);

  type Agg = {
    ticker: string;
    shares: number;
    fallbackValue: number;
    accounts: string[];
    mirrorAsOf: Date;
    sector: string | null;
    usedCost: boolean;
    parts: { account: string; shares: number; hold: "shares" | "cfd" }[];
    listing: string | null;
    brokerPrice: number | null;
  };
  const byTicker = new Map<string, Agg>();
  const notes: string[] = [];
  for (const p of positions) {
    const key = canonicalTicker(quoteSymbol(p.ticker, p.listing));
    // Fallback value in the base currency if no stored close: mirror price, then cost basis.
    // A synced row has the broker's own value; else the mirror price or cost, pence as pounds / 100.
    const own = normalizeCurrency(p.currency);
    const rate = baseRate(p.valueCurrency ?? own.ccy, null);
    const px = p.currentPrice ?? p.avgCost;
    const inOwn = p.valueCurrency && p.marketValue !== null ? p.marketValue : p.shares * px * own.scale;
    const fallback = rate ? inOwn * rate : 0;
    const a = byTicker.get(key);
    if (a) {
      a.shares += p.shares;
      a.fallbackValue += fallback;
      a.accounts.push(p.portfolioName);
      if (p.mirrorAsOf < a.mirrorAsOf) a.mirrorAsOf = p.mirrorAsOf;
      if (p.currentPrice == null) a.usedCost = true;
      a.parts.push({ account: p.portfolioName, shares: p.shares, hold: p.hold });
    } else {
      byTicker.set(key, {
        ticker: key,
        shares: p.shares,
        fallbackValue: fallback,
        accounts: [p.portfolioName],
        mirrorAsOf: p.mirrorAsOf,
        sector: p.sector,
        usedCost: p.currentPrice == null,
        parts: [{ account: p.portfolioName, shares: p.shares, hold: p.hold }],
        listing: p.listing,
        brokerPrice: p.valueCurrency ? p.currentPrice : null,
      });
    }
    if (p.currentPrice == null && !priceOf(instrumentFor(key).priceSymbol)) {
      notes.push(`${p.ticker} (${p.portfolioName}): no mirror price and no stored close — valued at cost.`);
    }
  }

  const raw = [...byTicker.values()].map((a) => {
    const inst = instrumentFor(a.ticker);
    const loaded = priceOf(inst.priceSymbol);
    let value = a.fallbackValue;
    let source: "latest close" | "mirror price" | "cost basis" = a.usedCost ? "cost basis" : "mirror price";
    let priceDate: string | null = null;
    if (loaded && loaded.lastClose != null && sameListing(loaded.currency, a.listing) && (!a.listing || samePrice(loaded.lastClose, loaded.currency, a.brokerPrice, a.listing))) {
      const rate = baseRate(loaded.currency, loaded.lastCloseDate);
      if (rate) {
        value = a.shares * loaded.lastClose * rate;
        source = "latest close";
        priceDate = loaded.lastCloseDate;
      }
    }
    const sleeve = sleeveForTheme(inst.theme);
    return { a, inst, value, source, priceDate, sleeve };
  });
  const total = raw.reduce((s, r) => s + r.value, 0);
  const sleeveOrder = [...new Set([...SLEEVE_ORDER, ...raw.map((r) => r.sleeve)])].filter((s) =>
    raw.some((r) => r.sleeve === s),
  );
  const lines: BookLine[] = raw
    .sort((x, y) => sleeveOrder.indexOf(x.sleeve) - sleeveOrder.indexOf(y.sleeve) || y.value - x.value)
    .map((r) => ({
      key: `pos:${r.a.ticker}`,
      ticker: r.a.ticker,
      label: r.a.accounts.length > 1 ? `${r.a.ticker} · ${r.a.accounts.join(" + ")}` : `${r.a.ticker} · ${r.a.accounts[0]}`,
      sleeve: r.sleeve,
      value: r.value,
      weight: total !== 0 ? r.value / total : 0,
      priceSymbol: r.inst.priceSymbol,
      proxy: proxyForLine(r.a.ticker, r.sleeve),
      aliasNote: r.inst.aliasNote,
      valuation: {
        shares: r.a.shares,
        source: r.source,
        priceDate: r.priceDate,
        mirrorAsOf: r.a.mirrorAsOf.toISOString(),
        accounts: r.a.accounts,
        parts: r.a.parts,
      },
    }));
  const oldest = new Date(Math.min(...raw.map((r) => r.a.mirrorAsOf.getTime())));
  notes.unshift(
    `Share counts come from the manual broker mirrors, last edited ${oldest.toISOString().slice(0, 10)}. CFD lines count at full notional.`,
  );
  return {
    kind: "actual",
    currency: base,
    name: "Actual holdings (broker mirrors)",
    totalValue: total,
    lines,
    sleeves: sleeveOrder,
    notes,
    asOf: oldest.toISOString(),
  };
}

/** Price symbols + tickers of your positions (before valuation). */
export async function positionTickers(userId: string): Promise<{ tickers: string[]; symbols: string[] }> {
  const rows = await prisma.portfolio.findMany({
    where: { userId },
    select: {
      positions: { select: { ticker: true, currency: true, valueCurrency: true } },
      trades: { select: { ticker: true, currency: true }, distinct: ["ticker"] },
    },
  });
  const tickers = [
    ...new Set(rows.flatMap((p) => p.positions.map((x) => canonicalTicker(quoteSymbol(x.ticker, listingCurrency(x, p.trades)))))),
  ];
  return { tickers, symbols: tickers.map((t) => instrumentFor(t).priceSymbol) };
}
