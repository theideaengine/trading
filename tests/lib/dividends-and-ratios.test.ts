import { describe, expect, it, vi } from "vitest";

/* The dividend estimate across currencies, and the ratio names the data provider uses. Made-up figures, no network. */

const position = (ticker: string, currency: string) => ({ ticker, shares: 100, currency, valueCurrency: null });
vi.mock("@/lib/prisma", () => ({
  prisma: {
    portfolio: {
      findMany: async () => [{ positions: [position("AAA", "USD"), position("BBB", "EUR")], trades: [{ ticker: "BBB", currency: "GBX" }] }],
    },
  },
}));
vi.mock("@/lib/auth", () => ({ verifyAuth: async () => ({ userId: "u" }) }));
vi.mock("@/lib/services/baseCurrency", () => ({ getBaseCurrency: async () => "EUR" }));
vi.mock("@/lib/services/forex", () => ({ getRate: async (from: string) => ({ USD: 0.8, GBp: 0.012 })[from] ?? null }));
vi.mock("@/lib/services/yahooFinance", () => ({
  getQuote: async (t: string) =>
    ({ AAA: { price: 50, currency: "USD", dividendYield: 0.02 }, "BBB.L": { price: 500, currency: "GBp", dividendYield: 0.04 } })[t] ?? null,
}));
vi.mock("@/lib/services/cache", () => ({
  TTL: { FUNDAMENTALS: 1 },
  getCached: async (key: string) => (key.startsWith("fmp:ratios") ? [{ priceToEarningsRatio: 20, priceToBookRatio: 3, debtToEquityRatio: 0.5, currentRatio: 1.2 }] : []),
  setCache: async () => {},
}));

import { GET } from "@/app/api/dividends/route";
import { getRatios } from "@/lib/services/fmp";

describe("dividend estimate", () => {
  it("converts each holding's income into the base currency; pence are not dollars", async () => {
    const d = (await (await GET()).json()).data;
    // 100 × 1 USD = 80 euro; 100 × 20p = 2,000p = 24 euro.
    expect(d.currency).toBe("EUR");
    expect(d.annualEstimate).toBeCloseTo(80 + 24, 8);
    expect(d.holdings.map((h: { ticker: string; currency: string }) => [h.ticker, h.currency])).toEqual([["AAA", "USD"], ["BBB", "GBp"]]);
  });
});

describe("company ratios", () => {
  it("reads the provider's current field names", async () => {
    expect((await getRatios("AAA", 1))[0]).toMatchObject({ peRatio: 20, pbRatio: 3, debtEquityRatio: 0.5, currentRatio: 1.2 });
  });
});
