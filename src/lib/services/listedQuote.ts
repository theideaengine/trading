/* The quote of the listing a holding trades on, or nothing: never another listing's price. */

import { getQuote } from "./yahooFinance";
import { quoteSymbol, sameListing } from "./listing";

export async function getListedQuote(ticker: string, listingCcy?: string | null) {
  const quote = await getQuote(quoteSymbol(ticker, listingCcy));
  return quote && sameListing(quote.currency, listingCcy) ? quote : null;
}
