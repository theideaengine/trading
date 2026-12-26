import { NextRequest } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getHistoricalPrices } from "@/lib/services/yahooFinance";
import { bookInBase } from "@/lib/services/pricesInBase";
import { routeLogger as logger } from "@/lib/routeLogger";
import { getBaseCurrency } from "@/lib/services/baseCurrency";
import { mwrFromFlows, twr } from "@/lib/services/returns";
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
  benchmarkCumReturn: number;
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
        select: { date: true, amount: true },
      }),
      prisma.portfolioSnapshot.findMany({
        where: { portfolioId, date: { gte: periodStart } },
        orderBy: { date: "asc" },
        select: { date: true, totalValue: true, cashFlow: true },
      }),
    ]);
    const timeWeighted = twr(
      twrRows.map((s) => ({ date: s.date, value: s.totalValue, cashFlow: s.cashFlow })),
    );
    const moneyWeighted = (nav: number) =>
      mwrFromFlows(
        flowRows.map((f) => ({ date: f.date, amount: f.amount })),
        nav,
        new Date(),
      );

    // Get unique tickers from positions and trades
    const tickers = [
      ...new Set([
        ...portfolio.positions.map((p) => p.ticker),
        ...portfolio.trades.map((t) => t.ticker),
      ]),
    ];

    // Fetch historical prices for all tickers + SPY benchmark
    const allTickers = [...tickers, "SPY"];
    const priceResults = await Promise.all(
      allTickers.map((t) => getHistoricalPrices(t, yahooPeriod)),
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
        benchmarkReturn: 0,
        alpha: 0,
        maxDrawdown: 0,
        maxDrawdownDate: null,
        volatility: null,
        sharpeRatio: null,
        sortinoRatio: null,
        riskNote: "no market days in the window",
        performanceHistory: [],
        drawdownHistory: [],
        monthlyReturns: [],
        mwr: moneyWeighted(twrRows.length ? twrRows[twrRows.length - 1].totalValue : 0),
        twr: timeWeighted,
        flowsUsed: flowRows.length,
      });
    }

    // Check for snapshots first
    const snapshots: Array<{
      date: Date;
      totalValue: number;
      totalCost: number;
      cashFlow: number;
    }> = await prisma.portfolioSnapshot.findMany({
      where: {
        portfolioId,
        date: { gte: periodStart },
      },
      orderBy: { date: "asc" },
    });

    let dailyValues: Array<{ date: string; value: number; cost: number; flow: number }>;
    // Snapshots are stored in the base currency; trades and Yahoo closes are converted into it, day by day.
    const valueCurrency = await getBaseCurrency(userId);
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
      // Use snapshots - each day's external flow (cash_flows) is stored on the snapshot.
      dailyValues = snapshots.map((s) => ({
        date: s.date.toISOString().split("T")[0],
        value: s.totalValue,
        cost: s.totalCost,
        flow: s.cashFlow || 0,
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
        benchmarkReturn: 0,
        alpha: totalReturn,
        maxDrawdown: 0,
        maxDrawdownDate: null,
        volatility: null,
        sharpeRatio: null,
        sortinoRatio: null,
        riskNote: "needs a daily value history",
        performanceHistory: [],
        drawdownHistory: [],
        monthlyReturns: [],
        mwr: moneyWeighted(currentValue),
        twr: timeWeighted,
        flowsUsed: flowRows.length,
      });
    }

    // Flow-adjusted window stats (TWR chain; never annualised under a year; risk
    // ratios only with >= 30 daily points) - lib/services/performanceStats.ts.
    const points: ValuePoint[] = dailyValues.map((d) => ({ date: d.date, value: d.value, flow: d.flow }));
    const stats = computePerformanceStats(points, { riskFreePct: 4 });
    const totalReturn = stats.periodReturnPct ?? 0;
    const endValue = dailyValues[dailyValues.length - 1].value;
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
    const spyStart = spyCloseAsOf(dailyValues[0].date) ?? spySorted[0]?.close ?? 1;
    const spyEnd =
      spyCloseAsOf(dailyValues[dailyValues.length - 1].date) ??
      spySorted[spySorted.length - 1]?.close ??
      spyStart;
    const benchmarkReturn = ((spyEnd - spyStart) / spyStart) * 100;
    const alpha = totalReturn - benchmarkReturn;

    // Performance history: raw value for the chart axis, flow-adjusted cumulative return.
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const performanceHistory: DailyPoint[] = dailyValues.map((dv) => {
      const spyPrice = spyCloseAsOf(dv.date);
      return {
        date: dv.date,
        portfolioValue: r2(dv.value),
        portfolioCumReturn: r2(cumByDate.get(dv.date) ?? 0),
        benchmarkCumReturn: spyPrice ? r2(((spyPrice - spyStart) / spyStart) * 100) : 0,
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
      benchmarkReturn: r2(benchmarkReturn),
      alpha: r2(alpha),
      maxDrawdown: r2(stats.maxDrawdownPct),
      maxDrawdownDate: stats.maxDrawdownDate,
      volatility: n2(stats.volatilityPct),
      sharpeRatio: n2(stats.sharpe),
      sortinoRatio: n2(stats.sortino),
      riskNote: stats.riskNote,
      performanceHistory,
      drawdownHistory,
      monthlyReturns,
      mwr: moneyWeighted(endValue),
      twr: timeWeighted,
      flowsUsed: flowRows.length,
    });
  } catch (error) {
    logger.error("Performance calculation error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return apiError("Failed to calculate performance", 500);
  }
}
