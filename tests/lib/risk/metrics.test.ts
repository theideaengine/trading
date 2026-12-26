import { describe, it, expect } from "vitest";
import {
  annualVol,
  beta,
  covMatrix,
  currentDrawdown,
  logReturnsOnGrid,
  maxDrawdown,
  worstRollingReturn,
} from "@/lib/services/risk/metrics";
import {
  riskDecomposition,
  effectiveByRisk,
  effectiveByWeight,
  diversificationRatio,
  groupCovariance,
  hhi,
} from "@/lib/services/risk/portfolio";

const S = (pairs: [string, number][]) => ({ dates: pairs.map((p) => p[0]), values: pairs.map((p) => p[1]) });

describe("maxDrawdown", () => {
  it("finds peak, trough and recovery with time underwater", () => {
    const d = maxDrawdown(
      S([
        ["2020-01-01", 100],
        ["2020-06-01", 120],
        ["2021-01-01", 60],
        ["2021-06-01", 90],
        ["2022-06-01", 121],
      ]),
    )!;
    expect(d.dd).toBeCloseTo(-0.5, 10);
    expect(d.peakDate).toBe("2020-06-01");
    expect(d.troughDate).toBe("2021-01-01");
    expect(d.recovered).toBe(true);
    expect(d.recoveryDate).toBe("2022-06-01");
    expect(d.underwaterYears).toBeCloseTo(2, 1);
  });
  it("reports an unrecovered drawdown up to the last date", () => {
    const d = maxDrawdown(S([["2020-01-01", 100], ["2020-02-01", 70], ["2021-01-01", 80]]))!;
    expect(d.recovered).toBe(false);
    expect(d.recoveryDate).toBeNull();
    expect(d.underwaterYears).toBeCloseTo(1, 1);
  });
  it("is zero for a series that only rises, null for too little data", () => {
    expect(maxDrawdown(S([["2020-01-01", 1], ["2020-01-02", 2]]))!.dd).toBe(0);
    expect(maxDrawdown(S([["2020-01-01", 1]]))).toBeNull();
  });
});

describe("currentDrawdown", () => {
  it("measures distance below the all-time high", () => {
    const c = currentDrawdown(S([["2020-01-01", 100], ["2020-02-01", 200], ["2020-03-01", 150]]))!;
    expect(c.dd).toBeCloseTo(-0.25, 10);
    expect(c.athDate).toBe("2020-02-01");
  });
});

describe("worstRollingReturn", () => {
  it("finds the worst N-year holding window", () => {
    const s = S([
      ["2000-01-01", 100],
      ["2001-01-01", 150],
      ["2002-01-01", 60],
      ["2003-01-01", 90],
      ["2004-01-01", 120],
    ]);
    const w = worstRollingReturn(s, 1)!;
    expect(w.total).toBeCloseTo(-0.6, 10);
    expect(w.startDate).toBe("2001-01-01");
    expect(w.endDate).toBe("2002-01-01");
    expect(worstRollingReturn(s, 2)!.total).toBeCloseTo(-0.4, 10);
  });
  it("is null when history is shorter than the window", () => {
    expect(worstRollingReturn(S([["2020-01-01", 1], ["2021-01-01", 2]]), 5)).toBeNull();
  });
});

describe("returns, vol, beta", () => {
  const m = [0.01, -0.02, 0.03, -0.01, 0.02, 0.0, -0.03, 0.015];
  it("beta of 2x the market is 2, of the market itself is 1", () => {
    expect(beta(m.map((x) => 2 * x), m)).toBeCloseTo(2, 10);
    expect(beta(m, m)).toBeCloseTo(1, 10);
    expect(beta(m, m.map(() => 0))).toBeNull();
  });
  it("annualises weekly vol by sqrt(52)", () => {
    const r = [0.01, -0.01, 0.01, -0.01];
    const sd = Math.sqrt((4 * 0.0001) / 3);
    expect(annualVol(r, 52)).toBeCloseTo(sd * Math.sqrt(52), 10);
  });
  it("computes log returns on a grid and marks missing samples", () => {
    const s = S([["2029-01-05", 100], ["2029-01-12", 110]]);
    const r = logReturnsOnGrid(s, ["2023-12-29", "2029-01-05", "2029-01-12"]);
    expect(r[0]).toBeNull();
    expect(r[1]).toBeCloseTo(Math.log(1.1), 12);
  });
});

describe("risk decomposition", () => {
  const a = [0.02, -0.02, 0.02, -0.02, 0.02, -0.02];
  const b = [0.02, 0.02, -0.02, -0.02, 0.02, 0.02];
  it("two uncorrelated equal-vol assets at 50/50 split risk evenly: 2 bets, DR² = 2", () => {
    // a and b are orthogonal after de-meaning? construct exact zero covariance:
    const x = [1, -1, 1, -1];
    const y = [1, 1, -1, -1];
    const C = covMatrix([x, y], 1);
    expect(C[0][1]).toBeCloseTo(0, 12);
    const d = riskDecomposition([0.5, 0.5], C);
    expect(d.rc[0]).toBeCloseTo(0.5, 12);
    expect(effectiveByRisk(d.rc)).toBeCloseTo(2, 10);
    expect(diversificationRatio([0.5, 0.5], C) ** 2).toBeCloseTo(2, 10);
  });
  it("risk shares sum to 1 and the more volatile line carries more", () => {
    const C = covMatrix([a, b.map((v) => v * 3)], 52);
    const d = riskDecomposition([0.5, 0.5], C);
    expect(d.rc[0] + d.rc[1]).toBeCloseTo(1, 12);
    expect(d.rc[1]).toBeGreaterThan(d.rc[0]);
  });
  it("cash (zero variance) carries no risk", () => {
    const C = covMatrix([a, a.map(() => 0)], 52);
    const d = riskDecomposition([0.5, 0.5], C);
    expect(d.rc[1]).toBe(0);
    expect(d.rc[0]).toBeCloseTo(1, 12);
  });
  it("group risk shares equal the sum of their lines' shares", () => {
    const c = [0.01, 0.03, -0.02, 0.0, 0.01, -0.01];
    const C = covMatrix([a, b, c], 52);
    const w = [0.4, 0.35, 0.25];
    const lines = riskDecomposition(w, C);
    const { wg, Cg } = groupCovariance(w, C, [0, 0, 1], 2);
    const groups = riskDecomposition(wg, Cg);
    expect(groups.rc[0]).toBeCloseTo(lines.rc[0] + lines.rc[1], 10);
    expect(groups.vol).toBeCloseTo(lines.vol, 12);
  });
  it("effective lines by weight = 1/HHI", () => {
    expect(hhi([0.5, 0.5])).toBeCloseTo(0.5, 12);
    expect(effectiveByWeight([0.25, 0.25, 0.25, 0.25])).toBeCloseTo(4, 12);
    expect(effectiveByWeight([1, 0, 0])).toBeCloseTo(1, 12);
  });
});
