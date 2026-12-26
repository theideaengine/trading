import { describe, it, expect } from "vitest";
import { EPISODES, currencyShock, sleeveShock, worstEntryToTrough } from "@/lib/services/risk/replay";

describe("worstEntryToTrough", () => {
  it("finds the worst entry day and later trough, not just peak-to-trough of the start", () => {
    // A: 100 → 120 → 60 → 90 ; B: flat. Worst for A is entry at 120, trough at 60.
    const M = [
      [100, 120, 60, 90],
      [1, 1, 1, 1],
    ];
    const r = worstEntryToTrough(M, [0.5, 0.5]);
    expect(r.entry).toBe(1);
    expect(r.trough).toBe(2);
    expect(r.bookReturn).toBeCloseTo(0.5 * (60 / 120 - 1), 12);
    expect(r.contrib[0]).toBeCloseTo(-0.25, 12);
    expect(r.contrib[1]).toBe(0);
  });
  it("returns zero when the book never falls", () => {
    const r = worstEntryToTrough([[1, 2, 3]], [1]);
    expect(r.bookReturn).toBe(0);
  });
  it("contributions sum to the book return", () => {
    const M = [
      [10, 9, 12, 7, 8],
      [5, 6, 4, 4.5, 5],
      [1, 1.1, 0.9, 0.8, 1],
    ];
    const w = [0.5, 0.3, 0.2];
    const r = worstEntryToTrough(M, w);
    expect(r.contrib.reduce((a, b) => a + b, 0)).toBeCloseTo(r.bookReturn, 12);
    // brute force check
    let worst = 0;
    for (let i = 0; i < 5; i++)
      for (let j = i + 1; j < 5; j++) {
        const v = w.reduce((a, wk, k) => a + wk * (M[k][j] / M[k][i] - 1), 0);
        worst = Math.min(worst, v);
      }
    expect(r.bookReturn).toBeCloseTo(worst, 12);
  });
});

describe("hypothetical shocks", () => {
  it("default scenario on example weights is −23.5% of the book", () => {
    const lines = [
      { sleeve: "Large companies", weight: 0.5 },
      { sleeve: "Index funds", weight: 0.3 },
      { sleeve: "Crypto", weight: 0.05 },
      { sleeve: "Bonds & cash", weight: 0.15 },
    ];
    const c = sleeveShock(lines, { "Large companies": -30, "Index funds": -20, Crypto: -50 });
    expect(c.reduce((a, b) => a + b, 0) * 100_000).toBeCloseTo(-23_500, 6);
    expect(c[3]).toBe(0); // unshocked sleeve
  });
  it("USD −10% moves only the USD share of each line", () => {
    const c = currencyShock(
      [
        { weight: 0.5, usdShare: 1 },
        { weight: 0.3, usdShare: 0.6 },
        { weight: 0.2, usdShare: 0 },
      ],
      -10,
    );
    expect(c[0]).toBeCloseTo(-0.05, 12);
    expect(c[1]).toBeCloseTo(-0.018, 12);
    expect(c[2]).toBeCloseTo(0, 12);
  });
});

describe("episodes", () => {
  it("carries the six research windows in chronological order", () => {
    expect(EPISODES.map((e) => e.id)).toEqual(["dotcom", "gfc", "y2018", "covid", "y2022", "y2024"]);
    for (const e of EPISODES) expect(e.from < e.to).toBe(true);
  });
});
