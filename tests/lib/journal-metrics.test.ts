import { describe, it, expect } from "vitest";
import {
  excursions,
  holdBars,
  normaliseTags,
  rExpectancy,
  rMultiple,
  riskPerShare,
  signature,
  type DailyBar,
} from "@/lib/services/journalMetrics";

// Pure journal metrics: R-multiples, R-expectancy, MAE/MFE from daily bars.
// No I/O. Process review of PAST trades only.

const bar = (date: string, high: number, low: number, close: number): DailyBar => ({ date, high, low, close });

describe("riskPerShare / rMultiple", () => {
  it("long: risk = entry − stop, R = move ÷ risk", () => {
    expect(riskPerShare(100, 95, "long")).toBe(5);
    expect(rMultiple(100, 110, 95, "long")).toBe(2);
    expect(rMultiple(100, 95, 95, "long")).toBe(-1);
  });

  it("short: risk = stop − entry, a falling price is positive R", () => {
    expect(riskPerShare(100, 104, "short")).toBe(4);
    expect(rMultiple(100, 92, 104, "short")).toBe(2);
    expect(rMultiple(100, 106, 104, "short")).toBeCloseTo(-1.5);
  });

  it("no stop → null (R cannot be measured)", () => {
    expect(riskPerShare(100, null, "long")).toBeNull();
    expect(riskPerShare(100, undefined, "long")).toBeNull();
    expect(rMultiple(100, 110, null, "long")).toBeNull();
  });

  it("a stop on the wrong side of the entry limits nothing → null", () => {
    expect(riskPerShare(100, 105, "long")).toBeNull();
    expect(riskPerShare(100, 95, "short")).toBeNull();
    expect(riskPerShare(100, 100, "long")).toBeNull();
  });

  it("non-finite stop or non-positive entry → null", () => {
    expect(riskPerShare(100, Number.NaN, "long")).toBeNull();
    expect(riskPerShare(0, 5, "short")).toBeNull();
  });
});

describe("rExpectancy", () => {
  it("averages only the trades that had a stop and reports the count", () => {
    expect(rExpectancy([2, -1, null, undefined, 0.5])).toEqual({ avgR: 0.5, count: 3 });
  });

  it("no stops at all → avgR null, count 0", () => {
    expect(rExpectancy([null, undefined])).toEqual({ avgR: null, count: 0 });
    expect(rExpectancy([])).toEqual({ avgR: null, count: 0 });
  });

  it("drops NaN and Infinity", () => {
    expect(rExpectancy([1, Number.NaN, Number.POSITIVE_INFINITY])).toEqual({ avgR: 1, count: 1 });
  });
});

describe("holdBars", () => {
  const bars = [bar("2031-01-01", 1, 1, 1), bar("2031-01-05", 1, 1, 1), bar("2031-01-10", 1, 1, 1)];
  it("keeps bars from the entry day through the exit day inclusive", () => {
    expect(holdBars(bars, "2031-01-01", "2031-01-05").map((b) => b.date)).toEqual(["2031-01-01", "2031-01-05"]);
    expect(holdBars(bars, "2031-01-02", "2031-01-09").map((b) => b.date)).toEqual(["2031-01-05"]);
  });
  it("returns [] when no bar falls in the hold (data gap)", () => {
    expect(holdBars(bars, "2031-01-06", "2031-01-09")).toEqual([]);
  });
});

describe("excursions — long", () => {
  const bars = [
    bar("2031-01-01", 102, 98, 100), // entry day
    bar("2031-01-02", 108, 99, 107),
    bar("2031-01-03", 112, 104, 110), // exit day
    bar("2031-01-04", 130, 90, 100), // after the exit — ignored
  ];

  it("MFE = highest high − entry, MAE = lowest low − entry, in percent", () => {
    const x = excursions(bars, 100, "long", { entryDay: "2031-01-01", exitDay: "2031-01-03", exit: 110, stop: 95 });
    expect(x).not.toBeNull();
    expect(x!.mfePct).toBeCloseTo(12);
    expect(x!.maePct).toBeCloseTo(-2);
    expect(x!.bars).toBe(3);
  });

  it("MAE/MFE in R use the planned risk; capture = kept ÷ best available", () => {
    const x = excursions(bars, 100, "long", { entryDay: "2031-01-01", exitDay: "2031-01-03", exit: 110, stop: 95 })!;
    expect(x.mfeR).toBeCloseTo(12 / 5);
    expect(x.maeR).toBeCloseTo(-2 / 5);
    // kept 10 % of a 12 % best move
    expect(x.capturePct).toBeCloseTo((10 / 12) * 100);
  });

  it("no stop → R fields null, percent fields still computed", () => {
    const x = excursions(bars, 100, "long", { entryDay: "2031-01-01", exitDay: "2031-01-03", exit: 110 })!;
    expect(x.maeR).toBeNull();
    expect(x.mfeR).toBeNull();
    expect(x.mfePct).toBeCloseTo(12);
  });

  it("an exit below the entry keeps 0 % of the favourable move, never negative", () => {
    const x = excursions(bars, 100, "long", { entryDay: "2031-01-01", exitDay: "2031-01-03", exit: 99 })!;
    expect(x.capturePct).toBe(0);
  });

  it("a trade that never went favourable has MFE 0 and capture null", () => {
    const flat = [bar("2031-01-01", 100, 96, 97), bar("2031-01-02", 99, 95, 96)];
    const x = excursions(flat, 100, "long", { entryDay: "2031-01-01", exitDay: "2031-01-02", exit: 96 })!;
    expect(x.mfePct).toBe(0);
    expect(x.maePct).toBeCloseTo(-5);
    expect(x.capturePct).toBeNull();
  });
});

describe("excursions — short", () => {
  const bars = [bar("2031-01-01", 103, 99, 100), bar("2031-01-02", 101, 92, 94), bar("2031-01-03", 97, 93, 95)];

  it("favourable = entry − lowest low, adverse = entry − highest high", () => {
    const x = excursions(bars, 100, "short", { entryDay: "2031-01-01", exitDay: "2031-01-03", exit: 95, stop: 104 })!;
    expect(x.mfePct).toBeCloseTo(8);
    expect(x.maePct).toBeCloseTo(-3);
    expect(x.mfeR).toBeCloseTo(8 / 4);
    expect(x.maeR).toBeCloseTo(-3 / 4);
    expect(x.capturePct).toBeCloseTo((5 / 8) * 100);
  });
});

describe("excursions — gaps and bad input", () => {
  it("null when no bar falls inside the hold (data gap)", () => {
    const bars = [bar("2031-01-01", 1, 1, 1), bar("2031-02-01", 1, 1, 1)];
    expect(excursions(bars, 100, "long", { entryDay: "2031-01-10", exitDay: "2031-01-20" })).toBeNull();
    expect(excursions([], 100, "long", { entryDay: "2031-01-10", exitDay: "2031-01-20" })).toBeNull();
  });

  it("null when the entry price is not positive", () => {
    const bars = [bar("2031-01-01", 1, 1, 1)];
    expect(excursions(bars, 0, "long", { entryDay: "2031-01-01", exitDay: "2031-01-01" })).toBeNull();
  });

  it("a hold with bars missing in the middle still measures the bars it has", () => {
    const bars = [bar("2031-01-01", 101, 99, 100), bar("2031-01-09", 120, 80, 100)];
    const x = excursions(bars, 100, "long", { entryDay: "2031-01-01", exitDay: "2031-01-10", exit: 100 })!;
    expect(x.bars).toBe(2);
    expect(x.mfePct).toBeCloseTo(20);
    expect(x.maePct).toBeCloseTo(-20);
  });
});

describe("signature", () => {
  it("is portfolio | upper-case ticker | ISO entry instant | direction", () => {
    expect(signature("p1", "amd", "2031-01-01T15:30:00.000Z", "long")).toBe("p1|AMD|2031-01-01T15:30:00.000Z|long");
  });
  it("accepts a Date and matches the string form", () => {
    expect(signature("p1", "AMD", new Date("2031-01-01T15:30:00.000Z"), "short")).toBe(
      signature("p1", "AMD", "2031-01-01T15:30:00.000Z", "short"),
    );
  });
});

describe("normaliseTags", () => {
  it("trims, lower-cases, de-duplicates, drops blanks, caps at 12", () => {
    expect(normaliseTags([" Breakout ", "breakout", "", "  ", "FOMO"])).toEqual(["breakout", "fomo"]);
    const many = Array.from({ length: 20 }, (_, i) => `t${i}`);
    expect(normaliseTags(many)).toHaveLength(12);
  });
});
