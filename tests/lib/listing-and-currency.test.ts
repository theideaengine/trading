import { beforeEach, describe, expect, it, vi } from "vitest";

/* Which listing is priced, which currency a figure is in, and what counts towards a total. Made-up figures. */

const getQuote = vi.fn();
vi.mock("@/lib/services/yahooFinance", () => ({ getQuote: (...a: unknown[]) => getQuote(...a) }));
const getRate = vi.fn();
vi.mock("@/lib/services/forex", () => ({ getRate: (...a: unknown[]) => getRate(...a) }));

import { listingCurrency, quoteSymbol, sameListing } from "@/lib/services/listing";
import { valuePortfolios, type PortfolioInput, type PositionInput, type QuoteInput } from "@/lib/services/portfolioValuation";
import { exportRows } from "@/lib/services/portfolioExport";
import { rebalance } from "@/lib/services/rebalance";
import { mergeHoldings, movedMost, noEventText, type Holding } from "@/lib/services/overview";
import { formatPrice } from "@/lib/formatCurrency";
import { parseIBKRCSV } from "@/lib/services/portfolioImport";
import { buildJournal } from "@/lib/services/tradeJournal";

const rate = (from: string, to: string) => {
  const perEur: Record<string, number> = { EUR: 1, USD: 1.25, GBP: 0.8, GBX: 80, GBp: 80 };
  return perEur[from] && perEur[to] ? perEur[to] / perEur[from] : null;
};
const pos = (over: Partial<PositionInput>): PositionInput => ({ id: "p", ticker: "BP", shares: 100, avgCost: 5, currency: "EUR", currentPrice: null, marketValue: null, unrealizedPnl: null, ...over });
const book = (positions: PositionInput[], over: Partial<PortfolioInput> = {}): PortfolioInput => ({ id: "b", name: "Book", broker: "trading212", baseCurrency: "EUR", accountValue: null, accountCurrency: null, positions, realizedByCurrency: [], ...over });
const usReceipt: QuoteInput = { price: 40, change: 1, changePercent: 2, currency: "USD" };
const london: QuoteInput = { price: 500, change: 5, changePercent: 1, currency: "GBp" };

beforeEach(() => {
  getQuote.mockReset();
  getRate.mockReset().mockImplementation(async (from: string, to: string) => rate(from, to));
});

describe("which listing a holding is", () => {
  it("marks pound and pence lines as London, and leaves dollar tickers alone", () => {
    expect([quoteSymbol("BP", "GBX"), quoteSymbol("BP.", "GBP"), quoteSymbol("BT.A", "GBp"), quoteSymbol("BP.L", "GBp"), quoteSymbol("BP", "USD"), quoteSymbol("BP")]).toEqual(["BP.L", "BP.L", "BT-A.L", "BP.L", "BP", "BP"]);
    expect([sameListing("USD", "GBX"), sameListing("GBp", "GBX"), sameListing("USD", null)]).toEqual([false, true, true]);
  });

  it("takes the trading currency from the broker's row, else from the trades", () => {
    expect(listingCurrency({ ticker: "BP", currency: "GBX", valueCurrency: "EUR" })).toBe("GBX");
    expect(listingCurrency({ ticker: "BP", currency: "EUR" }, [{ ticker: "BP", currency: "GBX" }])).toBe("GBX");
    expect(listingCurrency({ ticker: "BP", currency: "EUR" })).toBeNull();
  });

  it("never prices a London line with the American receipt", () => {
    const r = valuePortfolios([book([pos({ listingCurrency: "GBX" })])], new Map([["BP", usReceipt], ["BP.L", london]]), rate, "EUR");
    expect(r.totals.value).toBe(625); // 100 × 500p = £500 = €625
    expect(r.portfolios[0].positions[0].unpriced).toBe(false);
  });

  it("shows a line without a quote of its own listing as unpriced, outside every total", () => {
    const r = valuePortfolios([book([pos({ ticker: "ASML", listingCurrency: "EUR" })])], new Map([["ASML", usReceipt]]), rate, "EUR");
    expect(r.portfolios[0].positions[0]).toMatchObject({ unpriced: true, valueInTotals: null, convertedMarketValue: null, unrealizedPL: 0 });
    expect([r.totals.value, r.totals.costBasis, r.totals.unrealizedPL]).toEqual([0, 0, 0]);
    expect(r.warnings[0]).toContain("No price for ASML");
  });

  it("falls back to the broker's own value for a synced line", () => {
    const row = pos({ ticker: "ASML", shares: 2, avgCost: 500, currency: "EUR", currentPrice: 600, marketValue: 1200, unrealizedPnl: 200, valueCurrency: "EUR", listingCurrency: "EUR" });
    const r = valuePortfolios([book([row], { broker: "T212" })], new Map([["ASML", usReceipt]]), rate, "EUR");
    expect([r.totals.value, r.totals.unrealizedPL]).toEqual([1200, 200]);
  });
});

describe("positions CSV", () => {
  it("writes value and profit in the row's currency, and nothing for a line without a price", async () => {
    getQuote.mockImplementation(async (t: string) => (t === "AAA" ? { price: 100, change: 0, changePercent: 0, currency: "USD" } : null));
    const row = (ticker: string) => ({ id: ticker, ticker, shares: 10, avgCost: 50, currency: "EUR", currentPrice: null, marketValue: null, unrealizedPnl: null, sector: null, industry: null });
    const rows = await exportRows([{ id: "b", name: "Book", broker: "demo", baseCurrency: "EUR", accountValue: null, cash: null, accountCurrency: null, positions: [row("AAA"), row("ZZZ")] }]);
    // 100 dollars = 80 euro a share.
    expect(rows[0].slice(3, 7)).toEqual(["80", "800", "300", "EUR"]);
    expect(rows[1].slice(3, 6)).toEqual(["", "", ""]);
  });
});

describe("rebalance", () => {
  it("works out shares with the price in the base currency", () => {
    const r = rebalance([{ ticker: "AAA", shares: 10, currentPrice: 100, convertedMarketValue: 800 }, { ticker: "BBB", shares: 1, currentPrice: 4000, convertedMarketValue: 3200 }], { AAA: 40 }, 0);
    expect(r.rows[0]).toMatchObject({ action: "BUY", amount: 800, shares: 10 });
  });

  it("counts cash as part of the whole", () => {
    const r = rebalance([{ ticker: "AAA", shares: 100, currentPrice: 100, convertedMarketValue: 10_000 }], { AAA: 50 }, 10_000);
    expect(r.rows[0]).toMatchObject({ currentPct: 50, action: "HOLD" });
    expect([r.total, r.investedPct]).toEqual([20_000, 50]);
  });
});

describe("overview", () => {
  const h = (over: Partial<Holding>): Holding => ({ id: "h", ticker: "AAA", shares: 1, dailyChangePercent: 1, unrealizedPLPercent: 0, valueInTotals: 110, dailyChangeInTotals: 1, costInTotals: 100, unrealizedPLInTotals: 10, unpriced: false, positionCurrency: "USD", fxLeftOut: false, ...over });

  it("adds both accounts of one share into every figure", () => {
    const [m] = mergeHoldings([h({}), h({ valueInTotals: 390, dailyChangeInTotals: 3, costInTotals: 300, unrealizedPLInTotals: 90, unrealizedPLPercent: 30 })]);
    expect(m).toMatchObject({ shares: 2, valueInTotals: 500, dailyChangeInTotals: 4, unrealizedPLPercent: 25 });
  });

  it("names the holding that moved the total most in the base currency", () => {
    const list = [h({ ticker: "PENCE", dailyChangeInTotals: 2 }), h({ ticker: "DOLLAR", dailyChangeInTotals: 9 })];
    expect(movedMost(list, 11)?.ticker).toBe("DOLLAR");
  });

  it("only says there is nothing coming when every name was looked up", () => {
    expect(noEventText(null, 0)).toBe("Dates are not available right now");
    expect(noEventText(8, 8)).toBe("Dates not looked up yet");
    expect(noEventText(8, 1)).toBe("Nothing in the next 14 days among the dates looked up");
    expect(noEventText(8, 0)).toBe("Nothing in the next 14 days");
  });
});

describe("amounts in their own currency", () => {
  it("keeps pence as pence and gives an unknown currency no sign", () => {
    expect([formatPrice(571.3, "GBp"), formatPrice(12, "EUR"), formatPrice(12, null)]).toEqual(["571.30p", "€12.00", "12.00"]);
  });

  it("does not turn a pence trade into pounds in the journal", () => {
    const ex = (side: string, price: number, at: string) => ({ portfolioId: "p", ticker: "BP", side, shares: 10, price, fees: 0, executedAt: at, currency: "GBp" });
    const j = buildJournal([ex("BUY", 500, "2031-01-01"), ex("SELL", 600, "2031-01-02")], (c) => (c === "GBp" ? 0.0125 : null));
    expect(j.closedTrades[0]).toMatchObject({ currency: "GBp", pnl: 1000, pnlUsd: 12.5 });
  });

  it("reads thousands separators in a broker file", () => {
    const csv = 'Open Positions,Data,Summary,Stocks,USD,AAA,"1,000",1,"1,234.5",0';
    expect(parseIBKRCSV(csv).positions[0]).toMatchObject({ shares: 1000, avgCost: 1234.5 });
  });
});
