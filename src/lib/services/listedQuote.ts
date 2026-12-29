/* The quote of the listing a holding trades on, or nothing: never another listing's price. */

import { getQuote } from "./yahooFinance";
import { quoteSymbol, samePrice, sameListing } from "./listing";

export async function getListedQuote(ticker: string, listingCcy?: string | null, brokerPrice?: number | null) {
  const quote = await getQuote(quoteSymbol(ticker, listingCcy));
  if (!quote || !sameListing(quote.currency, listingCcy)) return null;
  return !listingCcy || samePrice(quote.price, quote.currency, brokerPrice, listingCcy) ? quote : null;
}
