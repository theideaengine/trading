import { beforeEach, describe, expect, it, vi } from "vitest";

const yahoo = vi.hoisted(() => ({ getHistoricalPrices: vi.fn(), getQuote: vi.fn() }));
vi.mock("@/lib/services/yahooFinance", () => yahoo);
const fx = vi.hoisted(() => ({ getRate: vi.fn() }));
vi.mock("@/lib/services/forex", () => fx);

import { computePortfolioRisk } from "@/lib/services/portfolioRisk";
import { bookInBase, closesInBase, valueOnDay } from "@/lib/services/pricesInBase";

const day = (date: string, close: number) => ({ date, close });
const DAYS = ["2031-03-02", "2031-03-03", "2031-03-04"];

beforeEach(() => vi.clearAllMocks());

describe("valueOnDay and closesInBase", () => {
  it("takes the last value on or before the day, and the first one before that", () => {
    const at = valueOnDay([day("2031-03-04", 3), day("2031-03-02", 1)])!;
    expect([at("2031-03-01"), at("2031-03-02"), at("2031-03-03"), at("2031-03-09")]).toEqual([1, 1, 1, 3]);
    expect(valueOnDay([])).toBeNull();
  });
  it("keeps the last close on a day the exchange was shut, and has none before the first", () => {
    const closes = closesInBase([day("2031-03-02", 10), day("2031-03-04", 12)], ["2031-02-27", ...DAYS], () => 2);
    expect([...closes]).toEqual([["2031-03-02", 20], ["2031-03-03", 20], ["2031-03-04", 24]]);
  });
});

describe("bookInBase", () => {
  const history: Record<string, { date: string; close: number }[]> = {
    "USDEUR=X": [day("2031-01-05", 0.8), day("2031-03-02", 0.9), day("2031-03-04", 0.5)],
    "GBPEUR=X": [day("2031-03-02", 1.2)],
  };
  // The London line is quoted under its ".L" symbol.
  const currency: Record<string, string> = { AAA: "USD", BBB: "GBp", "BBB.L": "GBp", CCC: "EUR", DDD: "XXX" };
  beforeEach(() => {
    yahoo.getHistoricalPrices.mockImplementation(async (t: string) => history[t] ?? []);
    yahoo.getQuote.mockImplementation(async (t: string) => ({ currency: currency[t] }));
  });
  const book = (tickers: string[]) => ({
    trades: tickers.map((ticker) => ({ ticker, price: 100, fees: 1, currency: currency[ticker], executedAt: new Date("2031-01-06T10:00:00Z") })),
    positions: [],
    bars: new Map(tickers.map((t) => [t, [day("2031-03-02", 100), day("2031-03-04", 100)]])),
    days: DAYS,
  });

  it("converts each close with the rate of its day, and a purchase with the rate of the purchase day", async () => {
    const r = await bookInBase(book(["AAA"]), "EUR");
    expect([...r.prices.get("AAA")!.values()]).toEqual([90, 90, 50]);
    expect(r.trades[0]).toMatchObject({ price: 80, fees: 0.8 });
  });
  it("reads London prices as pence and leaves the base currency alone", async () => {
    const r = await bookInBase(book(["BBB", "CCC"]), "EUR");
    expect(r.prices.get("BBB")!.get("2031-03-02")).toBeCloseTo(1.2, 10); // 100 pence
    expect(r.prices.get("CCC")!.get("2031-03-02")).toBe(100);
  });
  it("leaves out and names a ticker without a rate, never 1:1", async () => {
    const r = await bookInBase(book(["AAA", "DDD"]), "EUR");
    expect(r.excluded).toEqual(["DDD"]);
    expect(r.prices.has("DDD")).toBe(false);
    expect(r.trades.map((t) => t.ticker)).toEqual(["AAA"]);
  });
});

describe("computePortfolioRisk", () => {
  const bars = Array.from({ length: 30 }, (_, i) => ({ date: `2031-01-${String(i + 1).padStart(2, "0")}`, open: 100, high: 102, low: 98, close: 100, volume: 0 }));
  it("adds holdings up in the base currency: pence are not dollars", async () => {
    yahoo.getHistoricalPrices.mockResolvedValue(bars);
    yahoo.getQuote.mockImplementation(async (t: string) => ({ currency: t === "BBB" ? "GBp" : t === "DDD" ? "XXX" : "USD" }));
    fx.getRate.mockImplementation(async (c: string) => ({ USD: 0.9, GBp: 0.012 })[c] ?? null);
    const r = await computePortfolioRisk([{ ticker: "AAA", shares: 10 }, { ticker: "BBB", shares: 10 }, { ticker: "DDD", shares: 10 }], "EUR");
    expect(r.totalValue).toBeCloseTo(1000 * 0.9 + 1000 * 0.012, 8);
    expect(r.excluded).toEqual(["DDD"]);
    const a = r.rows.find((x) => x.ticker === "AAA")!;
    expect(a.risk).toBeCloseTo(10 * 2 * a.atr! * 0.9, 8);
    expect(r.rows.find((x) => x.ticker === "DDD")!.risk).toBeNull();
    expect(r.baseCurrency).toBe("EUR");
  });
});
