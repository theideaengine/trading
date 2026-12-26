import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildJournal, type ExecutionInput } from "@/lib/services/tradeJournal";

vi.mock("@/lib/auth", () => ({
  verifyAuth: vi.fn(async () => ({
    userId: "u1",
    user: { id: "u1", email: "t@example.com", name: null, role: "USER" },
  })),
}));

const valueLive = vi.fn();
vi.mock("@/lib/services/portfolioLive", () => ({ valueLive: (...a: unknown[]) => valueLive(...a) }));

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

beforeEach(() => {
  vi.clearAllMocks();
});

const ex = (over: Partial<ExecutionInput>): ExecutionInput => ({
  portfolioId: "p1",
  ticker: "AAA",
  side: "BUY",
  shares: 10,
  price: 100,
  fees: 0,
  executedAt: "2031-01-01T10:00:00Z",
  ...over,
});

describe("journal totals are in one currency", () => {
  const trades = [
    // +100 EUR on a EUR name, +100 USD on a USD name
    ex({ ticker: "SAP", currency: "EUR", price: 100 }),
    ex({ ticker: "SAP", currency: "EUR", side: "SELL", price: 110, executedAt: "2031-01-05T10:00:00Z" }),
    ex({ ticker: "AMD", currency: "USD", price: 100 }),
    ex({ ticker: "AMD", currency: "USD", side: "SELL", price: 110, executedAt: "2031-01-06T10:00:00Z" }),
  ];

  it("converts each round-trip to USD before summing (was: 100 EUR + 100 USD = 200 '$')", () => {
    const { closedTrades, stats } = buildJournal(trades, (c) => (c === "EUR" ? 1.2 : c === "USD" ? 1 : null));
    expect(stats.totalPnl).toBeCloseTo(220, 6); // 100 × 1.2 + 100
    expect(stats.fxExcluded).toBe(0);
    // row figures stay in the trade's own currency
    expect(closedTrades.find((t) => t.ticker === "SAP")).toMatchObject({ pnl: 100, currency: "EUR" });
  });

  it("leaves out (and counts) a round-trip whose currency has no rate", () => {
    const { stats } = buildJournal(trades, (c) => (c === "USD" ? 1 : null));
    expect(stats.totalPnl).toBe(100);
    expect(stats.closedCount).toBe(1);
    expect(stats.fxExcluded).toBe(1);
  });

  it("without a converter, figures stay as recorded (old behaviour)", () => {
    const { stats } = buildJournal(trades);
    expect(stats.totalPnl).toBe(200);
    expect(stats.fxExcluded).toBe(0);
  });
});

describe("GET /api/ibkr/dividends — the synced book is source IBKR-API", () => {
  it("looks for IBKR and IBKR-API books, and totals per currency", async () => {
    db.portfolio.findFirst = vi.fn().mockResolvedValue({ id: "pb" });
    db.dividend = {
      findMany: vi.fn().mockResolvedValue([
        { id: "a", ticker: "AAA", exDate: new Date("2031-03-01"), payDate: null, shares: 1, grossRate: 1, grossAmount: 10, withholdingTax: 1, netAmount: 9, currency: "USD" },
        { id: "b", ticker: "BBB", exDate: new Date("2031-03-02"), payDate: null, shares: 1, grossRate: 1, grossAmount: 5, withholdingTax: 0, netAmount: 5, currency: "EUR" },
      ]),
    } as never;
    const { GET } = await import("@/app/api/ibkr/dividends/route");
    const res = await GET();
    const json = await res.json();
    expect(db.portfolio.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", source: { in: ["IBKR", "IBKR-API"] } },
    });
    expect(json.data.summary.total).toBeNull(); // 9 USD + 5 EUR is not one number
    expect(json.data.summary.byCurrency).toEqual([
      { currency: "USD", net: 9, withholdingTax: 1 },
      { currency: "EUR", net: 5, withholdingTax: 0 },
    ]);
  });
});

describe("takeSnapshots — a live book's snapshot includes its cash", () => {
  it("stores positions + cash (EUR), like the dashboard NAV", async () => {
    const upsert = vi.fn();
    db.portfolio.findMany = vi.fn().mockResolvedValue([
      {
        id: "pb", name: "Interactive Brokers", broker: "IBKR", baseCurrency: "EUR", accountCurrency: "EUR",
        accountValue: 1500, cash: 500, netDeposits: null, user: { baseCurrency: "EUR" },
        positions: [{ id: "x", ticker: "AAA", shares: 10, avgCost: 90, currency: "EUR", currentPrice: 100, marketValue: 1000, unrealizedPnl: 100 }],
      },
    ]);
    valueLive.mockResolvedValue({
      portfolios: [
        { isManual: false, positions: [{ positionCurrency: "EUR", costCurrency: "EUR", marketValue: 1000, costBasis: 900 }] },
      ],
      warnings: [],
      rate: (a: string, b: string) => (a === b ? 1 : null),
    });
    db.cashFlow = { findMany: vi.fn().mockResolvedValue([]) } as never;
    db.portfolioSnapshot = { upsert } as never;
    const { takeSnapshots } = await import("@/lib/services/portfolioSnapshot");
    const r = await takeSnapshots("u1", new Date("2031-11-20T10:00:00Z"));
    expect(r?.portfolios[0].totalValue).toBe(1500); // was 1000: the €500 cash was missing
    expect(upsert.mock.calls[0][0].create.totalValue).toBe(1500);
    expect(upsert.mock.calls[0][0].create.totalCost).toBe(900);
    expect(r?.portfolios[0].currency).toBe("EUR");
  });

  it("values every owner's books in that owner's base currency (the cron path covers several)", async () => {
    const upsert = vi.fn();
    const book = (id: string, base: string) => ({
      id, name: id, broker: "IBKR", baseCurrency: "EUR", accountCurrency: "EUR",
      accountValue: null, cash: 0, netDeposits: null, user: { baseCurrency: base },
      positions: [{ id: `${id}-x`, ticker: "AAA", shares: 1, avgCost: 1, currency: "EUR", currentPrice: 1, marketValue: 1, unrealizedPnl: 0 }],
    });
    db.portfolio.findMany = vi.fn().mockResolvedValue([book("p1", "EUR"), book("p2", "USD"), book("p3", "EUR")]);
    valueLive.mockClear();
    // 1 EUR is worth 1.25 USD; the rate function is asked for the owner's base, so the test answers for any target.
    valueLive.mockImplementation(async (inputs: unknown[], base: string) => ({
      portfolios: inputs.map(() => ({ isManual: false, positions: [{ positionCurrency: "EUR", costCurrency: "EUR", marketValue: 100, costBasis: 80 }] })),
      warnings: [],
      rate: (a: string, b: string) => (a === b ? 1 : a === "EUR" && b === base && base === "USD" ? 1.25 : null),
    }));
    db.cashFlow = { findMany: vi.fn().mockResolvedValue([]) } as never;
    db.portfolioSnapshot = { upsert } as never;
    const { takeSnapshots } = await import("@/lib/services/portfolioSnapshot");
    const r = await takeSnapshots(null, new Date("2031-11-20T10:00:00Z"));
    expect(valueLive.mock.calls.map((c) => [c[0].length, c[1]]).sort()).toEqual([[1, "USD"], [2, "EUR"]]);
    expect(r?.portfolios.map((p) => [p.portfolioId, p.currency, p.totalValue])).toEqual([
      ["p1", "EUR", 100],
      ["p2", "USD", 125],
      ["p3", "EUR", 100],
    ]);
  });
});
void NextRequest;
