import { describe, it, expect } from "vitest";
import {
  valuePortfolios,
  type PortfolioInput,
  type PositionInput,
  type QuoteInput,
} from "@/lib/services/portfolioValuation";
import {
  makeRateFn,
  requiredPairs,
  toMajorCurrency,
} from "@/lib/services/fxUnits";

// USD→EUR 0.9, GBP→EUR 1.2; the reverse pairs are what a live fetch returns too.
const TABLE = {
  "USD:EUR": 0.9,
  "EUR:USD": 1 / 0.9,
  "GBP:EUR": 1.2,
  "EUR:GBP": 1 / 1.2,
};
const rate = makeRateFn(TABLE);

function pos(p: Partial<PositionInput> & { ticker: string }): PositionInput {
  return {
    id: p.ticker,
    shares: 1,
    avgCost: 0,
    currency: "USD",
    currentPrice: null,
    marketValue: null,
    unrealizedPnl: null,
    ...p,
  };
}

function book(p: Partial<PortfolioInput> & { id: string }): PortfolioInput {
  return {
    name: p.id,
    broker: "ibkr",
    baseCurrency: "EUR",
    accountValue: null,
    accountCurrency: null,
    positions: [],
    realizedByCurrency: [],
    ...p,
  };
}

describe("valuePortfolios in another base currency", () => {
  const usdRate = makeRateFn({ "EUR:USD": 1 / 0.9, "GBP:USD": 1.2 / 0.9, "USD:EUR": 0.9 });

  it("sums every book in the currency asked for and names it", () => {
    const books = [
      book({ id: "manual", broker: "manual", accountValue: 1_800, accountCurrency: "EUR" }),
      book({ id: "live", positions: [pos({ ticker: "AAA", shares: 10, avgCost: 90 })], cash: 90, accountCurrency: "USD" }),
    ];
    const quotes = new Map<string, QuoteInput>([["AAA", { price: 100, change: 2, changePercent: 2, currency: "USD" }]]);
    const r = valuePortfolios(books, quotes, usdRate, "USD");
    expect(r.totals.currency).toBe("USD");
    // 1,800 EUR = 2,000 USD; 10 x 100 USD + 90 USD cash = 1,090 USD.
    expect(r.totals.value).toBeCloseTo(3_090, 6);
    expect(r.totals.unrealizedPL).toBeCloseTo(100, 6);
    expect(r.totals.dailyChange).toBeCloseTo(20, 6);
    expect(r.portfolios[1].positions[0].valueInTotals).toBeCloseTo(1_000, 6);
  });

  it("keeps the euro as the default totals currency", () => {
    const r = valuePortfolios([book({ id: "x", positions: [pos({ ticker: "AAA", shares: 1, avgCost: 90 })] })], new Map([["AAA", { price: 100, change: 0, changePercent: 0, currency: "USD" }]]), rate);
    expect(r.totals.currency).toBe("EUR");
    expect(r.totals.value).toBeCloseTo(90, 6);
  });

  it("names the base currency in the warning when a rate is missing", () => {
    const r = valuePortfolios([book({ id: "x", positions: [pos({ ticker: "AAA", currency: "SEK", avgCost: 10 })] })], new Map([["AAA", { price: 10, change: 0, changePercent: 0, currency: "SEK" }]]), usdRate, "USD");
    expect(r.warnings.join(" ")).toContain("excluded from the USD totals");
  });
});

describe("fxUnits", () => {
  it("maps pence to pounds and keeps case-sensitive codes", () => {
    expect(toMajorCurrency("GBp")).toEqual({ code: "GBP", toMajor: 0.01 });
    expect(toMajorCurrency("GBX")).toEqual({ code: "GBP", toMajor: 0.01 });
    expect(toMajorCurrency("GBP")).toEqual({ code: "GBP", toMajor: 1 });
    expect(toMajorCurrency("usd")).toEqual({ code: "USD", toMajor: 1 });
  });

  it("converts GBp through GBP ÷ 100 and never guesses a missing pair", () => {
    expect(rate("GBp", "EUR")).toBeCloseTo(0.012, 12);
    expect(rate("EUR", "GBp")).toBeCloseTo(100 / 1.2, 9);
    expect(rate("EUR", "EUR")).toBe(1);
    expect(rate("KRW", "EUR")).toBeNull();
  });

  it("lists the major pairs a valuation needs", () => {
    const pairs = requiredPairs(["GBp", "USD", "EUR"], ["EUR"]);
    expect(pairs).toEqual([
      { from: "GBP", to: "EUR" },
      { from: "USD", to: "EUR" },
    ]);
  });
});

describe("valuePortfolios", () => {
  it("values a manual book at its account value — CFD notional is exposure, not value", () => {
    const cfdBook = book({
      id: "t212",
      broker: "manual",
      accountValue: 12000,
      accountCurrency: "EUR",
      positions: [
        // 300 × $200 + 10 × $7,000 = $130k of notional in a €12k account
        pos({ ticker: "ABC", shares: 300, avgCost: 200, currency: "USD", unrealizedPnl: -90 }),
        pos({ ticker: "XYZ Index", shares: 10, avgCost: 7000, currency: "USD", unrealizedPnl: 80 }),
      ],
    });
    const r = valuePortfolios([cfdBook], new Map(), rate);
    expect(r.portfolios[0].valueSource).toBe("accountValue");
    expect(r.portfolios[0].value).toBe(12000);
    expect(r.totals.value).toBe(12000);
    // The notional is reported, but only as exposure.
    expect(r.totals.exposure).toBeGreaterThan(100000);
    expect(r.portfolios[0].exposure).toBe(r.totals.exposure);
    // Typed P&L is in the row currency (USD) and converted to EUR.
    expect(r.totals.unrealizedPL).toBeCloseTo((-90 + 80) * 0.9, 2);
  });

  it("adds uninvested cash to a live (API-synced) book, converted to EUR", () => {
    const live = book({
      id: "t212-invest",
      broker: "T212",
      accountCurrency: "EUR",
      cash: 900,
      positions: [pos({ ticker: "TSM", shares: 20, avgCost: 440, currency: "USD" })],
    });
    const quotes = new Map([["TSM", { price: 450, change: 0, changePercent: 0, currency: "USD" }]]);
    const r = valuePortfolios([live], quotes, rate);
    expect(r.portfolios[0].valueSource).toBe("positions");
    expect(r.portfolios[0].value).toBeCloseTo(20 * 450 * 0.9 + 900, 2);
  });

  it("excludes a manual book without an account value — never falls back to notional", () => {
    const r = valuePortfolios(
      [
        book({
          id: "ibkr",
          broker: "manual",
          positions: [pos({ ticker: "ABC", shares: 60, avgCost: 200, marketValue: 30000 })],
        }),
      ],
      new Map(),
      rate,
    );
    expect(r.portfolios[0].value).toBeNull();
    expect(r.portfolios[0].includedInTotals).toBe(false);
    expect(r.totals.value).toBe(0);
    expect(r.totals.portfoliosExcluded).toBe(1);
    expect(r.warnings.join(" ")).toContain("no account value recorded");
  });

  it("converts every book to EUR before summing", () => {
    const quotes = new Map<string, QuoteInput>([
      ["AAPL", { price: 200, change: 2, changePercent: 1, currency: "USD" }],
    ]);
    const r = valuePortfolios(
      [
        book({ id: "usd-live", baseCurrency: "USD", positions: [pos({ ticker: "AAPL", shares: 10, avgCost: 150 })] }),
        book({ id: "eur-manual", broker: "manual", accountValue: 1000, accountCurrency: "EUR" }),
        book({ id: "gbp-manual", broker: "manual", accountValue: 1000, accountCurrency: "GBP" }),
      ],
      quotes,
      rate,
    );
    // $2,000 → €1,800 ; €1,000 ; £1,000 → €1,200
    expect(r.totals.value).toBe(4000);
    expect(r.totals.dailyChange).toBe(18); // 10 × $2 × 0.9
    // per-portfolio figures stay in the book's base currency
    expect(r.portfolios[0].totalConvertedMarketValue).toBe(2000);
  });

  it("excludes rows without an FX rate from totals and flags them", () => {
    const quotes = new Map<string, QuoteInput>([
      ["005930.KS", { price: 200000, change: 0, changePercent: 0, currency: "KRW" }],
      ["AAPL", { price: 100, change: 0, changePercent: 0, currency: "USD" }],
    ]);
    const r = valuePortfolios(
      [
        book({
          id: "live",
          positions: [
            pos({ ticker: "005930.KS", shares: 5, avgCost: 150000, currency: "KRW" }),
            pos({ ticker: "AAPL", shares: 10, avgCost: 80 }),
          ],
        }),
      ],
      quotes,
      rate,
    );
    const [krw, aapl] = r.portfolios[0].positions;
    expect(krw.fxMissing).toBe(true);
    expect(krw.convertedMarketValue).toBeNull();
    expect(aapl.fxMissing).toBe(false);
    expect(r.totals.value).toBe(900); // AAPL only: $1,000 × 0.9
    expect(r.portfolios[0].totalConvertedMarketValue).toBe(900);
    expect(r.warnings.some((w) => w.includes("No FX rate for KRW"))).toBe(true);
  });

  it("values a GBp (pence) quote at GBP ÷ 100", () => {
    const quotes = new Map<string, QuoteInput>([
      ["SHEL.L", { price: 5000, change: 10, changePercent: 0.2, currency: "GBp" }],
    ]);
    const r = valuePortfolios(
      [book({ id: "lse", positions: [pos({ ticker: "SHEL.L", shares: 100, avgCost: 40, currency: "GBP" })] })],
      quotes,
      rate,
    );
    // 100 × 5,000p = £5,000 → €6,000 (not €600,000)
    expect(r.totals.value).toBe(6000);
    // cost 100 × £40 = £4,000 → €4,800
    expect(r.totals.costBasis).toBe(4800);
    expect(r.totals.unrealizedPL).toBe(1200);
  });

  it("values cost in the position currency and market value in the quote currency", () => {
    // A T212 import keeps EUR cost while Yahoo quotes the stock in USD.
    const quotes = new Map<string, QuoteInput>([
      ["AMD", { price: 200, change: 0, changePercent: 0, currency: "USD" }],
    ]);
    const r = valuePortfolios(
      [book({ id: "t212-import", broker: "trading212", positions: [pos({ ticker: "AMD", shares: 10, avgCost: 150, currency: "EUR" })] })],
      quotes,
      rate,
    );
    const p = r.portfolios[0].positions[0];
    expect(p.positionCurrency).toBe("USD");
    expect(p.costCurrency).toBe("EUR");
    expect(p.convertedMarketValue).toBe(1800); // $2,000 × 0.9
    expect(p.convertedCostBasis).toBe(1500);
    expect(p.convertedUnrealizedPL).toBe(300);
  });

  it("converts realized lots per currency before adding them", () => {
    const r = valuePortfolios(
      [
        book({
          id: "mixed",
          broker: "manual",
          accountValue: 0,
          accountCurrency: "EUR",
          realizedByCurrency: [
            { currency: "EUR", amount: 100 },
            { currency: "USD", amount: 100 },
          ],
        }),
      ],
      new Map(),
      rate,
    );
    expect(r.portfolios[0].realizedGain).toBe(190);
    expect(r.totals.realized).toBe(190);
  });
});

describe("rows written by a broker sync: value + P&L in the account currency (made-up values)", () => {
  // 10 shares bought at $100 when a dollar cost €0.80 (paid €800), now $120 at €0.90 = €1,080.
  const synced = pos({
    ticker: "ABC", shares: 10, avgCost: 100, currentPrice: 120,
    marketValue: 1080, unrealizedPnl: 280, valueCurrency: "EUR",
  });

  it("does not convert a euro value to euros again in a hand-kept book", () => {
    const r = valuePortfolios([book({ id: "m", broker: "manual", accountValue: 1100, positions: [synced] })], new Map(), rate);
    expect(r.totals.exposure).toBe(1080);
    expect(r.totals.unrealizedPL).toBe(280);
    expect(r.totals.costBasis).toBe(800);
    // The prices of the row stay in the share's own currency.
    expect(r.portfolios[0].positions[0]).toMatchObject({ positionCurrency: "USD", currentPrice: 120, marketValue: 1200 });
  });

  it("shows the broker's own euro result in a live book, and follows the live price from there", () => {
    const live = book({ id: "l", positions: [synced] });
    const q = (price: number) => new Map<string, QuoteInput>([["ABC", { price, change: 0, changePercent: 0, currency: "USD" }]]);
    expect(valuePortfolios([live], q(120), rate).totals.unrealizedPL).toBe(280);
    expect(valuePortfolios([live], q(130), rate).totals.unrealizedPL).toBe(370);
  });

  it("a typed row (no value currency) is still read in its own currency", () => {
    const typed = pos({ ticker: "ABC", shares: 10, avgCost: 100, currentPrice: 120, marketValue: 1200, unrealizedPnl: 200 });
    const r = valuePortfolios([book({ id: "m", broker: "manual", accountValue: 1, positions: [typed] })], new Map(), rate);
    expect(r.totals.unrealizedPL).toBe(180);
  });
});
