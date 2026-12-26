import { describe, it, expect, vi, beforeEach } from "vitest";

// Yahoo FX quotes by ticker. getRate falls through the (mocked, empty) Redis
// and DB tiers to this fetch.
const PRICES: Record<string, number> = {
  "GBPEUR=X": 1.2,
  "EURGBP=X": 1 / 1.2,
  "EURKRW=X": 1500,
  "USDEUR=X": 0.9,
};

vi.mock("yahoo-finance2", () => ({
  default: class {
    async quote(ticker: string) {
      const p = PRICES[ticker];
      return p ? { regularMarketPrice: p } : null;
    }
  },
}));

let getRate: typeof import("@/lib/services/forex").getRate;

beforeEach(async () => {
  vi.resetModules();
  ({ getRate } = await import("@/lib/services/forex"));
});

describe("getRate", () => {
  it("converts pence (GBp) via GBP ÷ 100", async () => {
    expect(await getRate("GBp", "EUR")).toBeCloseTo(0.012, 12);
  });

  it("converts into pence via GBP × 100", async () => {
    expect(await getRate("EUR", "GBp")).toBeCloseTo(100 / 1.2, 9);
  });

  it("supports KRW through the inverse of EUR→KRW", async () => {
    expect(await getRate("KRW", "EUR")).toBeCloseTo(1 / 1500, 12);
  });

  it("returns 1 for the same currency and null for an unknown pair", async () => {
    expect(await getRate("EUR", "EUR")).toBe(1);
    expect(await getRate("CHF", "EUR")).toBeNull();
  });
});
