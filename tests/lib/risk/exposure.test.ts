import { describe, it, expect } from "vitest";
import { computeExposure, type LookRow } from "@/lib/services/risk/exposure";
import type { BookLine } from "@/lib/services/risk/book";

const line = (p: Partial<BookLine> & { key: string; value: number; sleeve: string }): BookLine => ({
  ticker: null,
  label: p.key,
  weight: p.value / 100_000,
  priceSymbol: null,
  proxy: "BASE_FLAT",
  ...p,
});

// €100k: NVDA 5k and JPM 3k direct, KO 1k, VT 7k (look-through), GLD 5k (gold fund), cash 79k.
const lines: BookLine[] = [
  line({ key: "nvda", ticker: "NVDA", label: "Nvidia", sleeve: "Large companies", value: 5000, priceSymbol: "NVDA", proxy: "SPX" }),
  line({ key: "jpm", ticker: "JPM", label: "JPMorgan", sleeve: "Large companies", value: 3000, priceSymbol: "JPM", proxy: "SPX" }),
  line({ key: "ko", ticker: "KO", label: "Coca-Cola", sleeve: "Large companies", value: 1000, priceSymbol: "KO", proxy: "SPX" }),
  line({ key: "vt", ticker: "VT", label: "All-World", sleeve: "Index funds", value: 7000, priceSymbol: "VT", proxy: "MSCIW" }),
  line({ key: "gold", ticker: "GLD", label: "Gold", sleeve: "Gold & commodities", value: 5000, priceSymbol: "GLD", proxy: "GOLD" }),
  line({ key: "cash", sleeve: "Bonds & cash", value: 79_000 }),
];

const asOf = "2031-09-22T00:00:00.000Z";
const look: LookRow[] = [
  { etf: "VT", kind: "holding", holding: "NVDA", name: "NVIDIA Corp", weight: 0.048, asOf },
  { etf: "VT", kind: "holding", holding: "GOOG", name: "Alphabet C", weight: 0.01, asOf },
  { etf: "VT", kind: "holding", holding: "GOOGL", name: "Alphabet A", weight: 0.02, asOf },
  { etf: "VT", kind: "holding", holding: "2330.TW", name: "TSMC", weight: 0.017, asOf },
  { etf: "VT", kind: "holding", holding: "JPM", name: "JPMorgan", weight: 0.01, asOf },
  { etf: "VT", kind: "sector", holding: "technology", name: null, weight: 0.317, asOf },
  { etf: "VT", kind: "sector", holding: "communication_services", name: null, weight: 0.08, asOf },
  { etf: "VT", kind: "sector", holding: "financial_services", name: null, weight: 0.603, asOf },
];

describe("computeExposure", () => {
  const ex = computeExposure({ lines, lookthrough: look });
  const row = (k: string) => ex.issuers.find((r) => r.key === k)!;

  it("adds ETF look-through to the direct holding", () => {
    expect(row("NVDA").directValue).toBe(5000);
    expect(row("NVDA").viaValue["VT"]).toBeCloseTo(7000 * 0.048, 8);
    expect(row("NVDA").totalPct).toBeCloseTo((5000 + 336) / 100_000, 10);
    expect(ex.answer.lookthrough!.key).toBe("NVDA");
  });

  it("merges share classes and home listings into one issuer", () => {
    expect(row("GOOGL").viaValue["VT"]).toBeCloseTo(7000 * 0.03, 8);
    expect(ex.issuers.find((r) => r.key === "GOOG")).toBeUndefined();
    expect(row("TSM").directValue).toBe(0);
    expect(row("TSM").viaValue["VT"]).toBeCloseTo(7000 * 0.017, 8);
  });

  it("keeps the unnamed rest of each fund as one row and sums to the book", () => {
    const rest = row("REST:VT");
    expect(rest.totalValue).toBeCloseTo(7000 * (1 - 0.105), 8);
    const sum = ex.issuers.reduce((a, r) => a + r.totalValue, 0);
    expect(sum).toBeCloseTo(100_000, 6);
  });

  it("theme matrix sums to the book; Alphabet counts as technology, the rest splits by sector", () => {
    const tm = ex.themeMatrix;
    const all = Object.values(tm.themeTotals).reduce((a, b) => a + b, 0);
    expect(all).toBeCloseTo(100_000, 6);
    expect(tm.cells["Technology"]["Index funds"]).toBeCloseTo(7000 * (0.03 + 0.048), 8);
    // rest tech = (0.317 − NVDA 0.048 − TSMC 0.017) scaled into the rest's 89.5%
    const restTechShare = (0.317 - 0.065) / (0.317 - 0.065 + (0.08 - 0.03) + (0.603 - 0.01));
    // TSMC is not in the registry, so its fund slice counts as tech outside the registry.
    expect(tm.cells["Tech (rest of index)"]["Index funds"]).toBeCloseTo(7000 * 0.895 * restTechShare + 7000 * 0.017, 6);
    expect(ex.answer.coreTechPp).toBeCloseTo((7000 * 0.317) / 100_000, 10);
  });

  it("currency by underlying: gold counts as USD, the USD −10% effect is on USD only", () => {
    const usd = ex.currencies.find((c) => c.currency === "USD")!;
    const other = ex.currencies.find((c) => c.currency === "OTHER")!;
    // NVDA 5000 + JPM 3000 + KO 1000 + gold 5000 + VT 60% (approx) 4200
    expect(usd.value).toBeCloseTo(18_200, 6);
    expect(usd.usdMoveValue).toBeCloseTo(-1820, 6);
    expect(usd.approx).toBe(true);
    expect(other.usdMoveValue).toBe(0);
  });

  it("concentration ignores fund remainders and cash", () => {
    expect(ex.footer.top1Name).toBe("NVDA");
    const named = ex.issuers.filter((r) => r.kind !== "fund-rest" && r.kind !== "cash");
    expect(ex.footer.hhi).toBeCloseTo(named.reduce((a, r) => a + r.totalPct ** 2, 0), 12);
    expect(ex.footer.effective).toBeCloseTo(1 / ex.footer.hhi, 10);
  });
});

describe("computeExposure in another base currency", () => {
  const usd = computeExposure({ lines, lookthrough: look, base: "USD" });

  it("names the base, books cash in it and has no USD move against a USD base", () => {
    expect(usd.currency).toBe("USD");
    expect(usd.issuers.some((r) => r.key === "CASH:USD" && r.name === "USD cash")).toBe(true);
    expect(usd.usdMovePct).toBe(0);
    expect(usd.currencies.every((c) => c.usdMoveValue === 0)).toBe(true);
  });

  it("keeps the dollar move against a euro or pound base", () => {
    const gbp = computeExposure({ lines, lookthrough: look, base: "GBP" });
    expect(gbp.currency).toBe("GBP");
    expect(gbp.usdMovePct).toBe(-10);
    expect(gbp.currencies.find((c) => c.currency === "USD")!.usdMoveValue).toBeLessThan(0);
  });
});
