import { describe, it, expect } from "vitest";
import {
  aggregateByDate,
  drawdownSeries,
  mwrFromFlows,
  twr,
  xirr,
  xnpv,
  withFlows,
} from "@/lib/services/returns";

// Money-weighted (XIRR), time-weighted (chain-linked) and drawdown maths.
// Pure — no I/O. Snapshots are EUR; flows are external deposits (+) /
// withdrawals (−) in EUR.

describe("xirr", () => {
  it("one deposit, one terminal value: 10 % over exactly one year", () => {
    const r = xirr([
      { date: "2030-01-01", amount: -1000 },
      { date: "2031-01-01", amount: 1100 },
    ]);
    expect(r).not.toBeNull();
    expect(r!).toBeCloseTo(0.1, 4);
  });

  it("doubling over two years ≈ 41.4 % a year", () => {
    const r = xirr([
      { date: "2029-01-01", amount: -1000 },
      { date: "2031-01-01", amount: 2000 },
    ]);
    expect(r!).toBeCloseTo(Math.SQRT2 - 1, 2); // 731 days (2029 is a leap year)
  });

  it("a mid-way deposit changes the rate (money-weighted)", () => {
    const r = xirr([
      { date: "2030-01-01", amount: -1000 },
      { date: "2030-07-02", amount: -1000 },
      { date: "2031-01-01", amount: 2200 },
    ]);
    // Second euro was in for half a year; r ≈ 13.3 %.
    expect(r!).toBeGreaterThan(0.12);
    expect(r!).toBeLessThan(0.15);
    expect(Math.abs(xnpv(r!, [
      { date: "2030-01-01", amount: -1000 },
      { date: "2030-07-02", amount: -1000 },
      { date: "2031-01-01", amount: 2200 },
    ]))).toBeLessThan(1e-6);
  });

  it("a loss gives a negative rate", () => {
    const r = xirr([
      { date: "2030-01-01", amount: -1000 },
      { date: "2031-01-01", amount: 800 },
    ]);
    expect(r!).toBeCloseTo(-0.2, 4);
  });

  it("no sign change → null (nothing to solve)", () => {
    expect(xirr([{ date: "2030-01-01", amount: -1000 }, { date: "2031-01-01", amount: -5 }])).toBeNull();
    expect(xirr([{ date: "2030-01-01", amount: 100 }])).toBeNull();
    expect(xirr([])).toBeNull();
  });

  it("zero-length span → null", () => {
    expect(xirr([{ date: "2030-01-01", amount: -1000 }, { date: "2030-01-01", amount: 1100 }])).toBeNull();
  });

  it("converges on a steep loss where Newton alone overshoots (bisection fallback)", () => {
    const r = xirr([
      { date: "2031-01-01", amount: -10000 },
      { date: "2031-02-01", amount: 5000 },
    ]);
    // 0.5^(365/31) − 1 ≈ −99.97 % a year — inside the solver's bracket.
    expect(r).not.toBeNull();
    expect(r!).toBeLessThan(-0.99);
    expect(r!).toBeGreaterThan(-1);
  });

  it("a loss past −99.99 % a year is outside the bracket → null, never a guess", () => {
    expect(xirr([
      { date: "2031-01-01", amount: -10000 },
      { date: "2031-02-01", amount: 500 },
    ])).toBeNull();
  });
});

describe("mwrFromFlows", () => {
  it("builds the investor view: deposits out, withdrawals in, NAV as the final inflow", () => {
    const r = mwrFromFlows(
      [
        { date: "2030-01-01", amount: 1000 },
        { date: "2030-07-02", amount: -200 },
      ],
      1000,
      "2031-01-01",
    );
    expect(r.flows).toBe(2);
    expect(r.since).toBe("2030-01-01");
    expect(r.annualizedPct).not.toBeNull();
    // 1000 in, 200 out mid-year, 1000 left → about +22 %.
    expect(r.annualizedPct!).toBeGreaterThan(20);
    expect(r.annualizedPct!).toBeLessThan(25);
  });

  it("no flows → null rate, 0 flows", () => {
    expect(mwrFromFlows([], 1000, "2031-01-01")).toEqual({ annualizedPct: null, periodPct: null, spanDays: 0, since: null, flows: 0 });
  });

  it("flows dated after the NAV date are ignored", () => {
    const r = mwrFromFlows([{ date: "2031-05-01", amount: 1000 }], 1000, "2031-01-01");
    expect(r.annualizedPct).toBeNull();
    expect(r.flows).toBe(0);
  });
});

describe("twr", () => {
  it("chain-links sub-period returns and strips the flow from the flow day", () => {
    // 1000 → 1100 (+10 %), then a 500 deposit the same day the value reads 1760:
    // (1760 − 500) / 1100 = +14.5 % → total 1.1 × 1.1454 − 1 ≈ 26 %.
    const r = twr([
      { date: "2031-01-01", value: 1000, cashFlow: 0 },
      { date: "2031-01-02", value: 1100, cashFlow: 0 },
      { date: "2031-01-03", value: 1760, cashFlow: 500 },
    ]);
    expect(r.periods).toBe(2);
    expect(r.totalPct!).toBeCloseTo(26, 0);
  });

  it("a deposit alone is not a return", () => {
    const r = twr([
      { date: "2031-01-01", value: 1000, cashFlow: 0 },
      { date: "2031-01-02", value: 1500, cashFlow: 500 },
    ]);
    expect(r.totalPct!).toBeCloseTo(0, 6);
  });

  it("annualises over the calendar span", () => {
    const r = twr([
      { date: "2030-01-01", value: 1000, cashFlow: 0 },
      { date: "2031-01-01", value: 1210, cashFlow: 0 },
    ]);
    expect(r.totalPct!).toBeCloseTo(21, 6);
    expect(r.annualizedPct!).toBeCloseTo(21, 1);
  });

  it("fewer than two snapshots → null", () => {
    expect(twr([{ date: "2031-01-01", value: 1000, cashFlow: 0 }])).toEqual({ totalPct: null, annualizedPct: null, periods: 0 });
    expect(twr([])).toEqual({ totalPct: null, annualizedPct: null, periods: 0 });
  });

  it("a non-positive previous value skips that period rather than dividing by it", () => {
    const r = twr([
      { date: "2031-01-01", value: 0, cashFlow: 0 },
      { date: "2031-01-02", value: 1000, cashFlow: 1000 },
      { date: "2031-01-03", value: 1100, cashFlow: 0 },
    ]);
    expect(r.periods).toBe(1);
    expect(r.totalPct!).toBeCloseTo(10, 6);
  });

  it("sorts unsorted input by date", () => {
    const r = twr([
      { date: "2031-01-03", value: 1210, cashFlow: 0 },
      { date: "2031-01-01", value: 1000, cashFlow: 0 },
      { date: "2031-01-02", value: 1100, cashFlow: 0 },
    ]);
    expect(r.totalPct!).toBeCloseTo(21, 6);
  });
});

describe("aggregateByDate", () => {
  it("sums the books per date and skips a date where any book is missing", () => {
    const rows = aggregateByDate(
      [
        { portfolioId: "a", date: "2031-10-03", totalValue: 100, cashFlow: 0 },
        { portfolioId: "b", date: "2031-10-03", totalValue: 50, cashFlow: 10 },
        { portfolioId: "a", date: "2031-10-04", totalValue: 110, cashFlow: 0 },
        { portfolioId: "a", date: "2031-10-06", totalValue: 120, cashFlow: 0 },
        { portfolioId: "b", date: "2031-10-06", totalValue: 60, cashFlow: 0 },
      ],
      ["a", "b"],
    );
    expect(rows).toEqual([
      { date: "2031-10-03", value: 150, cashFlow: 10 },
      { date: "2031-10-06", value: 180, cashFlow: 0 },
    ]);
  });

  it("a book with no snapshots at all is dropped from the requirement, not fatal", () => {
    const rows = aggregateByDate([{ portfolioId: "a", date: "2031-10-03", totalValue: 100, cashFlow: 0 }], ["a", "ghost"]);
    expect(rows).toEqual([{ date: "2031-10-03", value: 100, cashFlow: 0 }]);
  });
});

describe("drawdownSeries", () => {
  it("tracks the running peak, the max drawdown and the current one", () => {
    const r = drawdownSeries([
      { date: "2031-10-01", value: 100 },
      { date: "2031-10-02", value: 120 },
      { date: "2031-10-03", value: 90 },
      { date: "2031-10-04", value: 110 },
      { date: "2031-10-05", value: 105 },
    ]);
    expect(r.series.map((p) => Math.trunc(p.drawdownPct))).toEqual([0, 0, -25, -8, -12]);
    expect(r.max).toEqual({ drawdownPct: -25, peakDate: "2031-10-02", troughDate: "2031-10-03" });
    expect(r.current.peakDate).toBe("2031-10-02");
    expect(r.current.peakValue).toBe(120);
    expect(r.current.drawdownPct).toBeCloseTo(-12.5);
    expect(r.current.daysSincePeak).toBe(3);
    expect(r.start).toBe("2031-10-01");
  });

  it("at a new high the current drawdown is 0 and days since peak 0", () => {
    const r = drawdownSeries([
      { date: "2031-10-01", value: 100 },
      { date: "2031-10-02", value: 90 },
      { date: "2031-10-03", value: 130 },
    ]);
    expect(r.current.drawdownPct).toBe(0);
    expect(r.current.daysSincePeak).toBe(0);
    expect(r.max.drawdownPct).toBeCloseTo(-10);
  });

  it("empty input → empty series, zeros, null dates", () => {
    const r = drawdownSeries([]);
    expect(r.series).toEqual([]);
    expect(r.max).toEqual({ drawdownPct: 0, peakDate: null, troughDate: null });
    expect(r.start).toBeNull();
  });
});

describe("flows between snapshots", () => {
  it("a deposit on a day without a snapshot is not read as a return", () => {
    const points = withFlows(
      [{ date: "2031-03-03", value: 10_000 }, { date: "2031-03-05", value: 15_000 }],
      [{ date: "2031-03-03", amount: 10_000 }, { date: "2031-03-04", amount: 5_000 }],
    );
    expect(points.map((p) => p.cashFlow)).toEqual([0, 5_000]);
    expect(twr(points).totalPct).toBe(0);
  });

  it("taking money out is not a drawdown, and a real fall still shows", () => {
    const d = drawdownSeries([
      { date: "2031-03-03", value: 10_000 },
      { date: "2031-03-04", value: 5_000, cashFlow: -5_000 },
      { date: "2031-03-05", value: 4_500 },
    ]);
    expect(d.series.map((p) => Math.round(p.drawdownPct))).toEqual([0, 0, -10]);
    expect(d.max.drawdownPct).toBeCloseTo(-10, 10);
  });
});
