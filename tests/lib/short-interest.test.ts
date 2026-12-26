import { describe, it, expect } from "vitest";
import { mapShortInterest } from "@/lib/services/yahooFinance";

// defaultKeyStatistics → ShortInterest. Fixture shape = what yahoo-finance2 3.x
// returns after its own coercion (sharesShortPriorMonth arrives as a Date of
// epoch SECONDS — the share count).

describe("mapShortInterest", () => {
  it("maps the FINRA fields and undoes the Date coercion on the prior month", () => {
    const r = mapShortInterest({
      sharesShort: 39_281_942,
      shortRatio: 1.83,
      shortPercentOfFloat: 0.0242,
      dateShortInterest: new Date("2031-09-30T00:00:00Z"),
      sharesShortPriorMonth: new Date(41_020_230 * 1000),
    });
    expect(r).not.toBeNull();
    expect(r!.sharesShort).toBe(39_281_942);
    expect(r!.sharesShortPriorMonth).toBe(41_020_230);
    expect(r!.shortRatio).toBe(1.83);
    expect(r!.shortPercentOfFloat).toBe(0.0242);
    expect(r!.asOf).toBe("2031-09-30");
    expect(r!.changePct).toBeCloseTo(((39_281_942 - 41_020_230) / 41_020_230) * 100, 6);
  });

  it("accepts a plain number for the prior month too", () => {
    const r = mapShortInterest({ sharesShort: 110, sharesShortPriorMonth: 100 });
    expect(r!.changePct).toBeCloseTo(10, 9);
    expect(r!.asOf).toBeNull();
  });

  it("returns null when Yahoo has no short data (non-US listing)", () => {
    expect(mapShortInterest({ priceToBook: 3.2 })).toBeNull();
    expect(mapShortInterest(undefined)).toBeNull();
    expect(mapShortInterest(null)).toBeNull();
  });

  it("no change % without a prior month", () => {
    const r = mapShortInterest({ sharesShort: 5_000_000, shortRatio: 2 });
    expect(r!.changePct).toBeNull();
    expect(r!.sharesShortPriorMonth).toBeNull();
  });
});
