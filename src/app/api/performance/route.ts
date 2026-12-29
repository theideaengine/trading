import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getHistoricalPrices } from "@/lib/services/yahooFinance";
import { bookInBase } from "@/lib/services/pricesInBase";
import { quoteSymbol } from "@/lib/services/listing";
import { routeLogger as logger } from "@/lib/routeLogger";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { mwrFromFlows, twr, withFlows } from "@/lib/services/returns";
import { dayRates } from "@/lib/services/pricesInBase";
import { valueLive } from "@/lib/services/portfolioLive";
import { toPortfolioInput } from "@/lib/services/portfolioInput";
import {
  buildDailyValuesFromTrades,
  computePerformanceStats,
  type ValuePoint,
} from "@/lib/services/performanceStats";

type PeriodParam = "1M" | "3M" | "6M" | "1Y" | "YTD" | "ALL";

interface DailyPoint {
  date: string;
  portfolioValue: number;
  portfolioCumReturn: number;
  benchmarkCumReturn: number | null;
}

interface DrawdownPoint {
  date: string;
  drawdown: number;
}

interface MonthlyReturn {
  year: number;
  month: number;
  return: number;
}

function getPeriodStartDate(period: PeriodParam): Date {
  const now = new Date();
  switch (period) {
    case "1M":
      return new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());
    case "3M":
      return new Date(now.getFullYear(), now.getMonth() - 3, now.getDate());
    case "6M":
      return new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
    case "1Y":
      return new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
    case "YTD":
      return new Date(now.getFullYear(), 0, 1);
    case "ALL":
      return new Date(2000, 0, 1);
    default:
      return new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
  }
}

function toYahooperiod(
  period: PeriodParam,
): "1mo" | "3mo" | "6mo" | "1y" | "2y" | "5y" {
  switch (period) {
    case "1M":
      return "1mo";
    case "3M":
      return "3mo";
    case "6M":
      return "6mo";
    case "1Y":
      return "1y";
    case "YTD":
      return "1y";
    case "ALL":
      return "5y";
    default:
      return "1y";
  }
}

export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifyAuth());
  } catch {
    return apiError("Unauthorized", 401);
  }

  try {
    const params = request.nextUrl.searchParams;
    const portfolioId = params.get("portfolioId");
    const period = (params.get("period") || "1Y") as PeriodParam;

    if (!portfolioId) {
      return apiError("portfolioId is required", 400);
    }

    // Verify ownership
    const portfolio = await prisma.portfolio.findFirst({
      where: { id: portfolioId, userId },
      include: {
        positions: true,
        trades: { orderBy: { executedAt: "asc" } },
      },
    });

    if (!portfolio) {
      return apiError("Portfolio not found", 404);
    }

    const periodStart = getPeriodStartDate(period);
    const yahooPeriod = toYahooperiod(period);

    // #4: money-weighted (XIRR over external flows + NAV) and time-weighted
    // (chain-linked snapshots, flows stripped). Both over the selected window.
    const [flowRows, twrRows] = await Promise.all([
      prisma.cashFlow.findMany({
        where: { portfolioId },
        orderBy: { date: "asc" },
        select: { date: true, amount: true, createdAt: true },
      }),
      prisma.portfolioSnapshot.findMany({
        where: { portfolioId, date: { gte: periodStart } },
        orderBy: { date: "asc" },
        select: { date: true, totalValue: true, createdAt: true },
      }),
    ]);
    // Only a book whose value holds its cash moves when money comes in: a hand-kept account value, or recorded cash.
    // In any other book a deposit changes nothing until it is invested, so it is not taken out of the returns, and
    // there is no honest money-weighted return: paid-in money that is not invested would read as a loss.
    const holdsCash = portfolio.broker === "manual" || portfolio.cash !== null;
    const datedFlows = flowRows.map((f) => ({ date: f.date, amount: f.amount, recordedAt: f.createdAt }));
    const valueFlows = holdsCash ? datedFlows : [];
    const timeWeighted = twr(withFlows(twrRows.map((s) => ({ date: s.date, value: s.totalValue, takenAt: s.createdAt })), valueFlows));
    // Snapshots are stored in the base currency; trades and Yahoo closes are converted into it, day by day.
    const valueCurrency = await getBaseCurrency(userId);
    // The end value of the money-weighted return is what the portfolio is worth now, cash included: the flows are
    // the account's deposits, so holdings alone would read uninvested cash as a loss.
    const live = await valueLive([toPortfolioInput(portfolio)], valueCurrency);
    const nav = live.portfolios[0].exclusions.length === 0 && live.portfolios[0].value !== null ? live.totals.value : null;
    const unavailable = !holdsCash
      ? "no cash is recorded for this portfolio, so money paid in and not yet invested would look like a loss"
      : nav === null
        ? "today's value of this portfolio is not available right now"
        : null;
    const moneyWeighted = () =>
      unavailable !== null
        ? { ...mwrFromFlows([], 0, new Date()), unavailable }
        : mwrFromFlows(
            flowRows.map((f) => ({ date: f.date, amount: f.amount })),
            nav!,
            new Date(),
          );
    // Said on the page: an unpriced line stops the daily snapshot and the value alerts.
    const snapshotNote = live.portfolios[0].positions.some((p) => p.unpriced) ? live.portfolios[0].exclusions.join(". ") : null;

    // Get unique tickers from positions and trades
    const tickers = [
      ...new Set([
        ...portfolio.positions.map((p) => p.ticker),
        ...portfolio.trades.map((t) => t.ticker),
      ]),
    ];

    // Fetch historical prices for all tickers + SPY benchmark
    // A London line's history is under its own symbol, not under the bare ticker (the US listing).
    const symbolOf = (t: string) => quoteSymbol(t, portfolio.trades.find((x) => x.ticker === t)?.currency);
    const priceResults = await Promise.all(
      [...tickers.map(symbolOf), "SPY"].map((t) => getHistoricalPrices(t, yahooPeriod)),
    );

    // Get SPY dates as our date range (market days)
    const spyPrices = priceResults[priceResults.length - 1];
    const dateRange = spyPrices
      .map((p) => p.date)
      .filter((d) => new Date(d) >= periodStart);

    if (dateRange.length === 0) {
      return apiSuccess({
        totalReturn: 0,
        annualizedReturn: null,
        annualizedNote: "no market days in the window",
        spanDays: 0,
        benchmarkReturn: null,
        alpha: null,
        maxDrawdown: 0,
        maxDrawdownDate: null,
        volatility: null,
        sharpeRatio: null,
        sortinoRatio: null,
        riskNote: "no market days in the window",
        performanceHistory: [],
        drawdownHistory: [],
        monthlyReturns: [],
        mwr: moneyWeighted(),
        twr: timeWeighted,
        flowsUsed: flowRows.length,
        snapshotNote,
      });
    }

    // Check for snapshots first
    const snapshots: Array<{
      date: Date;
      totalValue: number;
      totalCost: number;
      createdAt: Date;
    }> = await prisma.portfolioSnapshot.findMany({
      where: {
        portfolioId,
        date: { gte: periodStart },
      },
      orderBy: { date: "asc" },
    });

    let dailyValues: Array<{ date: string; value: number; cost: number; flow: number }>;
    const book =
      snapshots.length > 10
        ? null
        : await bookInBase(
            {
              trades: portfolio.trades,
              positions: portfolio.positions,
              bars: new Map(tickers.map((t, i) => [t, priceResults[i]])),
              days: dateRange,
            },
            valueCurrency,
          );
    const excluded = book?.excluded ?? [];

    if (!book) {
      // Use snapshots - each carries the external flows (cash_flows) since the one before it.
      dailyValues = withFlows(snapshots.map((s) => ({ ...s, takenAt: s.createdAt })), valueFlows).map((s) => ({
        date: s.date.toISOString().split("T")[0],
        value: s.totalValue,
        cost: s.totalCost,
        flow: s.cashFlow,
      }));
    } else {
      // Calculate from trades on-the-fly
      dailyValues = buildDailyValuesFromTrades(
        book.trades,
        book.positions,
        book.prices,
        dateRange,
      );
    }

    if (book && dailyValues.length === 0) {
      // Fallback: use current positions with historical prices
      // Constant holdings: no flows.
      const fallbackValues: Array<{
        date: string;
        value: number;
        cost: number;
        flow: number;
      }> = [];
      const totalCost = book.positions.reduce(
        (sum, p) => sum + p.shares * p.avgCost,
        0,
      );

      for (const dateStr of dateRange) {
        let totalValue = 0;
        for (const pos of book.positions) {
          const tickerPrices = book.prices.get(pos.ticker);
          const price = tickerPrices?.get(dateStr);
          if (price) {
            totalValue += pos.shares * price;
          }
        }
        if (totalValue > 0) {
          fallbackValues.push({
            date: dateStr,
            value: totalValue,
            cost: totalCost,
            flow: 0,
          });
        }
      }
      dailyValues = fallbackValues;
    }

    if (dailyValues.length < 2) {
      // The newest close of each holding, for at least a single-point return
      const lastDay = dateRange[dateRange.length - 1];
      const held = book?.positions ?? [];
      const totalCost = held.reduce((sum, p) => sum + p.shares * p.avgCost, 0);
      const currentValue = held.reduce((sum, p) => sum + p.shares * (book?.prices.get(p.ticker)?.get(lastDay) ?? p.avgCost), 0);

      const totalReturn =
        totalCost > 0 ? ((currentValue - totalCost) / totalCost) * 100 : 0;

      return apiSuccess({
        valueCurrency,
        excluded,
        totalReturn,
        annualizedReturn: null,
        annualizedNote: "return on cost of the current holdings, no value history in the window",
        spanDays: 0,
        benchmarkReturn: null,
        alpha: null,
        maxDrawdown: 0,
        maxDrawdownDate: null,
        volatility: null,
        sharpeRatio: null,
        sortinoRatio: null,
        riskNote: "needs a daily value history",
        performanceHistory: [],
        drawdownHistory: [],
        monthlyReturns: [],
        mwr: moneyWeighted(),
        twr: timeWeighted,
        flowsUsed: flowRows.length,
        snapshotNote,
      });
    }

    // Flow-adjusted window stats (TWR chain; never annualised under a year; risk
    // ratios only with >= 30 daily points) - lib/services/performanceStats.ts.
    const points: ValuePoint[] = dailyValues.map((d) => ({ date: d.date, value: d.value, flow: d.flow }));
    const stats = computePerformanceStats(points, { riskFreePct: 4 });
    const totalReturn = stats.periodReturnPct ?? 0;
    const cumByDate = new Map(stats.cumulative.map((c) => [c.date, c.cumPct]));

    // SPY benchmark return — measured over the SAME window as the portfolio.
    // Snapshot dates include weekends/holidays that are not SPY trading days,
    // so look up the most recent SPY close on/before each date (carry-forward)
    // rather than an exact-date hit. The old code fell back to spyPrices[0]
    // (the start of the full 1y fetch) whenever the window start missed a
    // trading day → it compared a ~30-day portfolio against SPY's 1-year return.
    const spySorted = spyPrices
      .slice()
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    const spyCloseAsOf = (dateStr: string): number | null => {
      let close: number | null = null;
      for (const p of spySorted) {
        if (p.date <= dateStr) close = p.close;
        else break;
      }
      return close;
    };
    // SPY is in dollars: converted to the base currency day by day, so both sides of the comparison move alike.
    const usdRate = (await dayRates(["USD"], valueCurrency)).get("USD");
    const spyInBase = (dateStr: string): number | null => {
      const close = spyCloseAsOf(dateStr);
      return close === null || !usdRate ? null : close * usdRate(dateStr);
    };
    const spyStart = spyInBase(dailyValues[0].date) ?? (usdRate ? spySorted[0].close * usdRate(spySorted[0].date) : null);
    const spyEnd = spyInBase(dailyValues[dailyValues.length - 1].date);
    const benchmarkReturn = spyStart && spyEnd !== null ? ((spyEnd - spyStart) / spyStart) * 100 : null;
    const alpha = benchmarkReturn === null ? null : totalReturn - benchmarkReturn;

    // Performance history: raw value for the chart axis, flow-adjusted cumulative return.
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const performanceHistory: DailyPoint[] = dailyValues.map((dv) => {
      const spyPrice = spyInBase(dv.date);
      return {
        date: dv.date,
        portfolioValue: r2(dv.value),
        portfolioCumReturn: r2(cumByDate.get(dv.date) ?? 0),
        benchmarkCumReturn: spyPrice && spyStart ? r2(((spyPrice - spyStart) / spyStart) * 100) : null,
      };
    });
    const drawdownHistory: DrawdownPoint[] = stats.drawdown.map((d) => ({ date: d.date, drawdown: r2(d.drawdownPct) }));
    const monthlyReturns: MonthlyReturn[] = stats.monthly.map((m) => ({ year: m.year, month: m.month, return: r2(m.returnPct) }));
    const n2 = (n: number | null) => (n === null ? null : r2(n));

    return apiSuccess({
      valueCurrency,
      excluded,
      totalReturn: r2(totalReturn),
      annualizedReturn: n2(stats.annualizedPct),
      annualizedNote: stats.annualizedNote,
      spanDays: stats.spanDays,
      benchmarkReturn: n2(benchmarkReturn),
      alpha: n2(alpha),
      maxDrawdown: r2(stats.maxDrawdownPct),
      maxDrawdownDate: stats.maxDrawdownDate,
      volatility: n2(stats.volatilityPct),
      sharpeRatio: n2(stats.sharpe),
      sortinoRatio: n2(stats.sortino),
      riskNote: stats.riskNote,
      performanceHistory,
      drawdownHistory,
      monthlyReturns,
      mwr: moneyWeighted(),
      twr: timeWeighted,
      flowsUsed: flowRows.length,
      snapshotNote,
    });
  } catch (error) {
    logger.error("Performance calculation error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to calculate performance", 500);
  }
}
