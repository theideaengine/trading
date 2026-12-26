import { describe, it, expect } from "vitest";
import {
  computeSignal,
  rankSignals,
  type Signal,
} from "@/lib/services/signals";

// Deterministic series builders (seeded "noise" via sin so tests are stable).
function flat(n: number, v = 100): number[] {
  return new Array(n).fill(v);
}
function gentleUptrend(n: number): number[] {
  return Array.from({ length: n }, (_, i) => 100 + i * 0.3 + Math.sin(i) * 0.5);
}
function gentleDowntrend(n: number): number[] {
  return Array.from({ length: n }, (_, i) => 200 - i * 0.3 + Math.sin(i) * 0.5);
}
function oversoldDip(n: number): number[] {
  // Long rise so SMA50 > SMA200, then a sharp recent sell-off → low RSI / low %B.
  const out: number[] = [];
  for (let i = 0; i < n - 20; i++) out.push(100 + i * 0.5);
  const base = out[out.length - 1];
  for (let k = 1; k <= 20; k++) out.push(base - k * 3);
  return out;
}
function overboughtSpike(n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n - 15; i++) out.push(100 + i * 0.1);
  const base = out[out.length - 1];
  for (let k = 1; k <= 15; k++) out.push(base + k * 4);
  return out;
}

describe("computeSignal — structural guarantees", () => {
  it("never throws and returns valid bounds across data lengths", () => {
    for (const len of [0, 1, 5, 30, 60, 220]) {
      const s = computeSignal({
        ticker: "T",
        name: "Test",
        closes: flat(len),
      });
      expect(s.score).toBeGreaterThanOrEqual(-100);
      expect(s.score).toBeLessThanOrEqual(100);
      expect(s.confidence).toBeGreaterThanOrEqual(0);
      expect(s.confidence).toBeLessThanOrEqual(100);
      expect(s.dataPoints).toBe(len);
      expect(["STRONG_BUY", "BUY", "HOLD", "SELL", "STRONG_SELL"]).toContain(
        s.action,
      );
    }
  });

  it("returns HOLD with zero confidence when no indicator is available", () => {
    const s = computeSignal({ ticker: "T", name: "Test", closes: flat(5) });
    expect(s.action).toBe("HOLD");
    expect(s.score).toBe(0);
    expect(s.confidence).toBe(0);
    expect(s.indicators.sma50).toBeNull();
    expect(s.indicators.rsi14).toBeNull();
  });

  it("treats a flat series as a neutral HOLD", () => {
    const s = computeSignal({ ticker: "T", name: "Test", closes: flat(220) });
    expect(s.action).toBe("HOLD");
    expect(s.score).toBe(0);
    expect(s.indicators.trend).toBe("SIDEWAYS");
    expect(s.indicators.rsi14).toBe(50);
  });
});

describe("computeSignal — directional behaviour", () => {
  it("scores a sustained uptrend bullish and a downtrend bearish", () => {
    const bull = computeSignal({
      ticker: "BULL",
      name: "Bull",
      closes: gentleUptrend(220),
    });
    const bear = computeSignal({
      ticker: "BEAR",
      name: "Bear",
      closes: gentleDowntrend(220),
    });
    expect(bull.score).toBeGreaterThan(0);
    expect(bear.score).toBeLessThan(0);
    expect(bull.score).toBeGreaterThan(bear.score);
    expect(bull.indicators.trend).toBe("UPTREND");
    expect(bear.indicators.trend).toBe("DOWNTREND");
  });

  it("flags an oversold pullback (RSI < 30) with an oversold reason", () => {
    const s = computeSignal({
      ticker: "DIP",
      name: "Dip",
      closes: oversoldDip(220),
    });
    expect(s.indicators.rsi14).not.toBeNull();
    expect(s.indicators.rsi14 as number).toBeLessThan(30);
    expect(s.reasons.some((r) => /oversold/i.test(r))).toBe(true);
  });

  it("flags an overbought spike (RSI > 70) with an overbought reason", () => {
    const s = computeSignal({
      ticker: "RIP",
      name: "Rip",
      closes: overboughtSpike(220),
    });
    expect(s.indicators.rsi14 as number).toBeGreaterThan(70);
    expect(s.reasons.some((r) => /overbought/i.test(r))).toBe(true);
  });

  it("uses the latest quote price over the last close when provided", () => {
    const s = computeSignal({
      ticker: "T",
      name: "Test",
      closes: gentleUptrend(220),
      currentPrice: 999,
    });
    expect(s.indicators.price).toBe(999);
  });
});

describe("rankSignals", () => {
  it("orders best-opportunity-first by score then confidence", () => {
    const mk = (ticker: string, score: number, confidence: number): Signal => ({
      ticker,
      name: ticker,
      action: "HOLD",
      score,
      confidence,
      reasons: [],
      indicators: {
        price: 1,
        sma20: null,
        sma50: null,
        sma200: null,
        rsi14: null,
        macd: null,
        bollinger: null,
        trend: "SIDEWAYS",
      },
      asOf: null,
      dataPoints: 0,
    });
    const ranked = rankSignals([
      mk("A", 10, 50),
      mk("B", 80, 30),
      mk("C", 80, 90),
      mk("D", -40, 99),
    ]);
    expect(ranked.map((s) => s.ticker)).toEqual(["C", "B", "A", "D"]);
  });
});
