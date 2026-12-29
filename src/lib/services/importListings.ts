/* Which listing an imported holding is, from the ISIN in the broker's file.
 *
 * The bare ticker is read as the US listing. A share that is not American by its ISIN can trade elsewhere under the
 * same letters (a London line quoted in dollars), so it is looked up by its ISIN: the listing that carries the ticker
 * and trades in the same currency. A dollar line that cannot be matched is renamed to "TICKER (ISIN)", which no quote
 * answers to: it shows without a price instead of with another share's. */

import { getQuote, searchByIsin } from "./yahooFinance";
import { toMajorCurrency } from "./fxUnits";
import { sameListing } from "./listing";
import type { ParsedImport } from "./portfolioImport";

export async function listingSymbol(ticker: string, isin: string, currency: string): Promise<string | null> {
  const wanted = ticker.replace(/\.$/, "").replace(".", "-").toUpperCase();
  const candidates = (await searchByIsin(isin)).filter((s) => s.toUpperCase() === wanted || s.toUpperCase().startsWith(`${wanted}.`));
  for (const symbol of candidates) {
    const quote = await getQuote(symbol);
    if (quote && sameListing(quote.currency, currency)) return symbol.toUpperCase() === wanted ? ticker : symbol;
  }
  return null;
}

/** Renames the tickers of an import to the listing they are. Returns the holdings that could not be matched. */
export async function resolveListings(parsed: ParsedImport): Promise<{ parsed: ParsedImport; unmatched: string[] }> {
  const names = new Map<string, string>();
  const unmatched: string[] = [];
  for (const [ticker, isin] of Object.entries(parsed.isins ?? {})) {
    const currency = parsed.trades.find((t) => t.ticker === ticker)?.currency ?? "";
    // American shares are what the bare ticker means; pound and pence lines are London (listing.ts).
    if (!currency || isin.startsWith("US") || toMajorCurrency(currency).code === "GBP") continue;
    const symbol = await listingSymbol(ticker, isin, currency);
    if (symbol) names.set(ticker, symbol);
    else if (toMajorCurrency(currency).code === "USD") {
      names.set(ticker, `${ticker} (${isin})`);
      unmatched.push(ticker);
    }
    // Another currency needs no new name: the US quote is in dollars and is refused for it.
  }
  const rename = <T extends { ticker: string }>(rows: T[]) => rows.map((r) => ({ ...r, ticker: names.get(r.ticker) ?? r.ticker }));
  return {
    parsed: { ...parsed, positions: rename(parsed.positions), trades: rename(parsed.trades), closedLots: parsed.closedLots && rename(parsed.closedLots) },
    unmatched,
  };
}
