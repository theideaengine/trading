/* Past prices in the user's base currency, for a value curve that adds up holdings from several markets.
 *
 * Every close is converted with the exchange rate of its own day (Yahoo daily rates). A day without a close, because that
 * exchange was shut, keeps the last one: a missing price counted as zero would draw a crash that never happened. */

import { getHistoricalPrices } from "./yahooFinance";
import { getListedQuote } from "./listedQuote";
import { toMajorCurrency } from "./fxUnits";

export interface DayValue {
  date: string; // YYYY-MM-DD
  close: number;
}

/** Units of the base currency per 1 unit of a currency on a day. */
export type DayRate = (day: string) => number;

/** A lookup of the last value on or before a day; a day before the first value gets the first one. Null without values. */
export function valueOnDay(points: DayValue[]): ((day: string) => number) | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return (day) => {
    let lo = 0;
    let hi = sorted.length - 1;
    let hit = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid].date <= day) {
        hit = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return sorted[hit].close;
  };
}

/** One close in the base currency for every day in `days`, from the ticker's first close on. */
export function closesInBase(bars: DayValue[], days: string[], rate: DayRate): Map<string, number> {
  const out = new Map<string, number>();
  const close = valueOnDay(bars);
  if (!close) return out;
  const first = bars.reduce((min, b) => (b.date < min ? b.date : min), bars[0].date);
  for (const day of days) if (day >= first) out.set(day, close(day) * rate(day));
  return out;
}

/** The daily rates of each currency into `base`. A currency Yahoo has no rate for is left out of the map. */
export async function dayRates(currencies: Iterable<string>, base: string): Promise<Map<string, DayRate>> {
  const out = new Map<string, DayRate>();
  await Promise.all(
    [...new Set(currencies)].map(async (currency) => {
      const { code, toMajor } = toMajorCurrency(currency); // pence are pounds / 100
      if (code === base) {
        out.set(currency, () => toMajor);
        return;
      }
      // Five years, so that older purchases find the rate of their own day too.
      const rate = valueOnDay(await getHistoricalPrices(`${code}${base}=X`, "5y"));
      if (rate) out.set(currency, (day) => rate(day) * toMajor);
    }),
  );
  return out;
}

interface TradeLike {
  ticker: string;
  price: number;
  fees: number;
  currency: string;
  executedAt: Date;
}
interface PositionLike {
  ticker: string;
  avgCost: number;
  currency: string;
}

export interface BookInBase<T, P> {
  trades: T[];
  positions: P[];
  /** ticker -> day -> close in the base currency */
  prices: Map<string, Map<string, number>>;
  /** Tickers left out because a currency has no rate: never counted 1:1. */
  excluded: string[];
}

/** Trades, average costs and closes of one portfolio, all in `base`. */
export async function bookInBase<T extends TradeLike, P extends PositionLike>(
  book: { trades: T[]; positions: P[]; bars: Map<string, DayValue[]>; days: string[] },
  base: string,
): Promise<BookInBase<T, P>> {
  const tickers = [...new Set([...book.positions, ...book.trades].map((x) => x.ticker))];
  const own = new Map<string, string>();
  for (const x of [...book.trades, ...book.positions]) own.set(x.ticker, x.currency);
  // Trades keep the currency they were made in, which is the one the share trades in.
  const quotes = await Promise.all(tickers.map((t) => getListedQuote(t, book.trades.find((x) => x.ticker === t)?.currency)));
  // The closes are in the currency of the listing, which can differ from the one the purchase was booked in.
  const listing = new Map(tickers.map((t, i) => [t, quotes[i]?.currency || own.get(t) || "USD"]));
  const rates = await dayRates([...listing.values(), ...[...book.trades, ...book.positions].map((x) => x.currency)], base);

  const missing = new Set<string>();
  tickers.forEach((t, i) => {
    // No quote of this listing: its closes would be another share's.
    const booked = book.trades.find((x) => x.ticker === t)?.currency;
    if (!rates.has(listing.get(t)!) || (!quotes[i] && booked)) missing.add(t);
  });
  for (const x of [...book.trades, ...book.positions]) if (!rates.has(x.currency)) missing.add(x.ticker);

  const today = new Date().toISOString().slice(0, 10);
  const prices = new Map<string, Map<string, number>>();
  for (const t of tickers) {
    if (!missing.has(t)) prices.set(t, closesInBase(book.bars.get(t) ?? [], book.days, rates.get(listing.get(t)!)!));
  }
  return {
    trades: book.trades
      .filter((t) => !missing.has(t.ticker))
      .map((t) => {
        const rate = rates.get(t.currency)!(t.executedAt.toISOString().slice(0, 10));
        return { ...t, price: t.price * rate, fees: t.fees * rate };
      }),
    positions: book.positions.filter((p) => !missing.has(p.ticker)).map((p) => ({ ...p, avgCost: p.avgCost * rates.get(p.currency)!(today) })),
    prices,
    excluded: [...missing].sort(),
  };
}
