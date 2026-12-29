import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/* Flows recorded after a snapshot, books without recorded cash, listings by ISIN or broker price, return on equity
 * and the notes on a held-back valuation. Made-up figures, no network. */

const getQuote = vi.fn();
const getKeyStats = vi.fn();
const searchByIsin = vi.fn();
const getHistoricalPrices = vi.fn();
vi.mock("@/lib/services/yahooFinance", () => ({
  getQuote: (...a: unknown[]) => getQuote(...a),
  getKeyStats: (...a: unknown[]) => getKeyStats(...a),
  searchByIsin: (...a: unknown[]) => searchByIsin(...a),
  getHistoricalPrices: (...a: unknown[]) => getHistoricalPrices(...a),
}));
vi.mock("@/lib/services/forex", () => ({ getRate: async () => 1 }));
vi.mock("@/lib/services/fmp", () => ({
  getProfile: async () => null,
  getRatios: async () => [{ currentRatio: 1.2 }],
  getDCFValue: async () => null,
}));
vi.mock("@/lib/auth", () => ({ verifyAuth: async () => ({ userId: "u" }) }));
vi.mock("@/lib/services/baseCurrency", () => ({ getBaseCurrency: async () => "EUR" }));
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

import { twr, withFlows } from "@/lib/services/returns";
import { resolveListings } from "@/lib/services/importListings";
import { parseTrading212CSV } from "@/lib/services/portfolioImport";
import { valuePortfolios, type PortfolioInput } from "@/lib/services/portfolioValuation";
import { valueAlertHold } from "@/lib/services/overview";
import { GET as performance } from "@/app/api/performance/route";
import { GET as stock } from "@/app/api/stocks/[ticker]/route";

const day = (i: number) => new Date(Date.UTC(2031, 0, 1) + i * 86_400_000);
const at = (i: number, hour: number) => new Date(day(i).getTime() + hour * 3600_000);

beforeEach(() => vi.clearAllMocks());

describe("a deposit recorded after that day's snapshot", () => {
  const points = [
    { date: day(0), value: 1000, takenAt: at(0, 8) },
    { date: day(1), value: 1000, takenAt: at(1, 8) },
    { date: day(2), value: 1500, takenAt: at(2, 8) },
  ];
  it("belongs to the next step, so it is neither a loss that day nor a gain the next", () => {
    const late = withFlows(points, [{ date: day(1), amount: 500, recordedAt: at(1, 15) }]);
    expect(late.map((p) => p.cashFlow)).toEqual([0, 0, 500]);
    expect(twr(late).totalPct).toBeCloseTo(0, 10);
  });
  it("stays on its own day when it was recorded before the value was taken", () => {
    expect(withFlows(points, [{ date: day(1), amount: 500, recordedAt: at(1, 7) }]).map((p) => p.cashFlow)).toEqual([0, 500, 0]);
  });
  it("waits for the next snapshot when there is none yet", () => {
    expect(withFlows(points, [{ date: day(2), amount: 500, recordedAt: at(2, 15) }]).map((p) => p.cashFlow)).toEqual([0, 0, 0]);
  });
});

describe("a book without recorded cash", () => {
  const book = (cash: number | null) => ({
    id: "p",
    name: "Book",
    broker: "trading212",
    baseCurrency: "EUR",
    accountCurrency: null,
    accountValue: null,
    cash,
    positions: [{ id: "x", ticker: "AAA", shares: 10, avgCost: 100, currency: "EUR", currentPrice: null, marketValue: null, unrealizedPnl: null, valueCurrency: null }],
    trades: [],
  });
  const run = async () => (await (await performance(new NextRequest("http://localhost/api/performance?portfolioId=p&period=ALL"))).json()).data;
  beforeEach(() => {
    vi.useFakeTimers({ now: day(400), toFake: ["Date"] });
    getQuote.mockResolvedValue({ price: 100, change: 0, changePercent: 0, currency: "EUR" });
    getHistoricalPrices.mockResolvedValue(Array.from({ length: 12 }, (_, i) => ({ date: day(i).toISOString().slice(0, 10), close: 100 })));
    snapshots.mockResolvedValue(Array.from({ length: 12 }, (_, i) => ({ date: day(i), totalValue: 1000, totalCost: 1000, createdAt: at(i, 8) })));
    flows.mockResolvedValue([{ date: day(0), amount: 1000, createdAt: at(0, 7) }, { date: day(5), amount: 5000, createdAt: at(5, 7) }]);
  });

  it("gives no money-weighted return, says why, and reads no loss from the deposit", async () => {
    findFirst.mockResolvedValue(book(null));
    const d = await run();
    expect(d.mwr.annualizedPct).toBeNull();
    expect(d.mwr.unavailable).toContain("no cash is recorded");
    expect([d.totalReturn, d.twr.totalPct]).toEqual([0, 0]);
    vi.useRealTimers();
  });

  it("takes the deposit out once cash is recorded", async () => {
    findFirst.mockResolvedValue(book(5000));
    snapshots.mockResolvedValue(Array.from({ length: 12 }, (_, i) => ({ date: day(i), totalValue: i < 5 ? 1000 : 6000, totalCost: 1000, createdAt: at(i, 8) })));
    const d = await run();
    expect(d.totalReturn).toBe(0);
    expect(d.mwr.unavailable).toBeUndefined();
    vi.useRealTimers();
  });
});

describe("listings", () => {
  const csv = (rows: string[]) =>
    ["Action,Time,ISIN,Ticker,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total,Currency (Total)", ...rows].join("\n");
  const buy = (isin: string, ticker: string) => `Market buy,2031-01-02 10:00:00,${isin},${ticker},10,50,USD,1,500,USD`;

  it("looks a non-American dollar line up by its ISIN, and leaves it unpriced when nothing matches", async () => {
    searchByIsin.mockImplementation(async (isin: string) => ({ IE0000000001: ["ABC.L"], IE0000000002: ["ACN"], IE0000000003: ["OTHER.MI"] })[isin] ?? []);
    getQuote.mockResolvedValue({ currency: "USD" });
    const { parsed, unmatched } = await resolveListings(
      parseTrading212CSV(csv([buy("IE0000000001", "ABC"), buy("IE0000000002", "ACN"), buy("IE0000000003", "XYZ"), buy("US0000000004", "AAA")])),
    );
    expect(parsed.positions.map((p) => p.ticker)).toEqual(["ABC.L", "ACN", "XYZ (IE0000000003)", "AAA"]);
    expect(parsed.trades.map((t) => t.ticker)).toEqual(["ABC.L", "ACN", "XYZ (IE0000000003)", "AAA"]);
    expect(unmatched).toEqual(["XYZ"]);
    expect(searchByIsin).not.toHaveBeenCalledWith("US0000000004");
  });

  const synced: PortfolioInput = {
    id: "b",
    name: "Book",
    broker: "T212",
    baseCurrency: "EUR",
    accountValue: null,
    accountCurrency: "EUR",
    realizedByCurrency: [],
    positions: [{ id: "x", ticker: "ABC", shares: 10, avgCost: 500, currency: "USD", currentPrice: 600, marketValue: 5000, unrealizedPnl: 500, valueCurrency: "EUR", listingCurrency: "USD" }],
  };
  const rate = () => 1;

  it("keeps the broker's value when the quote is far from the broker's price", () => {
    const r = valuePortfolios([synced], new Map([["ABC", { price: 40, change: 0, changePercent: 0, currency: "USD" }]]), rate);
    expect(r.totals.value).toBe(5000);
  });

  it("follows a quote near the broker's price", () => {
    const r = valuePortfolios([synced], new Map([["ABC", { price: 610, change: 0, changePercent: 0, currency: "USD" }]]), rate);
    expect(r.totals.value).toBe(6100);
  });
});

describe("a held-back valuation", () => {
  it("says which portfolio holds the value alerts back, and why", () => {
    expect(valueAlertHold([{ name: "A", value: 10, exclusions: [] }])).toBeNull();
    const r = valuePortfolios(
      [{ id: "b", name: "B", broker: "trading212", baseCurrency: "EUR", accountValue: null, accountCurrency: null, realizedByCurrency: [], positions: [{ id: "x", ticker: "ZZZ", shares: 1, avgCost: 1, currency: "EUR", currentPrice: null, marketValue: null, unrealizedPnl: null }] }],
      new Map(),
      () => 1,
    );
    const why = valueAlertHold([{ name: "B", value: r.portfolios[0].value, exclusions: r.portfolios[0].exclusions }]);
    expect(why).toContain("B: 1 position(s) without a price");
    expect(why).toContain("no daily snapshot");
  });
});

describe("return on equity", () => {
  it("comes from Yahoo when the ratio list has none", async () => {
    getQuote.mockResolvedValue({ price: 1, currency: "USD" });
    getKeyStats.mockResolvedValue({ returnOnEquity: 0.25, shortInterest: null });
    const d = (await (await stock(new NextRequest("http://localhost/api/stocks/AAA"), { params: Promise.resolve({ ticker: "AAA" }) })).json()).data;
    expect(d.ratios.returnOnEquity).toBe(0.25);
  });
});
