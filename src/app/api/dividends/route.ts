import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getDividendCalendar, hasFmpKey } from "@/lib/services/fmp";
import { getQuote } from "@/lib/services/yahooFinance";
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
      include: { positions: true },
    });

    const holdingsMap = new Map<string, number>();
    for (const portfolio of portfolios) {
      for (const pos of portfolio.positions) {
        holdingsMap.set(
          pos.ticker,
          (holdingsMap.get(pos.ticker) || 0) + pos.shares,
        );
      }
    }

    const tickers = [...holdingsMap.keys()];
    if (tickers.length === 0) {
      return apiSuccess(
        { upcoming: [], holdings: [], annualEstimate: 0, recentPayouts: [] },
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
      Promise.all(tickers.map((t) => getQuote(t))),
    ]);

    const tickerSet = new Set(tickers);

    const upcoming = upcomingCal
      .filter((d) => tickerSet.has(d.symbol))
      .map((d) => ({
        date: d.date,
        ticker: d.symbol,
        amount: d.adjDividend,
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
        shares: holdingsMap.get(d.symbol) || 0,
        payout: (d.adjDividend || 0) * (holdingsMap.get(d.symbol) || 0),
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 20);

    // Per-holding annual income, estimated from Yahoo's dividend yield × price.
    const holdings = tickers
      .map((ticker, i) => {
        const q = quotes[i];
        const shares = holdingsMap.get(ticker) || 0;
        const price = q?.price ?? 0;
        const yieldFrac = q?.dividendYield ?? 0; // getQuote stores yield as a fraction
        const annualDivPerShare = yieldFrac > 0 && price > 0 ? yieldFrac * price : 0;
        return {
          ticker,
          shares,
          price,
          annualDivPerShare,
          yieldPct: yieldFrac * 100,
          annualIncome: annualDivPerShare * shares,
        };
      })
      .filter((h) => h.annualDivPerShare > 0)
      .sort((a, b) => b.annualIncome - a.annualIncome);

    const annualEstimate = holdings.reduce((s, h) => s + h.annualIncome, 0);

    return apiSuccess({ upcoming, holdings, annualEstimate, recentPayouts }, 200, { needsKey: !hasFmpKey() });
  } catch (error) {
    logger.error("Dividends fetch error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to fetch dividends", 500);
  }
}
