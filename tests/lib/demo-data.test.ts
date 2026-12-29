import { describe, expect, it } from "vitest";
import { setupSchema } from "@/lib/validation/schemas";
import { DEMO_CASH_FLOWS, DEMO_DIVIDENDS, DEMO_HISTORY_DAYS, DEMO_LOTS, DEMO_POSITIONS, DEMO_TRADES, demoSnapshots } from "@/lib/demo-data";

describe("demo data", () => {
  it("trades add up to the positions, per ticker and average cost", () => {
    for (const p of DEMO_POSITIONS) {
      const buys = DEMO_TRADES.filter((t) => t.ticker === p.ticker && t.side === "BUY");
      const sells = DEMO_TRADES.filter((t) => t.ticker === p.ticker && t.side === "SELL");
      const bought = buys.reduce((s, t) => s + t.shares, 0);
      const sold = sells.reduce((s, t) => s + t.shares, 0);
      expect(bought - sold, p.ticker).toBe(p.shares);
    }
  });

  it("open lots equal the positions; closed lots equal the sales", () => {
    for (const p of DEMO_POSITIONS) {
      const open = DEMO_LOTS.filter((l) => l.ticker === p.ticker && l.closePrice === undefined);
      expect(open.reduce((s, l) => s + l.shares, 0), p.ticker).toBe(p.shares);
    }
    const soldShares = DEMO_TRADES.filter((t) => t.side === "SELL").reduce((s, t) => s + t.shares, 0);
    const closedShares = DEMO_LOTS.filter((l) => l.closePrice !== undefined).reduce((s, l) => s + l.shares, 0);
    expect(closedShares).toBe(soldShares);
  });

  it("every sale falls on the same day as its lot closes", () => {
    for (const l of DEMO_LOTS.filter((x) => x.closeDaysAgo !== undefined)) {
      const sale = DEMO_TRADES.find((t) => t.side === "SELL" && t.ticker === l.ticker && t.daysAgo === l.closeDaysAgo && t.shares === l.shares);
      expect(sale, `${l.ticker} ${l.closeDaysAgo}`).toBeDefined();
      expect(sale!.price).toBe(l.closePrice);
    }
  });

  it("the history is the positions at each day's close, so it agrees with what they are worth", () => {
    const days = ["2031-03-03", "2031-03-04"];
    const prices = new Map(DEMO_POSITIONS.map((p) => [p.ticker, new Map(days.map((d) => [d, 100]))]));
    const shares = DEMO_POSITIONS.reduce((s, p) => s + p.shares, 0);
    const cost = DEMO_POSITIONS.reduce((s, p) => s + p.shares * p.avgCost, 0);
    expect(demoSnapshots(days, prices, () => 0.5)).toEqual(days.map((date) => ({ date, totalValue: shares * 100, totalCost: cost * 0.5 })));
  });

  it("a day without a price for every position is left out, never counted short", () => {
    const prices = new Map(DEMO_POSITIONS.map((p) => [p.ticker, new Map([["2031-03-04", 100]])]));
    prices.get(DEMO_POSITIONS[0].ticker)!.set("2031-03-03", 100);
    expect(demoSnapshots(["2031-03-03", "2031-03-04"], prices, () => 1).map((s) => s.date)).toEqual(["2031-03-04"]);
  });

  it("a buy fee is split over the open and the closed lot, and the realised figures follow", () => {
    for (const p of DEMO_POSITIONS) {
      const buys = DEMO_TRADES.filter((t) => t.ticker === p.ticker && t.side === "BUY").reduce((s, t) => s + t.fees, 0);
      expect(DEMO_LOTS.filter((l) => l.ticker === p.ticker).reduce((s, l) => s + l.fees, 0), p.ticker).toBeCloseTo(buys, 4);
    }
    const gain = (ticker: string) => {
      const l = DEMO_LOTS.find((x) => x.ticker === ticker && x.closePrice !== undefined)!;
      return Math.round((l.shares * (l.closePrice! - l.costBasis) - l.fees - 1) * 100) / 100;
    };
    expect([gain("AAPL"), gain("KO"), gain("JNJ")]).toEqual([348.67, 78.67, 158]);
  });

  it("a dividend is paid on the shares held on that day", () => {
    for (const d of DEMO_DIVIDENDS) {
      const held = DEMO_TRADES.filter((t) => t.ticker === d.ticker && t.daysAgo > d.exDaysAgo).reduce((s, t) => s + (t.side === "BUY" ? t.shares : -t.shares), 0);
      expect(d.shares, `${d.ticker} ${d.exDaysAgo}`).toBe(held);
    }
  });

  it("deposits cover every purchase, and about what stays invested is left after the withdrawal", () => {
    // 0.85 to 0.89 euro per dollar: the range of the trade days.
    for (const trade of DEMO_TRADES) {
      const paid = DEMO_TRADES.filter((t) => t.daysAgo >= trade.daysAgo).reduce((s, t) => s + (t.side === "BUY" ? t.shares * t.price + t.fees : -(t.shares * t.price - t.fees)), 0);
      const inBank = DEMO_CASH_FLOWS.filter((c) => c.daysAgo >= trade.daysAgo).reduce((s, c) => s + c.amount, 0);
      expect(inBank, `${trade.ticker} ${trade.daysAgo}`).toBeGreaterThanOrEqual(paid * 0.85);
    }
    expect(DEMO_CASH_FLOWS.every((c) => c.daysAgo > DEMO_HISTORY_DAYS)).toBe(true);
  });
});

describe("setup request", () => {
  it("accepts the demo", () => {
    expect(setupSchema.safeParse({ mode: "demo" }).success).toBe(true);
  });
  it("needs a real email and at least 12 characters for an own login", () => {
    expect(setupSchema.safeParse({ mode: "own", email: "me@example.com", password: "a-long-enough-pw" }).success).toBe(true);
    expect(setupSchema.safeParse({ mode: "own", email: "me@example.com", password: "short" }).success).toBe(false);
    expect(setupSchema.safeParse({ mode: "own", email: "not-an-email", password: "a-long-enough-pw" }).success).toBe(false);
    expect(setupSchema.safeParse({ mode: "other" }).success).toBe(false);
  });
});
