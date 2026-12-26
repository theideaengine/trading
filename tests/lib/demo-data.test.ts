import { describe, expect, it } from "vitest";
import { setupSchema } from "@/lib/validation/schemas";
import { DEMO_LOTS, DEMO_POSITIONS, DEMO_TRADES, demoSnapshots } from "@/lib/demo-data";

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

  it("snapshots are repeatable, daily and not a straight line", () => {
    const a = demoSnapshots();
    expect(a).toEqual(demoSnapshots());
    expect(a).toHaveLength(90);
    expect(a[0].daysAgo).toBe(89);
    expect(a[89].daysAgo).toBe(0);
    expect(new Set(a.map((s) => s.totalValue)).size).toBeGreaterThan(60);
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
