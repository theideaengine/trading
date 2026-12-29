import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getDividendCalendar, hasFmpKey } from "@/lib/services/fmp";
import { getListedQuote } from "@/lib/services/listedQuote";
import { listingCurrency, quoteSymbol } from "@/lib/services/listing";
import { isMinorUnit } from "@/lib/services/fxUnits";
import { getRate } from "@/lib/services/forex";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { routeLogger as logger } from "@/lib/routeLogger";

export async function GET() {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const portfolios = await prisma.portfolio.findMany({
      where: { userId },
      include: { positions: true, trades: { select: { ticker: true, currency: true }, distinct: ["ticker"] } },
    });

    const holdingsMap = new Map<string, number>();
    const listings = new Map<string, string | null>();
    const brokerPrices = new Map<string, number>();
    for (const portfolio of portfolios) {
      for (const pos of portfolio.positions) {
        listings.set(pos.ticker, listings.get(pos.ticker) ?? listingCurrency(pos, portfolio.trades));
        if (pos.valueCurrency && pos.currentPrice) brokerPrices.set(pos.ticker, pos.currentPrice);
        holdingsMap.set(
          pos.ticker,
          (holdingsMap.get(pos.ticker) || 0) + pos.shares,
        );
      }
    }

    const tickers = [...holdingsMap.keys()];
    if (tickers.length === 0) {
      return apiSuccess(
        { upcoming: [], holdings: [], annualEstimate: 0, recentPayouts: [], currency: await getBaseCurrency(userId), excluded: [] },
        200,
        { needsKey: !hasFmpKey() },
      );
    }

    const today = new Date();
    const future = new Date(today);
    future.setDate(future.getDate() + 60);
    const past = new Date(today);
    past.setDate(past.getDate() - 90);
    const fmt = (d: Date) => d.toISOString().split("T")[0];

    // FMP's per-symbol /dividends is paid/symbol-restricted on the free tier, so
    // dividend HISTORY comes from the broad calendar (free) and per-holding
    // annual income is estimated from the Yahoo dividend yield.
    const [upcomingCal, recentCal, quotes] = await Promise.all([
      getDividendCalendar(fmt(today), fmt(future)),
      getDividendCalendar(fmt(past), fmt(today)),
      Promise.all(tickers.map((t) => getListedQuote(t, listings.get(t), brokerPrices.get(t)))),
    ]);

    const base = await getBaseCurrency(userId);
    const quoteOf = new Map(tickers.map((t, i) => [t, quotes[i]]));
    // The calendar names US listings. A London holding under the same letters is another share, and the calendar's
    // unit for pence lines is not known: such holdings get no payout figures.
    const tickerSet = new Set(tickers.filter((t) => quoteOf.get(t) && !isMinorUnit(quoteOf.get(t)!.currency) && quoteSymbol(t, listings.get(t)) === t));

    const upcoming = upcomingCal
      .filter((d) => tickerSet.has(d.symbol))
      .map((d) => ({
        date: d.date,
        ticker: d.symbol,
        amount: d.adjDividend,
        currency: quoteOf.get(d.symbol)!.currency,
        paymentDate: d.paymentDate,
        sharesHeld: holdingsMap.get(d.symbol) || 0,
        expectedPayout: (d.adjDividend || 0) * (holdingsMap.get(d.symbol) || 0),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const recentPayouts = recentCal
      .filter((d) => tickerSet.has(d.symbol))
      .map((d) => ({
        date: d.date,
        ticker: d.symbol,
        amount: d.adjDividend,
        currency: quoteOf.get(d.symbol)!.currency,
        shares: holdingsMap.get(d.symbol) || 0,
        payout: (d.adjDividend || 0) * (holdingsMap.get(d.symbol) || 0),
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 20);

    // Per-holding annual income, estimated from Yahoo's dividend yield × price. Price and dividend per share are in
    // the share's currency, the income and the value in the base currency; without a rate the holding is left out.
    const rates = new Map<string, number | null>();
    await Promise.all(
      [...new Set(quotes.flatMap((q) => (q ? [q.currency] : [])))].map(async (c) => rates.set(c, await getRate(c, base))),
    );
    const excluded: string[] = [];
    const holdings = tickers
      .map((ticker) => {
        const q = quoteOf.get(ticker);
        const shares = holdingsMap.get(ticker) || 0;
        const price = q?.price ?? 0;
        const yieldFrac = q?.dividendYield ?? 0; // getQuote stores yield as a fraction
        const annualDivPerShare = yieldFrac > 0 && price > 0 ? yieldFrac * price : 0;
        const rate = q ? (rates.get(q.currency) ?? null) : null;
        if (!q || (annualDivPerShare > 0 && rate === null)) excluded.push(ticker);
        return {
          ticker,
          shares,
          price,
          currency: q?.currency ?? "",
          annualDivPerShare,
          yieldPct: yieldFrac * 100,
          value: price * shares * (rate ?? 0),
          annualIncome: annualDivPerShare * shares * (rate ?? 0),
        };
      })
      .filter((h) => h.annualIncome > 0)
      .sort((a, b) => b.annualIncome - a.annualIncome);

    const annualEstimate = holdings.reduce((s, h) => s + h.annualIncome, 0);

    return apiSuccess({ upcoming, holdings, annualEstimate, recentPayouts, currency: base, excluded }, 200, { needsKey: !hasFmpKey() });
  } catch (error) {
    logger.error("Dividends fetch error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to fetch dividends", 500);
  }
}
