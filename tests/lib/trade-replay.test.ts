import { describe, it, expect } from "vitest";
import {
  atrAtEntry,
  parseRule,
  replay,
  riskUnit,
  ruleLabel,
  RULE_PATTERN,
  type ReplayInput,
} from "@/lib/services/tradeReplay";
import type { DailyBar } from "@/lib/services/journalMetrics";

// Historical replay of a closed trade under other exit rules, on daily bars.
// Pure — no I/O. Process review only; not a forecast.

const bar = (date: string, high: number, low: number, close: number): DailyBar => ({ date, high, low, close });
const day = (n: number) => `2031-03-${String(n).padStart(2, "0")}`;

/** 20 quiet warm-up bars (range 2, ATR ≈ 2) ending the day before the entry. */
function warmup(): DailyBar[] {
  return Array.from({ length: 20 }, (_, i) => bar(`2031-02-${String(i + 1).padStart(2, "0")}`, 101, 99, 100));
}

const long = (bars: DailyBar[], plannedStop: number | null = 95): ReplayInput => ({
  bars: [...warmup(), ...bars],
  entryDay: day(1),
  entryPrice: 100,
  direction: "long",
  plannedStop,
});

describe("parseRule / ruleLabel", () => {
  it("parses the three rule families", () => {
    expect(parseRule("r2")).toEqual({ kind: "exitAtR", r: 2 });
    expect(parseRule("trail2.5")).toEqual({ kind: "trailingAtr", mult: 2.5, period: 14 });
    expect(parseRule("hold5")).toEqual({ kind: "holdDays", days: 5 });
  });
  it("rejects unknown codes and hold0", () => {
    expect(parseRule("r9")).toBeNull();
    expect(parseRule("trail9")).toBeNull();
    expect(parseRule("hold0")).toBeNull();
    expect(parseRule("sell")).toBeNull();
    expect(RULE_PATTERN.test("hold100")).toBe(false);
  });
  it("labels are human-readable", () => {
    expect(ruleLabel("r1")).toBe("Target 1R");
    expect(ruleLabel("trail2")).toBe("Trail 2×ATR(14)");
    expect(ruleLabel("hold5")).toBe("Hold 5d");
    expect(ruleLabel("bogus")).toBe("bogus");
  });
});

describe("riskUnit", () => {
  it("uses the planned stop when it limits the loss", () => {
    expect(riskUnit(long([bar(day(1), 102, 98, 100)]))).toEqual({ risk: 5, from: "stop" });
  });
  it("falls back to ATR(14) at the entry when there is no stop", () => {
    const u = riskUnit(long([bar(day(1), 102, 98, 100)], null));
    expect(u?.from).toBe("atr");
    // Wilder ATR: the entry bar's range 4 lifts the ~2 warm-up a little.
    expect(u?.risk).toBeGreaterThan(1.9);
    expect(u?.risk).toBeLessThan(2.5);
  });
  it("a stop on the wrong side falls back to ATR too", () => {
    expect(riskUnit(long([bar(day(1), 102, 98, 100)], 105))?.from).toBe("atr");
  });
  it("null with fewer bars than the ATR period and no stop", () => {
    const input: ReplayInput = {
      bars: [bar(day(1), 102, 98, 100), bar(day(2), 103, 99, 101)],
      entryDay: day(1),
      entryPrice: 100,
      direction: "long",
      plannedStop: null,
    };
    expect(riskUnit(input)).toBeNull();
    expect(atrAtEntry(input.bars, day(1))).toBeNull();
    expect(replay(input, "r1").reason).toBe("no-data");
  });
});

describe("replay — exitAtR", () => {
  it("fills at the target the first bar whose high reaches it", () => {
    const r = replay(long([bar(day(1), 101, 99, 100), bar(day(2), 104, 99, 103), bar(day(3), 111, 103, 109)]), "r2");
    expect(r).toMatchObject({ exitDay: day(3), exitPrice: 110, r: 2, reason: "target", gapFill: false });
  });

  it("fills at the stop when the low reaches it, −1R", () => {
    const r = replay(long([bar(day(1), 101, 99, 100), bar(day(2), 101, 94, 96)]), "r2");
    expect(r).toMatchObject({ exitDay: day(2), exitPrice: 95, r: -1, reason: "stop" });
  });

  it("stop and target in the same bar → the stop counts (conservative)", () => {
    const r = replay(long([bar(day(1), 101, 99, 100), bar(day(2), 115, 90, 112)]), "r2");
    expect(r.reason).toBe("stop");
    expect(r.r).toBe(-1);
  });

  it("skips the entry day — a target touched on the entry bar does not count", () => {
    const r = replay(long([bar(day(1), 120, 99, 100), bar(day(2), 101, 99, 100)]), "r2");
    expect(r.reason).toBe("end-of-data");
  });

  it("a bar that gaps past the stop fills at its close and flags gapFill", () => {
    const r = replay(long([bar(day(1), 101, 99, 100), bar(day(2), 93, 88, 90)]), "r1");
    expect(r).toMatchObject({ exitPrice: 90, reason: "stop", gapFill: true });
    expect(r.r).toBe(-2);
  });

  it("a bar that gaps past the target fills at its close and flags gapFill", () => {
    const r = replay(long([bar(day(1), 101, 99, 100), bar(day(2), 120, 112, 118)]), "r2");
    expect(r).toMatchObject({ exitPrice: 118, reason: "target", gapFill: true });
    expect(r.r).toBeCloseTo(3.6);
  });

  it("neither level hit → end-of-data at the last close", () => {
    const r = replay(long([bar(day(1), 101, 99, 100), bar(day(2), 103, 98, 102), bar(day(3), 104, 99, 103)]), "r3");
    expect(r).toMatchObject({ exitDay: day(3), exitPrice: 103, reason: "end-of-data" });
    expect(r.r).toBeCloseTo(0.6);
  });

  it("short: target below, stop above, R measured downward", () => {
    const input: ReplayInput = {
      bars: [...warmup(), bar(day(1), 101, 99, 100), bar(day(2), 102, 96, 97), bar(day(3), 98, 89, 90)],
      entryDay: day(1),
      entryPrice: 100,
      direction: "short",
      plannedStop: 105,
    };
    const r = replay(input, "r2");
    expect(r).toMatchObject({ exitDay: day(3), exitPrice: 90, r: 2, reason: "target" });
    const stopped = replay({ ...input, bars: [...warmup(), bar(day(1), 101, 99, 100), bar(day(2), 106, 99, 104)] }, "r2");
    expect(stopped).toMatchObject({ exitPrice: 105, r: -1, reason: "stop" });
  });
});

describe("replay — trailingAtr", () => {
  it("the trailing stop only ratchets up on a long; it never moves against the position", () => {
    // ATR ≈ 2 on the warm-up; trail2 → stop starts at the planned 95 (the stop is the risk unit),
    // then follows close − 2×ATR upward. Close 110 → stop ≈ 105 (ATR widened by the 6-pt bars); day 4 dips to 104.
    const bars = [
      bar(day(1), 101, 99, 100),
      bar(day(2), 106, 100, 105),
      bar(day(3), 111, 105, 110),
      bar(day(4), 109, 104, 104), // low 104 ≤ the ratcheted stop
    ];
    const r = replay(long(bars), "trail2");
    expect(r.reason).toBe("trail");
    expect(r.exitDay).toBe(day(4));
    expect(r.exitPrice!).toBeGreaterThan(104);
    expect(r.exitPrice!).toBeLessThan(107);
    expect(r.r!).toBeGreaterThan(0.8); // (≈104.9 − 100) ÷ 5
  });

  it("a stop that would move down after a pullback stays where it was", () => {
    const bars = [
      bar(day(1), 101, 99, 100),
      bar(day(2), 111, 105, 110), // stop → ≈ 106
      bar(day(3), 109, 107, 107), // close 107 − 2×ATR ≈ 103 < 106 → stop stays ≈ 106
      bar(day(4), 108, 106.5, 107),
    ];
    const r = replay(long(bars), "trail2");
    // Nothing touched ≈106 → still open at end-of-data.
    expect(r.reason).toBe("end-of-data");
    expect(r.exitDay).toBe(day(4));
  });

  it("without a planned stop the initial trail sits mult×ATR below the entry", () => {
    const bars = [bar(day(1), 101, 99, 100), bar(day(2), 101, 95.5, 96)];
    // 2×ATR(≈2) = 4 → initial stop ≈ 96, hit by the day-2 low of 95.5.
    const r = replay(long(bars, null), "trail2");
    expect(r.reason).toBe("trail");
    expect(r.exitPrice!).toBeCloseTo(96, 0);
  });

  it("short: the trail ratchets down and exits when the high reaches it", () => {
    const input: ReplayInput = {
      bars: [...warmup(), bar(day(1), 101, 99, 100), bar(day(2), 95, 89, 90), bar(day(3), 96, 92, 95)],
      entryDay: day(1),
      entryPrice: 100,
      direction: "short",
      plannedStop: 105,
    };
    const r = replay(input, "trail2");
    expect(r.reason).toBe("trail");
    expect(r.exitDay).toBe(day(3));
    expect(r.exitPrice!).toBeLessThan(100);
    expect(r.r!).toBeGreaterThan(0);
  });
});

describe("replay — holdDays", () => {
  it("exits at the close of the Nth bar after the entry", () => {
    const bars = [bar(day(1), 101, 99, 100), bar(day(2), 103, 99, 102), bar(day(3), 105, 101, 104), bar(day(4), 110, 105, 108)];
    const r = replay(long(bars), "hold2");
    expect(r).toMatchObject({ exitDay: day(3), exitPrice: 104, reason: "time" });
    expect(r.r).toBeCloseTo(0.8);
  });

  it("the planned stop still protects a time exit", () => {
    const bars = [bar(day(1), 101, 99, 100), bar(day(2), 101, 93, 94), bar(day(3), 105, 101, 104)];
    expect(replay(long(bars), "hold5")).toMatchObject({ exitDay: day(2), exitPrice: 95, reason: "stop" });
  });

  it("without a stop the hold runs to the Nth bar regardless of the drawdown", () => {
    const bars = [bar(day(1), 101, 99, 100), bar(day(2), 101, 80, 85), bar(day(3), 105, 101, 104)];
    expect(replay(long(bars, null), "hold2")).toMatchObject({ exitDay: day(3), exitPrice: 104, reason: "time" });
  });

  it("fewer bars than the hold → end-of-data", () => {
    const bars = [bar(day(1), 101, 99, 100), bar(day(2), 103, 99, 102)];
    expect(replay(long(bars), "hold10")).toMatchObject({ exitDay: day(2), reason: "end-of-data" });
  });
});

describe("replay — no data", () => {
  it("no bars after the entry → no-data", () => {
    expect(replay(long([bar(day(1), 101, 99, 100)]), "r1").reason).toBe("no-data");
  });
  it("unknown rule → no-data", () => {
    expect(replay(long([bar(day(1), 101, 99, 100), bar(day(2), 101, 99, 100)]), "r9").reason).toBe("no-data");
  });
});
