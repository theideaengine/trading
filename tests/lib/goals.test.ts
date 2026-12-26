import { describe, it, expect } from "vitest";
import {
  futureValue,
  monthReached,
  monthlyRate,
  monthsBetween,
  project,
  requiredMonthly,
  requiredRate,
} from "@/lib/services/goals";

describe("monthlyRate / futureValue", () => {
  it("12 monthly steps compound to the annual rate", () => {
    expect(Math.pow(1 + monthlyRate(7), 12)).toBeCloseTo(1.07, 10);
    expect(futureValue(1000, 0, 7, 12)).toBeCloseTo(1070, 6);
  });

  it("zero rate = start + contributions", () => {
    expect(futureValue(1000, 100, 0, 24)).toBe(3400);
  });

  it("contributions at month end match a loop", () => {
    let v = 5000;
    const r = monthlyRate(5);
    for (let i = 0; i < 36; i++) v = v * (1 + r) + 250;
    expect(futureValue(5000, 250, 5, 36)).toBeCloseTo(v, 6);
  });

  it("negative months clamp to 0; −100 %/yr wipes the start", () => {
    expect(futureValue(1000, 50, 7, -3)).toBe(1000);
    expect(futureValue(1000, 0, -100, 12)).toBe(0);
  });
});

describe("project", () => {
  it("returns month 0..n with the band around the path", () => {
    const p = project({ start: 10_000, monthly: 500, annualRatePct: 6, months: 120 });
    expect(p).toHaveLength(121);
    expect(p[0]).toMatchObject({ month: 0, value: 10_000, low: 10_000, high: 10_000, contributed: 10_000 });
    const last = p[120];
    expect(last.low).toBeLessThan(last.value);
    expect(last.high).toBeGreaterThan(last.value);
    expect(last.contributed).toBe(70_000);
  });

  it("caps the horizon at 100 years", () => {
    expect(project({ start: 1, monthly: 0, annualRatePct: 1, months: 99999 })).toHaveLength(1201);
  });
});

describe("requiredMonthly", () => {
  it("inverts futureValue", () => {
    const pmt = requiredMonthly(10_000, 250_000, 6, 180)!;
    expect(futureValue(10_000, pmt, 6, 180)).toBeCloseTo(250_000, 4);
  });

  it("0 when the start alone gets there; zero rate is linear", () => {
    expect(requiredMonthly(300_000, 250_000, 5, 60)).toBe(0);
    expect(requiredMonthly(0, 12_000, 0, 12)).toBe(1000);
  });

  it("no time left → null unless already met", () => {
    expect(requiredMonthly(1000, 2000, 5, 0)).toBeNull();
    expect(requiredMonthly(3000, 2000, 5, 0)).toBe(0);
  });
});

describe("requiredRate", () => {
  it("inverts futureValue", () => {
    const rate = requiredRate(50_000, 500, 200_000, 120)!;
    expect(futureValue(50_000, 500, rate, 120)).toBeCloseTo(200_000, -1);
  });

  it("null when out of reach or no time", () => {
    expect(requiredRate(1, 0, 1e12, 12)).toBeNull();
    expect(requiredRate(1000, 0, 2000, 0)).toBeNull();
  });

  it("returns the floor when contributions alone overshoot", () => {
    expect(requiredRate(0, 1000, 10, 12)).toBe(-99);
  });
});

describe("monthReached / monthsBetween", () => {
  it("finds the first month at or above target", () => {
    const p = project({ start: 0, monthly: 100, annualRatePct: 0, months: 24 });
    expect(monthReached(p, 1000)).toBe(10);
    expect(monthReached(p, 1e9)).toBeNull();
  });

  it("counts whole calendar months", () => {
    expect(monthsBetween(new Date("2026-10-19T00:00:00Z"), new Date("2036-10-19T00:00:00Z"))).toBe(120);
    expect(monthsBetween(new Date("2026-10-19T00:00:00Z"), new Date("2026-11-18T00:00:00Z"))).toBe(0);
    expect(monthsBetween(new Date("2026-10-19T00:00:00Z"), new Date("2025-01-01T00:00:00Z"))).toBe(0);
  });
});
