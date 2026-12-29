import { beforeEach, describe, expect, it, vi } from "vitest";

/* The statistics, against figures worked out by hand or by brute force. Made-up series, no network. */

const getHistoricalPrices = vi.fn();
const getQuote = vi.fn();
vi.mock("@/lib/services/yahooFinance", () => ({ getHistoricalPrices: (...a: unknown[]) => getHistoricalPrices(...a), getQuote: (...a: unknown[]) => getQuote(...a) }));
vi.mock("@/lib/services/forex", () => ({ getRate: async (from: string) => (from === "TWD" ? 0.03 : 1) }));
const getCashFlow = vi.fn();
vi.mock("@/lib/services/fmp", () => ({ getCashFlow: (...a: unknown[]) => getCashFlow(...a) }));
const getCryptoBars = vi.fn();
vi.mock("@/lib/services/crypto", () => ({
  getCryptoBars: (...a: unknown[]) => getCryptoBars(...a),
  getCryptoTickers: async () => [{ base: "AAA", rawSymbol: "AAAUSDT", quoteVolume: 1 }],
  getCryptoNameMap: async () => ({}),
}));

import { buildReturnsMatrix, periodsPerYear } from "@/lib/services/analytics/returns";
import { computeRiskMetrics } from "@/lib/services/analytics/riskMetrics";
import { optimizePortfolio } from "@/lib/services/analytics/optimization";
import { computeDcf, dcfValuation } from "@/lib/services/analytics/dcf";
import { computePerformanceStats } from "@/lib/services/performanceStats";
import { computePortfolioRisk } from "@/lib/services/portfolioRisk";
import { computeRelativeStrength } from "@/lib/services/relativeStrength";
import { runBacktest } from "@/lib/services/backtest";
import { resampleWeekly } from "@/lib/services/signals";
import { scanCryptoORB } from "@/lib/services/cryptoScan";
import { monthLabel } from "@/lib/services/goals";
import { computeExposure } from "@/lib/services/risk/exposure";

const DAY = 86_400_000;
const iso = (i: number, from = Date.UTC(2031, 0, 1)) => new Date(from + i * DAY).toISOString().slice(0, 10);
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;

/** Repeatable noise. */
function noise(seed: number) {
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

beforeEach(() => vi.clearAllMocks());

describe("risk metrics", () => {
  it("Sortino divides by the downside deviation against the risk-free rate, also when every loss is alike", () => {
    const r = [0.02, -0.01, 0.02, -0.01, 0.02, -0.01];
    const target = 0.04 / 252;
    const downside = Math.sqrt(r.reduce((s, x) => s + Math.min(0, x - target) ** 2, 0) / r.length);
    expect(computeRiskMetrics(r).sortino_ratio).toBeCloseTo((mean(r) * 252 - 0.04) / (downside * Math.sqrt(252)), 3);
  });

  it("counts 365 days a year for a crypto basket only", () => {
    expect([periodsPerYear(["BTC-USD", "ETH-EUR"]), periodsPerYear(["BTC-USD", "AAPL"]), periodsPerYear(["AAPL"])]).toEqual([365, 252, 252]);
  });

  it("takes returns between shared dates, so a weekend move is not lost", async () => {
    getHistoricalPrices.mockImplementation(async (t: string) =>
      t === "AAA"
        ? [{ date: "2031-01-03", close: 100 }, { date: "2031-01-06", close: 101 }]
        : [{ date: "2031-01-03", close: 100 }, { date: "2031-01-04", close: 150 }, { date: "2031-01-06", close: 165 }],
    );
    const m = await buildReturnsMatrix(["AAA", "BBB"]);
    expect(m.dates).toEqual(["2031-01-06"]);
    expect(m.returns[1][0]).toBeCloseTo(0.65, 10);
  });

  it("annualises a value history with the steps a year it has: daily snapshots count weekends", () => {
    const g = noise(7);
    let value = 1000;
    const points = Array.from({ length: 61 }, (_, i) => ({ date: iso(i), value: i ? (value *= 1 + 0.01 * g()) : value, flow: 0 }));
    const r = points.slice(1).map((p, i) => p.value / points[i].value - 1);
    const sd = Math.sqrt(r.reduce((s, x) => s + (x - mean(r)) ** 2, 0) / (r.length - 1));
    expect(computePerformanceStats(points).volatilityPct).toBeCloseTo(sd * Math.sqrt(365) * 100, 6);
  });
});

describe("efficient frontier", () => {
  it("has no point that a brute-force search beats", () => {
    const series = [[0.1, 0.25], [0.9, 0.5], [0.3, 0.3], [0.6, 0.45]].map(([mu, sigma], k) => {
      const g = noise(k + 1);
      return Array.from({ length: 504 }, () => mu / 252 + (sigma / Math.sqrt(252)) * g());
    });
    const o = optimizePortfolio(["A", "B", "C", "D"], series);
    const ann = series.map((s) => mean(s) * 252);
    const cov = series.map((a) => series.map((b) => (a.reduce((s, x, i) => s + (x - mean(a)) * (b[i] - mean(b)), 0) / (a.length - 1)) * 252));
    // Every mix in steps of 2 %.
    const grid: { ret: number; vol: number }[] = [];
    for (let i = 0; i <= 50; i++)
      for (let j = 0; i + j <= 50; j++)
        for (let k = 0; i + j + k <= 50; k++) {
          const w = [i, j, k, 50 - i - j - k].map((x) => x / 50);
          let v = 0;
          for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) v += w[a] * w[b] * cov[a][b];
          grid.push({ ret: w.reduce((s, x, a) => s + x * ann[a], 0) * 100, vol: Math.sqrt(v) * 100 });
        }
    for (const point of o.frontier) {
      const beaten = grid.some((q) => q.ret >= point.return + 0.05 && q.vol <= point.volatility - 0.05);
      expect(beaten, `${point.return}/${point.volatility}`).toBe(false);
    }
    // It runs from the least risky mix up to the highest-returning asset, never backwards.
    expect(o.frontier[0].volatility).toBeLessThanOrEqual(Math.min(...grid.map((q) => q.vol)) + 0.01);
    expect(o.frontier[o.frontier.length - 1].return).toBeCloseTo(Math.max(...ann) * 100, 1);
    for (let i = 1; i < o.frontier.length; i++) expect(o.frontier[i].return).toBeGreaterThanOrEqual(o.frontier[i - 1].return - 0.01);
  });
});

describe("correlation and relative strength", () => {
  it("pairs returns by date, not by place in the list", async () => {
    const g = noise(3);
    let price = 100;
    const all = Array.from({ length: 140 }, (_, i) => ({ date: iso(i), close: (price *= 1 + 0.02 * g()), high: price, low: price }));
    // The second share moves with the first but its exchange is shut every seventh day.
    getHistoricalPrices.mockImplementation(async (t: string) => (t === "AAA" ? all : all.filter((_, i) => i % 7 !== 3)));
    getQuote.mockResolvedValue({ currency: "EUR" });
    const r = await computePortfolioRisk([{ ticker: "AAA", shares: 1 }, { ticker: "BBB", shares: 1 }], "EUR");
    expect(r.correlation.matrix[0][1]).toBe(1);
  });

  it("has a 12-month change: it asks for more than a year of bars", async () => {
    getHistoricalPrices.mockImplementation(async (_t: string, period: string) =>
      Array.from({ length: period === "1y" ? 251 : 502 }, (_, i) => ({ date: iso(i), close: 100 + i })),
    );
    getQuote.mockResolvedValue({ name: "A", price: 1, currency: "USD" });
    const [row] = await computeRelativeStrength(["AAA"]);
    expect(row.ret12m).toBeCloseTo((601 / 349 - 1) * 100, 8);
  });
});

describe("time", () => {
  it("counts a crypto year as 365 bars", () => {
    const bars = Array.from({ length: 730 }, (_, i) => ({ date: iso(i), close: 100 + i, high: 101 + i, low: 99 + i }));
    expect(runBacktest(bars, "sma_cross", {}, 365).diagnostics.years).toBe(2);
  });

  it("cuts weeks from Monday to Sunday", () => {
    // Monday 21 to Thursday 24 December 2026, then Monday 28.
    const bars = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"].map((date, i) => ({ date, close: i + 1 }));
    expect(resampleWeekly(bars)).toEqual([4, 5]);
  });

  it("compares crypto volume with whole prior days only", async () => {
    const today = Date.UTC(2031, 0, 10);
    vi.useFakeTimers({ now: today + 12 * 3600_000, toFake: ["Date"] });
    const bar = (time: number) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 10 });
    // One whole prior day, one that starts at 11:00, and today: the same volume each half day.
    const half = (start: number, from: number) => Array.from({ length: 12 - from }, (_, h) => bar(start + (from + h) * 3600_000));
    getCryptoBars.mockResolvedValue([...half(today - 2 * DAY, 11), ...half(today - DAY, 0), ...half(today, 0)]);
    const r = await scanCryptoORB(5);
    expect(r.rows[0].rvol).toBeCloseTo(1, 10);
    vi.useRealTimers();
  });

  it("names every month, also from the end of one", () => {
    const from = new Date("2026-12-29T10:00:00Z");
    expect([0, 1, 2, 3].map((m) => monthLabel(from, m))).toEqual(["Dec 2026", "Jan 2027", "Feb 2027", "Mar 2027"]);
  });
});

describe("exposure and DCF", () => {
  it("counts an unlisted plain ticker as dollars", () => {
    const e = computeExposure({ lines: [{ key: "a", ticker: "NFLX", label: "NFLX", sleeve: "Other", value: 1000, weight: 1, priceSymbol: "NFLX", proxy: "MSCIW" }], lookthrough: [] });
    expect(e.answer.usdPct).toBe(1);
  });

  it("converts the cash flow from the reporting currency before it is compared with the price", async () => {
    getQuote.mockResolvedValue({ price: 100, marketCap: 100_000, currency: "USD" });
    getCashFlow.mockResolvedValue([{ freeCashFlow: 200_000, reportedCurrency: "TWD" }]);
    const r = await computeDcf("AAA");
    expect(r.fairValuePerShare).toBeCloseTo(dcfValuation(6000, 1000).fairValuePerShare, 2);
  });

  it("states a London fair value in pence, like the price", async () => {
    getQuote.mockResolvedValue({ price: 500, marketCap: 5000, currency: "GBp" });
    getCashFlow.mockResolvedValue([{ freeCashFlow: 300, reportedCurrency: "GBP" }]);
    const r = await computeDcf("AAA.L");
    expect(r.fairValuePerShare).toBeCloseTo(dcfValuation(300, 1000).fairValuePerShare * 100, 1);
  });
});
