import { describe, it, expect } from "vitest";
import {
  sma,
  ema,
  rsi,
  macd,
  bollingerBands,
  percentB,
  atr,
  crossedAbove,
  crossedBelow,
  last,
} from "@/lib/services/analytics/indicators";

describe("sma", () => {
  it("computes a trailing simple moving average with leading nulls", () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
  });

  it("returns all nulls when there is not enough data", () => {
    expect(sma([1, 2], 5)).toEqual([null, null]);
  });
});

describe("ema", () => {
  it("seeds with the SMA of the first period then applies the multiplier", () => {
    // seed = mean(1,2,3) = 2 at idx2; k = 2/4 = 0.5
    // ema[3] = 4*0.5 + 2*0.5 = 3 ; ema[4] = 5*0.5 + 3*0.5 = 4
    expect(ema([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
  });
});

describe("rsi", () => {
  it("is 100 across a pure up-run", () => {
    const values = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(last(rsi(values, 14))).toBe(100);
  });

  it("is 0 across a pure down-run", () => {
    const values = Array.from({ length: 20 }, (_, i) => 20 - i);
    expect(last(rsi(values, 14))).toBe(0);
  });

  it("is 50 when there is no movement", () => {
    const values = new Array(20).fill(5);
    expect(last(rsi(values, 14))).toBe(50);
  });

  it("matches a hand calculation (period 2)", () => {
    // changes: +1, -1, +1
    // seed(2): avgGain .5 avgLoss .5 -> rsi 50
    // next: gain1 loss0 -> avgGain .75 avgLoss .25 -> rs 3 -> rsi 75
    const out = rsi([10, 11, 10, 11], 2);
    expect(out[0]).toBeNull();
    expect(out[1]).toBeNull();
    expect(out[2]).toBeCloseTo(50, 6);
    expect(out[3]).toBeCloseTo(75, 6);
  });
});

describe("macd", () => {
  it("keeps histogram = macd - signal where both exist, and lengths aligned", () => {
    const values = Array.from({ length: 60 }, (_, i) => 100 + i);
    const { macd: m, signal: sig, histogram: hist } = macd(values);
    expect(m).toHaveLength(60);
    expect(sig).toHaveLength(60);
    const i = 59;
    expect(m[i]).not.toBeNull();
    expect(sig[i]).not.toBeNull();
    expect(hist[i]).toBeCloseTo((m[i] as number) - (sig[i] as number), 9);
  });
});

describe("bollingerBands", () => {
  it("collapses to the mean for a flat series (zero width)", () => {
    const values = new Array(25).fill(5);
    const { upper, middle, lower } = bollingerBands(values, 20, 2);
    expect(last(middle)).toBe(5);
    expect(last(upper)).toBe(5);
    expect(last(lower)).toBe(5);
  });

  it("matches a hand calculation (period 5)", () => {
    const { upper, middle, lower } = bollingerBands([1, 2, 3, 4, 5], 5, 2);
    expect(last(middle)).toBe(3);
    // population std of 1..5 = sqrt(2) ≈ 1.41421
    expect(last(upper)).toBeCloseTo(3 + 2 * Math.SQRT2, 4);
    expect(last(lower)).toBeCloseTo(3 - 2 * Math.SQRT2, 4);
  });
});

describe("percentB", () => {
  it("is 0.5 at the band midpoint and null when width is zero", () => {
    expect(percentB(3, 5, 1)).toBeCloseTo(0.5, 9);
    expect(percentB(5, 5, 5)).toBeNull();
    expect(percentB(5, null, 1)).toBeNull();
  });
});

describe("atr", () => {
  it("matches a hand calculation (period 2)", () => {
    const closes = [10, 11, 12, 11];
    const highs = [10, 12, 13, 12];
    const lows = [9, 10, 11, 10];
    // tr = [1, 2, 2, 2]; seed avg(tr[1..2]) = 2; next = (2*1 + 2)/2 = 2
    expect(atr(highs, lows, closes, 2)).toEqual([null, null, 2, 2]);
  });

  it("returns nulls on mismatched lengths", () => {
    expect(atr([1, 2, 3], [1, 2], [1, 2, 3], 2)).toEqual([null, null, null]);
  });
});

describe("crossovers", () => {
  it("detects an upward cross on the last bar", () => {
    expect(crossedAbove([1, 3], [2, 2])).toBe(true);
    expect(crossedAbove([3, 4], [2, 2])).toBe(false); // already above
  });

  it("detects a downward cross on the last bar", () => {
    expect(crossedBelow([3, 1], [2, 2])).toBe(true);
    expect(crossedBelow([1, 0], [2, 2])).toBe(false); // already below
  });

  it("returns false when either point is null", () => {
    expect(crossedAbove([null, 3], [2, 2])).toBe(false);
  });
});
