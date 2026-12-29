import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/* The performance route: what the money-weighted return ends on, which snapshot a cash flow belongs to and the
 * currency of the comparison with SPY. Made-up figures, no network. */

const day = (i: number) => new Date(Date.UTC(2031, 0, 1) + i * 86_400_000);
const iso = (i: number) => day(i).toISOString().slice(0, 10);

const findFirst = vi.fn();
const snapshots = vi.fn();
const flows = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    portfolio: { findFirst: (...a: unknown[]) => findFirst(...a) },
    portfolioSnapshot: { findMany: (...a: unknown[]) => snapshots(...a) },
    cashFlow: { findMany: (...a: unknown[]) => flows(...a) },
  },
}));
vi.mock("@/lib/auth", () => ({ verifyAuth: async () => ({ userId: "u" }) }));
vi.mock("@/lib/services/baseCurrency", () => ({ getBaseCurrency: async () => "EUR" }));
vi.mock("@/lib/services/forex", () => ({ getRate: async () => 1 }));
vi.mock("@/lib/services/yahooFinance", () => ({
  getQuote: async () => ({ price: 100, change: 0, changePercent: 0, currency: "EUR" }),
  // SPY stays at 100 dollars while the dollar rises from 0.80 to 1.00 euro.
  getHistoricalPrices: async (ticker: string) =>
    Array.from({ length: 12 }, (_, i) => ({ date: iso(i), close: ticker === "USDEUR=X" ? (i === 0 ? 0.8 : 1) : 100 })),
}));

import { GET } from "@/app/api/performance/route";

const run = async () => (await (await GET(new NextRequest("http://localhost/api/performance?portfolioId=p&period=ALL"))).json()).data;

beforeEach(() => {
  vi.useFakeTimers({ now: day(400), toFake: ["Date"] });
  findFirst.mockResolvedValue({
    id: "p",
    name: "Book",
    broker: "T212",
    baseCurrency: "EUR",
    accountCurrency: "EUR",
    accountValue: null,
    cash: 500,
    positions: [{ id: "x", ticker: "AAA", shares: 10, avgCost: 100, currency: "EUR", currentPrice: null, marketValue: null, unrealizedPnl: null, valueCurrency: null }],
    trades: [],
  });
  // Eleven snapshots, one of them after a deposit made on a day without a snapshot.
  snapshots.mockResolvedValue(
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11].map((i) => ({ date: day(i), totalValue: i === 11 ? 1500 : 1000, totalCost: 1000, cashFlow: 0 })),
  );
  flows.mockResolvedValue([
    { date: day(0), amount: 1000 },
    { date: day(10), amount: 500 },
  ]);
});

describe("GET /api/performance", () => {
  it("strips a deposit made between two snapshots", async () => {
    const d = await run();
    expect(d.totalReturn).toBe(0);
    expect(d.twr.totalPct).toBeCloseTo(0, 10);
  });

  it("ends the money-weighted return on the holdings plus the cash", async () => {
    const d = await run();
    // Paid in 1,500; worth 10 × 100 + 500 cash today: nothing gained, nothing lost.
    expect(d.mwr.annualizedPct).toBeCloseTo(0, 6);
  });

  it("compares with SPY in the base currency", async () => {
    const d = await run();
    expect(d.benchmarkReturn).toBe(25);
    expect(d.alpha).toBe(-25);
  });
});
