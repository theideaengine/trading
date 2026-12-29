/* Which listing a holding is — pure, no I/O.
 *
 * Brokers name a share by its bare ticker. Yahoo's bare ticker is the US listing, so a London line priced that way
 * would take the price of the American receipt (one BP receipt is six BP shares). The currency the holding trades in
 * tells the listings apart. */

import { toMajorCurrency } from "./fxUnits";

/** The Yahoo symbol of a holding: pound and pence lines trade in London, which Yahoo marks ".L". */
export function quoteSymbol(ticker: string, listingCcy?: string | null): string {
  const t = ticker.trim();
  if (!listingCcy || toMajorCurrency(listingCcy).code !== "GBP") return t;
  // Only plain tickers ("BP", "BP.", "BT.A"): one that already names an exchange stays as it is.
  if (/\.L$/i.test(t) || !/^[A-Z0-9]+(\.[A-Z]?)?$/i.test(t)) return t;
  return `${t.replace(/\.$/, "").replace(".", "-")}.L`;
}

/** False when a quote is in another currency than the holding trades in: then it is a different listing. */
export function sameListing(quoteCcy: string, listingCcy?: string | null): boolean {
  return !listingCcy || toMajorCurrency(quoteCcy).code === toMajorCurrency(listingCcy).code;
}

/**
 * A broker row carries the broker's own price. A quote far from it is another listing under the same letters (a London
 * line quoted in dollars against the US share), and the broker's figure stands.
 */
export function samePrice(quotePrice: number, quoteCcy: string, brokerPrice: number | null | undefined, brokerCcy: string): boolean {
  if (!brokerPrice || brokerPrice <= 0) return true;
  const ratio = (quotePrice * toMajorCurrency(quoteCcy).toMajor) / (brokerPrice * toMajorCurrency(brokerCcy).toMajor);
  return ratio > 0.7 && ratio < 1.43;
}

/** The currency a stored position trades in: the broker's own for a synced row, else that of its trades. Null = not known. */
export function listingCurrency(
  pos: { ticker: string; currency: string; valueCurrency?: string | null },
  trades: Array<{ ticker: string; currency: string }> = [],
): string | null {
  if (pos.valueCurrency) return pos.currency;
  return trades.find((t) => t.ticker === pos.ticker)?.currency ?? null;
}
