import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getQuote } from "@/lib/services/yahooFinance";
import { routeLogger as logger } from "@/lib/routeLogger";

interface CurrencyTotals {
  currency: string;
  costBasis: number;
  unrealizedGain: number;
  realizedGain: number;
  openLots: number;
  closedLots: number;
  /** Open lots with no quote in the lot's own currency — unrealized not counted. */
  unpricedOpenLots: number;
}

function emptyTotals(currency: string): CurrencyTotals {
  return {
    currency,
    costBasis: 0,
    unrealizedGain: 0,
    realizedGain: 0,
    openLots: 0,
    closedLots: 0,
    unpricedOpenLots: 0,
  };
}

// GET /api/lots/summary — lot summary with current prices. Every money
// figure is kept in its lot's own currency: totals, per-ticker rows and the
// monthly series are split by currency and never added across currencies.
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }
  try {
    const portfolioId = request.nextUrl.searchParams.get("portfolioId");

    const where: Record<string, unknown> = {
      portfolio: { userId },
    };
    if (portfolioId) where.portfolioId = portfolioId;

    const allLots = await prisma.lot.findMany({
      where,
      select: {
        ticker: true,
        shares: true,
        costBasis: true,
        fees: true,
        status: true,
        closeDate: true,
        realizedGain: true,
        currency: true,
      },
    });

    const openLots = allLots.filter((l) => l.status === "OPEN");
    const closedLots = allLots.filter((l) => l.status === "CLOSED");

    // Current prices for open-lot tickers (free-text CFD labels simply miss).
    const openTickers = [...new Set(openLots.map((l) => l.ticker))];
    const quotes = await Promise.all(openTickers.map((t) => getQuote(t)));
    const quoteMap = new Map<string, { price: number; currency: string }>();
    quotes.forEach((q, i) => {
      if (q) quoteMap.set(openTickers[i], { price: q.price, currency: q.currency });
    });

    const byCurrency = new Map<string, CurrencyTotals>();
    const tickerMap = new Map<
      string,
      {
        ticker: string;
        currency: string;
        openLots: number;
        closedLots: number;
        unrealizedGain: number;
        realizedGain: number;
        costBasis: number;
      }
    >();
    const tickerRow = (ticker: string, currency: string) => {
      const key = `${ticker}\u0000${currency}`;
      const row = tickerMap.get(key) ?? {
        ticker,
        currency,
        openLots: 0,
        closedLots: 0,
        unrealizedGain: 0,
        realizedGain: 0,
        costBasis: 0,
      };
      tickerMap.set(key, row);
      return row;
    };
    const currencyRow = (currency: string) => {
      const row = byCurrency.get(currency) ?? emptyTotals(currency);
      byCurrency.set(currency, row);
      return row;
    };

    for (const lot of openLots) {
      const ccy = lot.currency || "EUR";
      const quote = quoteMap.get(lot.ticker);
      // Only price a lot against a quote in the SAME currency; otherwise the
      // difference would mix currencies. Unpriced lots are counted, not guessed.
      const priced = quote !== undefined && quote.currency === ccy;
      const unrealized = priced
        ? (quote.price - lot.costBasis) * lot.shares - lot.fees
        : 0;
      const cost = lot.costBasis * lot.shares;

      const c = currencyRow(ccy);
      c.openLots++;
      c.costBasis += cost;
      c.unrealizedGain += unrealized;
      if (!priced) c.unpricedOpenLots++;

      const t = tickerRow(lot.ticker, ccy);
      t.openLots++;
      t.unrealizedGain += unrealized;
      t.costBasis += cost;
    }

    const monthly = new Map<string, { month: string; currency: string; gain: number }>();
    const yearly = new Map<string, { year: string; currency: string; gain: number; closedLots: number }>();
    for (const lot of closedLots) {
      const ccy = lot.currency || "EUR";
      const gain = lot.realizedGain ?? 0;

      const c = currencyRow(ccy);
      c.closedLots++;
      c.realizedGain += gain;

      const t = tickerRow(lot.ticker, ccy);
      t.closedLots++;
      t.realizedGain += gain;

      if (lot.closeDate) {
        // Calendar month in UTC.
        const month = new Date(lot.closeDate).toISOString().slice(0, 7);
        const key = `${month}\u0000${ccy}`;
        const m = monthly.get(key) ?? { month, currency: ccy, gain: 0 };
        m.gain += gain;
        monthly.set(key, m);
        const year = month.slice(0, 4);
        const yKey = `${year}\u0000${ccy}`;
        const y = yearly.get(yKey) ?? { year, currency: ccy, gain: 0, closedLots: 0 };
        y.gain += gain;
        y.closedLots++;
        yearly.set(yKey, y);
      }
    }

    const byTicker = [...tickerMap.values()].sort(
      (a, b) =>
        a.currency.localeCompare(b.currency) ||
        b.unrealizedGain + b.realizedGain - (a.unrealizedGain + a.realizedGain),
    );

    // Last 12 months that have any closed lot, all currencies of those months.
    const months = [...new Set([...monthly.values()].map((m) => m.month))]
      .sort()
      .slice(-12);
    const monthlyRealizedGains = [...monthly.values()]
      .filter((m) => months.includes(m.month))
      .sort(
        (a, b) =>
          a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency),
      );

    const yearlyRealizedGains = [...yearly.values()].sort(
      (a, b) => b.year.localeCompare(a.year) || a.currency.localeCompare(b.currency),
    );

    return apiSuccess({
      yearlyRealizedGains,
      byCurrency: [...byCurrency.values()].sort((a, b) =>
        a.currency.localeCompare(b.currency),
      ),
      byTicker,
      monthlyRealizedGains,
      openLotsCount: openLots.length,
      closedLotsCount: closedLots.length,
    });
  } catch (error) {
    logger.error("Lot summary failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to fetch lot summary", 500);
  }
}
