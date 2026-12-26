import { describe, it, expect } from "vitest";
import {
  runBacktest,
  verifyNoLookahead,
  DEFAULT_PARAMS,
  type StrategyId,
} from "@/lib/services/backtest";

interface Bar {
  date: string;
  close: number;
  high: number;
  low: number;
}

/** Deterministic synthetic series — a drifting sine so SMA crosses actually
 * happen, with no RNG so the assertions stay stable run to run. */
function makeBars(n: number, opts: { drift?: number; amp?: number } = {}): Bar[] {
  const { drift = 0.0004, amp = 0.12 } = opts;
  const bars: Bar[] = [];
  const start = new Date("2018-01-01").getTime();
  for (let i = 0; i < n; i++) {
    const close = 100 * Math.exp(drift * i) * (1 + amp * Math.sin(i / 27));
    bars.push({
      date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
      close,
      high: close * 1.01,
      low: close * 0.99,
    });
  }
  return bars;
}

/** A series that falls hard in the middle, so buy & hold posts a real drawdown. */
function makeBarsWithCrash(n: number): Bar[] {
  const bars = makeBars(n);
  const from = Math.floor(n * 0.4);
  const to = Math.floor(n * 0.6);
  return bars.map((b, i) => {
    if (i < from) return b;
    const depth = i >= to ? 0.65 : 1 - 0.35 * ((i - from) / (to - from));
    const close = b.close * depth;
    return { ...b, close, high: close * 1.01, low: close * 0.99 };
  });
}

const codes = (r: ReturnType<typeof runBacktest>) =>
  r.diagnostics.warnings.map((w) => w.code);

describe("verifyNoLookahead", () => {
  const strategies: StrategyId[] = ["sma_cross", "rsi_reversal"];

  for (const strategy of strategies) {
    it(`passes for ${strategy} — decisions depend only on past bars`, () => {
      const bars = makeBars(600);
      const result = runBacktest(bars, strategy);
      expect(result.diagnostics.lookaheadSafe).toBe(true);
    });
  }

  it("catches a leak when a decision array is built from the future", () => {
    const bars = makeBars(400);
    // Deliberately corrupt: claim we wanted a position on bar i based on whether
    // the NEXT bar rose. That is the classic look-ahead bug, and the checker
    // must reject it rather than quietly agree.
    const cheating = bars.map((b, i) =>
      i < bars.length - 1 ? bars[i + 1].close > b.close : false,
    );
    expect(
      verifyNoLookahead(bars, "sma_cross", DEFAULT_PARAMS, cheating),
    ).toBe(false);
  });

  it("returns true for a series too short to judge", () => {
    const bars = makeBars(10);
    expect(verifyNoLookahead(bars, "sma_cross", DEFAULT_PARAMS, [])).toBe(true);
  });
});

describe("backtest diagnostics", () => {
  it("flags a sample under two years as high severity", () => {
    const result = runBacktest(makeBars(300), "sma_cross");
    const short = result.diagnostics.warnings.find((w) => w.code === "SHORT_SAMPLE");
    expect(short).toBeDefined();
    expect(short?.severity).toBe("high");
    expect(result.diagnostics.years).toBeLessThan(2);
  });

  it("does not flag a sample over two years", () => {
    const result = runBacktest(makeBars(1200), "sma_cross");
    expect(codes(result)).not.toContain("SHORT_SAMPLE");
    expect(result.diagnostics.years).toBeGreaterThan(2);
  });

  it("always states that costs are excluded", () => {
    const result = runBacktest(makeBars(800), "sma_cross");
    const costs = result.diagnostics.warnings.find((w) => w.code === "COSTS_EXCLUDED");
    expect(costs?.severity).toBe("info");
  });

  it("flags a thin trade count", () => {
    const result = runBacktest(makeBars(400), "sma_cross");
    if (result.metrics.trades < 30) expect(codes(result)).toContain("FEW_TRADES");
  });

  it("flags a window with no real drawdown as a single regime", () => {
    const result = runBacktest(makeBars(1200, { amp: 0.02 }), "sma_cross");
    expect(result.diagnostics.holdMaxDrawdownPct).toBeLessThan(20);
    expect(codes(result)).toContain("SINGLE_REGIME");
  });

  it("does not flag single-regime when the window contains a crash", () => {
    const result = runBacktest(makeBarsWithCrash(1200), "sma_cross");
    expect(result.diagnostics.holdMaxDrawdownPct).toBeGreaterThan(20);
    expect(codes(result)).not.toContain("SINGLE_REGIME");
  });

  it("says so when buy & hold beat the strategy", () => {
    const result = runBacktest(makeBars(1200), "sma_cross");
    const under = codes(result).includes("UNDERPERFORMS_HOLD");
    expect(under).toBe(result.metrics.totalReturnPct < result.metrics.buyHoldReturnPct);
  });

  it("flags non-default parameters on a short window as fitted", () => {
    const result = runBacktest(makeBars(600), "sma_cross", { fast: 12, slow: 34 });
    expect(codes(result)).toContain("TUNED_PARAMS");
  });

  it("does not flag default parameters as fitted", () => {
    const result = runBacktest(makeBars(600), "sma_cross");
    expect(codes(result)).not.toContain("TUNED_PARAMS");
  });

  it("keeps exposure consistent between metrics and the low-exposure flag", () => {
    const result = runBacktest(makeBars(800), "rsi_reversal");
    const flagged = codes(result).includes("LOW_EXPOSURE");
    if (result.metrics.trades > 0) {
      expect(flagged).toBe(result.metrics.exposurePct < 10);
    }
  });
});
