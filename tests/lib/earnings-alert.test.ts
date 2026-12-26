import { describe, it, expect } from "vitest";

// A zone with UTC+2 in winter and UTC+3 in summer, so the day boundary differs from UTC.
const TZ = "Europe/Helsinki";
import { dayInZone, earningsDue, nextEarnings } from "@/lib/services/earningsAlert";
import { ALERT_CONDITIONS, createAlertSchema } from "@/lib/validation/schemas";

describe("EARNINGS_IN_DAYS schema", () => {
  it("is in the condition enum", () => {
    expect(ALERT_CONDITIONS).toContain("EARNINGS_IN_DAYS");
  });
  it("accepts whole days 1-60, rejects fractions and > 60", () => {
    const base = { ticker: "AMD", condition: "EARNINGS_IN_DAYS" as const };
    expect(createAlertSchema.safeParse({ ...base, threshold: 3 }).success).toBe(true);
    expect(createAlertSchema.safeParse({ ...base, threshold: 2.5 }).success).toBe(false);
    expect(createAlertSchema.safeParse({ ...base, threshold: 61 }).success).toBe(false);
    expect(createAlertSchema.safeParse({ ...base, threshold: 0 }).success).toBe(false);
  });
  it("leaves the price conditions alone", () => {
    expect(
      createAlertSchema.safeParse({ ticker: "AMD", condition: "PRICE_ABOVE", threshold: 512.75 }).success,
    ).toBe(true);
  });
});

describe("dayInZone", () => {
  it("23:30 UTC is already the next day in a zone at UTC+3 (October)", () => {
    expect(dayInZone(new Date("2031-10-20T23:30:00Z"), TZ)).toBe("2031-10-21");
    expect(dayInZone(new Date("2031-10-20T23:30:00Z"), "UTC")).toBe("2031-10-20");
  });
});

describe("earningsDue", () => {
  const now = new Date("2031-10-31T10:00:00Z"); // Sat 31.10

  it("fires inside the window, counts calendar days", () => {
    const r = earningsDue(["2031-11-03T21:00:00Z"], now, 3, undefined, TZ);
    // 21:00 UTC on the 3rd = 23:00 local (UTC+2 after the clocks change) → still the 3rd.
    expect(r).toEqual({ date: "2031-11-03T21:00:00.000Z", day: "2031-11-03", days: 3, estimated: false });
  });

  it("does not fire outside the window", () => {
    expect(earningsDue(["2031-11-03T21:00:00Z"], now, 2, undefined, TZ)).toBeNull();
  });

  it("zone/UTC boundary: 22:30 UTC on the 3rd is the 4th in a UTC+2 zone", () => {
    const r = earningsDue(["2031-11-03T22:30:00Z"], now, 3, undefined, TZ);
    expect(r).toBeNull();
    expect(nextEarnings(["2031-11-03T22:30:00Z"], now, false, TZ)!.days).toBe(4);
  });

  it("today counts (days = 0); past dates are ignored", () => {
    const r = earningsDue(["2031-10-01T20:00:00Z", "2031-10-31T20:05:00Z"], now, 1, true, TZ);
    expect(r!.days).toBe(0);
    expect(r!.estimated).toBe(true);
  });

  it("picks the nearest of several future dates and survives junk", () => {
    const r = nextEarnings(["not-a-date", "2032-02-02T21:00:00Z", "2031-11-04T21:00:00Z"], now, null, TZ);
    expect(r!.day).toBe("2031-11-04");
  });

  it("no calendar → null (ETF / missing row)", () => {
    expect(earningsDue(undefined, now, 5, undefined, TZ)).toBeNull();
    expect(earningsDue([], now, 5, undefined, TZ)).toBeNull();
  });
});
