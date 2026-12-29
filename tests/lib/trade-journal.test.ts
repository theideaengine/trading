import { describe, it, expect } from "vitest";
import { buildJournal, type ExecutionInput } from "@/lib/services/tradeJournal";

// FIFO round-trip rebuild from raw executions. Pure — no I/O. The grouping key
// is portfolio + ticker (2031-06-15 fix: ticker-only cross-matched the same
// name held in two books).

const exec = (
  side: "BUY" | "SELL" | "buy" | "sell",
  shares: number,
  price: number,
  executedAt: string,
  extra: Partial<ExecutionInput> = {},
): ExecutionInput => ({
  portfolioId: "p1",
  ticker: "AMD",
  side,
  shares,
  price,
  fees: 0,
  executedAt,
  ...extra,
});

const D = (day: number) => `2031-01-${String(day).padStart(2, "0")}T15:30:00.000Z`;

describe("buildJournal — single round trips", () => {
  it("pairs a long buy→sell into one closed trade with P&L, return % and holding days", () => {
    const { closedTrades, stats } = buildJournal([exec("BUY", 10, 100, D(1)), exec("SELL", 10, 110, D(11))]);

    expect(closedTrades).toHaveLength(1);
    expect(closedTrades[0]).toMatchObject({
      ticker: "AMD",
      direction: "long",
      shares: 10,
      entryPrice: 100,
      exitPrice: 110,
      entryDate: D(1),
      exitDate: D(11),
      holdingDays: 10,
      pnl: 100,
      returnPct: 10,
    });
    expect(stats.openPositions).toBe(0);
  });

  it("pairs a short sell→buy and books the profit when the price falls", () => {
    const { closedTrades } = buildJournal([exec("SELL", 10, 100, D(1)), exec("BUY", 10, 90, D(3))]);

    expect(closedTrades).toHaveLength(1);
    expect(closedTrades[0]).toMatchObject({ direction: "short", shares: 10, entryPrice: 100, exitPrice: 90, pnl: 100, returnPct: 10, holdingDays: 2 });
  });

  it("books a short loss when the price rises", () => {
    const { closedTrades } = buildJournal([exec("SELL", 5, 100, D(1)), exec("BUY", 5, 120, D(2))]);
    expect(closedTrades[0].pnl).toBe(-100);
    expect(closedTrades[0].returnPct).toBe(-20);
  });

  it("accepts lower-case sides and sorts executions by time regardless of input order", () => {
    const { closedTrades } = buildJournal([exec("sell", 10, 110, D(11)), exec("buy", 10, 100, D(1))]);
    expect(closedTrades).toHaveLength(1);
    expect(closedTrades[0]).toMatchObject({ direction: "long", pnl: 100 });
  });

  it("an open position with no exit yields no closed trade but counts as open", () => {
    const { closedTrades, stats } = buildJournal([exec("BUY", 10, 100, D(1))]);
    expect(closedTrades).toEqual([]);
    expect(stats.openPositions).toBe(1);
    expect(stats.closedCount).toBe(0);
  });

  it("skips zero-share executions and takes the absolute share count", () => {
    const { closedTrades } = buildJournal([exec("BUY", 0, 1, D(1)), exec("BUY", -10, 100, D(2)), exec("SELL", -10, 105, D(3))]);
    expect(closedTrades).toHaveLength(1);
    expect(closedTrades[0]).toMatchObject({ shares: 10, pnl: 50 });
  });
});

describe("buildJournal — flips", () => {
  it("a sell larger than the long closes it and opens a short with the excess", () => {
    const { closedTrades, stats } = buildJournal([
      exec("BUY", 10, 100, D(1)),
      exec("SELL", 15, 110, D(2)), // closes 10 long, opens 5 short @110
      exec("BUY", 5, 105, D(3)), // closes the 5 short
    ]);

    // newest exit first
    expect(closedTrades.map((t) => [t.direction, t.shares, t.entryPrice, t.exitPrice, t.pnl])).toEqual([
      ["short", 5, 110, 105, 25],
      ["long", 10, 100, 110, 100],
    ]);
    expect(stats.openPositions).toBe(0);
  });

  it("a buy larger than the short closes it and leaves a long open", () => {
    const { closedTrades, stats } = buildJournal([exec("SELL", 4, 50, D(1)), exec("BUY", 10, 45, D(2))]);
    expect(closedTrades).toHaveLength(1);
    expect(closedTrades[0]).toMatchObject({ direction: "short", shares: 4, pnl: 20 });
    expect(stats.openPositions).toBe(1);
  });
});

describe("buildJournal — partial closes and FIFO", () => {
  it("two partial sells produce two closed trades against the same lot", () => {
    const { closedTrades } = buildJournal([exec("BUY", 10, 100, D(1)), exec("SELL", 4, 110, D(2)), exec("SELL", 6, 120, D(3))]);

    expect(closedTrades).toHaveLength(2);
    expect(closedTrades.map((t) => [t.shares, t.exitPrice, t.pnl])).toEqual([
      [6, 120, 120],
      [4, 110, 40],
    ]);
  });

  it("matches the OLDEST lot first (FIFO), leaving the newer lot open", () => {
    const { closedTrades, stats } = buildJournal([exec("BUY", 5, 100, D(1)), exec("BUY", 5, 200, D(2)), exec("SELL", 5, 150, D(3))]);

    expect(closedTrades).toHaveLength(1);
    expect(closedTrades[0]).toMatchObject({ entryPrice: 100, exitPrice: 150, shares: 5, pnl: 250, returnPct: 50 });
    expect(stats.openPositions).toBe(1);
  });

  it("a sell spanning two lots splits into one closed trade per lot", () => {
    const { closedTrades } = buildJournal([exec("BUY", 5, 100, D(1)), exec("BUY", 5, 200, D(2)), exec("SELL", 7, 150, D(3))]);

    expect(closedTrades).toHaveLength(2);
    // both exits at D(3); order between equal exitDate is the push order (lot 1 then lot 2)
    const byEntry = [...closedTrades].sort((a, b) => a.entryPrice - b.entryPrice);
    expect(byEntry.map((t) => [t.entryPrice, t.shares, t.pnl])).toEqual([
      [100, 5, 250],
      [200, 2, -100],
    ]);
  });
});

describe("buildJournal — fee proration", () => {
  it("prorates entry and exit fees across the matched shares", () => {
    const { closedTrades } = buildJournal([
      exec("BUY", 10, 100, D(1), { fees: 5 }), // 0.50/share
      exec("SELL", 4, 110, D(2), { fees: 2 }), // 0.50/share
      exec("SELL", 6, 110, D(3), { fees: 0 }),
    ]);

    const first = closedTrades.find((t) => t.shares === 4)!;
    const second = closedTrades.find((t) => t.shares === 6)!;
    expect(first.pnl).toBeCloseTo(40 - (0.5 * 4 + 0.5 * 4), 10); // 36
    expect(second.pnl).toBeCloseTo(60 - 0.5 * 6, 10); // 57
    // The return is after fees, like the profit: 36 on a cost of 400.
    expect(first.returnPct).toBe(9);
  });

  it("fees alone can turn a flat trade into a loss", () => {
    const { closedTrades, stats } = buildJournal([exec("BUY", 10, 100, D(1), { fees: 3 }), exec("SELL", 10, 100, D(2), { fees: 3 })]);
    expect(closedTrades[0].pnl).toBe(-6);
    expect(stats.losses).toBe(1);
  });
});

describe("buildJournal — grouping", () => {
  it("does NOT cross-match the same ticker held in two portfolios", () => {
    const { closedTrades, stats } = buildJournal([
      exec("BUY", 10, 100, D(1), { portfolioId: "ibkr" }),
      exec("SELL", 10, 120, D(2), { portfolioId: "t212" }),
    ]);

    expect(closedTrades).toEqual([]);
    expect(stats.openPositions).toBe(2); // a long in ibkr, a short in t212
  });

  it("matches within one portfolio and ignores ticker case", () => {
    const { closedTrades } = buildJournal([exec("BUY", 10, 100, D(1), { ticker: "amd" }), exec("SELL", 10, 120, D(2), { ticker: "AMD" })]);
    expect(closedTrades).toHaveLength(1);
    expect(closedTrades[0].ticker).toBe("AMD");
  });

  it("keeps different tickers in the same portfolio apart", () => {
    const { closedTrades, stats } = buildJournal([exec("BUY", 10, 100, D(1), { ticker: "AMD" }), exec("SELL", 10, 100, D(2), { ticker: "NVDA" })]);
    expect(closedTrades).toEqual([]);
    expect(stats.openPositions).toBe(2);
  });

  it("orders closed trades newest exit first across groups", () => {
    const { closedTrades } = buildJournal([
      exec("BUY", 1, 10, D(1), { ticker: "AAA" }),
      exec("SELL", 1, 11, D(20), { ticker: "AAA" }),
      exec("BUY", 1, 10, D(2), { ticker: "BBB" }),
      exec("SELL", 1, 11, D(5), { ticker: "BBB" }),
    ]);
    expect(closedTrades.map((t) => t.ticker)).toEqual(["AAA", "BBB"]);
  });
});

describe("buildJournal — stats", () => {
  it("computes win rate, expectancy, averages and profit factor over the closed trades", () => {
    // +100, +50, -30 across three tickers
    const { stats } = buildJournal([
      exec("BUY", 10, 100, D(1), { ticker: "A" }),
      exec("SELL", 10, 110, D(3), { ticker: "A" }), // +100, 2 days, 10 %
      exec("BUY", 10, 100, D(1), { ticker: "B" }),
      exec("SELL", 10, 105, D(5), { ticker: "B" }), // +50, 4 days, 5 %
      exec("BUY", 10, 100, D(1), { ticker: "C" }),
      exec("SELL", 10, 97, D(7), { ticker: "C" }), // -30, 6 days, -3 %
      exec("BUY", 1, 1, D(8), { ticker: "OPEN" }),
    ]);

    expect(stats).toMatchObject({
      closedCount: 3,
      openPositions: 1,
      wins: 2,
      losses: 1,
      totalPnl: 120,
      avgWin: 75,
      avgLoss: -30,
      expectancy: 40,
      profitFactor: 5,
      avgHoldingDays: 4,
      bestPnl: 100,
      worstPnl: -30,
    });
    expect(stats.winRate).toBeCloseTo(2 / 3, 10);
    expect(stats.avgReturnPct).toBeCloseTo(4, 10);
  });

  it("profit factor is null when there are wins but no losses", () => {
    const { stats } = buildJournal([exec("BUY", 1, 10, D(1)), exec("SELL", 1, 12, D(2))]);
    expect(stats.profitFactor).toBeNull();
    expect(stats.winRate).toBe(1);
  });

  it("a break-even trade is neither a win nor a loss", () => {
    const { stats } = buildJournal([exec("BUY", 1, 10, D(1)), exec("SELL", 1, 10, D(2))]);
    expect(stats).toMatchObject({ closedCount: 1, wins: 0, losses: 0, winRate: 0, profitFactor: 0 });
  });

  it("returns all-zero stats and no trades for an empty input", () => {
    const { closedTrades, stats } = buildJournal([]);
    expect(closedTrades).toEqual([]);
    expect(stats).toEqual({
      closedCount: 0,
      openPositions: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      totalPnl: 0,
      avgWin: 0,
      avgLoss: 0,
      expectancy: 0,
      profitFactor: 0,
      avgReturnPct: 0,
      avgHoldingDays: 0,
      bestPnl: 0,
      worstPnl: 0,
      fxExcluded: 0, // added 2031-11-20 with the one-currency totals
    });
  });
});
