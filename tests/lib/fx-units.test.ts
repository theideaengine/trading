import { describe, it, expect } from "vitest";
import { toMajorCurrency, isMinorUnit, pairKey, makeRateFn, requiredPairs } from "@/lib/services/fxUnits";

// Yahoo quotes London listings in pence ("GBp" / "GBX"). The lookup is
// case-sensitive on purpose: "GBP" is pounds, "GBp" is pence — a code must
// never be upper-cased before it reaches toMajorCurrency.

describe("toMajorCurrency", () => {
  it("maps GBp and GBX to GBP with a 1/100 factor", () => {
    expect(toMajorCurrency("GBp")).toEqual({ code: "GBP", toMajor: 0.01 });
    expect(toMajorCurrency("GBX")).toEqual({ code: "GBP", toMajor: 0.01 });
  });

  it("leaves GBP itself as pounds, factor 1", () => {
    expect(toMajorCurrency("GBP")).toEqual({ code: "GBP", toMajor: 1 });
  });

  it("an upper-cased pence code is no longer pence — the caller must not upper-case first", () => {
    // "GBp".toUpperCase() === "GBP" → pounds. This pins the case-sensitivity contract.
    expect(toMajorCurrency("GBp".toUpperCase()).toMajor).toBe(1);
    expect(toMajorCurrency("gbp")).toEqual({ code: "GBP", toMajor: 1 });
    expect(toMajorCurrency("gbx")).toEqual({ code: "GBX", toMajor: 1 });
  });

  it("returns plain codes upper-cased and trimmed with factor 1", () => {
    expect(toMajorCurrency("USD")).toEqual({ code: "USD", toMajor: 1 });
    expect(toMajorCurrency("eur")).toEqual({ code: "EUR", toMajor: 1 });
    expect(toMajorCurrency("  krw ")).toEqual({ code: "KRW", toMajor: 1 });
    expect(toMajorCurrency(" GBp ")).toEqual({ code: "GBP", toMajor: 0.01 });
  });

  it("tolerates empty / missing input", () => {
    expect(toMajorCurrency("")).toEqual({ code: "", toMajor: 1 });
    expect(toMajorCurrency(undefined as unknown as string)).toEqual({ code: "", toMajor: 1 });
  });
});

describe("isMinorUnit", () => {
  it("is true only for the pence codes, exact case", () => {
    expect(isMinorUnit("GBp")).toBe(true);
    expect(isMinorUnit("GBX")).toBe(true);
    expect(isMinorUnit(" GBX ")).toBe(true);
    expect(isMinorUnit("GBP")).toBe(false);
    expect(isMinorUnit("gbp")).toBe(false);
    expect(isMinorUnit("USD")).toBe(false);
    expect(isMinorUnit("")).toBe(false);
  });
});

describe("pairKey", () => {
  it("is the directed FROM:TO key", () => {
    expect(pairKey("USD", "EUR")).toBe("USD:EUR");
    expect(pairKey("EUR", "USD")).toBe("EUR:USD");
  });
});

describe("makeRateFn", () => {
  const rate = makeRateFn({ "USD:EUR": 0.86, "GBP:EUR": 1.17, "EUR:GBP": 0.85, "KRW:EUR": 0.00065 });

  it("returns the table rate for a major pair and 1 for identity", () => {
    expect(rate("USD", "EUR")).toBe(0.86);
    expect(rate("USD", "USD")).toBe(1);
    expect(rate("usd", "eur")).toBe(0.86);
  });

  it("scales pence to pounds before applying the major rate", () => {
    expect(rate("GBp", "EUR")).toBeCloseTo(0.0117, 12);
    expect(rate("GBX", "EUR")).toBeCloseTo(0.0117, 12);
  });

  it("converts INTO pence by dividing by the minor factor", () => {
    expect(rate("EUR", "GBp")).toBeCloseTo(85, 12);
    // pence → pounds is an identity pair in major terms: just the /100
    expect(rate("GBp", "GBP")).toBeCloseTo(0.01, 12);
    expect(rate("GBP", "GBp")).toBeCloseTo(100, 12);
  });

  it("handles a plain exotic code like KRW through the table unchanged", () => {
    expect(rate("KRW", "EUR")).toBe(0.00065);
  });

  it("returns null (never 1) when the pair is missing or the rate is not a positive number", () => {
    expect(rate("CHF", "EUR")).toBeNull();
    expect(rate("EUR", "USD")).toBeNull(); // only USD:EUR is in the table — direction matters
    expect(makeRateFn({ "USD:EUR": 0 })("USD", "EUR")).toBeNull();
    expect(makeRateFn({ "USD:EUR": -1 })("USD", "EUR")).toBeNull();
    expect(makeRateFn({ "USD:EUR": NaN })("USD", "EUR")).toBeNull();
    expect(makeRateFn({ "USD:EUR": "0.86" as unknown as number })("USD", "EUR")).toBeNull();
  });
});

describe("requiredPairs", () => {
  it("lists each major FROM→TO once, collapsing pence codes onto GBP and skipping identity", () => {
    const pairs = requiredPairs(["USD", "GBp", "GBX", "GBP", "EUR", "usd"], ["EUR"]);
    expect(pairs).toEqual([
      { from: "USD", to: "EUR" },
      { from: "GBP", to: "EUR" },
    ]);
  });

  it("fans out over several targets and ignores empty codes", () => {
    const pairs = requiredPairs(["USD", ""], ["EUR", "GBp"]);
    expect(pairs).toEqual([
      { from: "USD", to: "EUR" },
      { from: "USD", to: "GBP" },
    ]);
  });

  it("is empty when every currency already is a target", () => {
    expect(requiredPairs(["EUR", "eur"], ["EUR"])).toEqual([]);
    expect(requiredPairs([], ["EUR"])).toEqual([]);
  });
});
