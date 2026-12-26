import { describe, expect, it } from "vitest";
import { upcomingEvents } from "@/lib/services/upcomingEvents";
import type { EventPayload } from "@/lib/services/risk/data";

const NOW = new Date("2031-11-10T09:00:00Z");

function cache(rows: Record<string, EventPayload>) {
  return new Map(Object.entries(rows).map(([t, payload]) => [t, { payload }]));
}

describe("upcomingEvents — dashboard 'Next 14 days'", () => {
  it("lists earnings and ex-dividend dates inside the window, soonest first", () => {
    const out = upcomingEvents(
      cache({
        NVDA: { earningsDates: ["2031-11-19T21:00:00.000Z", "2031-11-20T21:00:00.000Z"], isEarningsDateEstimate: false },
        AVGO: { earningsDates: ["2031-12-11T21:00:00.000Z"], exDividendDate: "2031-11-12", dividendRate: 2.6 },
        MSFT: { exDividendDate: "2031-11-24" },
      }),
      new Set(["AVGO", "MSFT"]),
      NOW,
    );
    expect(out.map((e) => `${e.ticker}:${e.kind}:${e.date}`)).toEqual([
      "AVGO:exDividend:2031-11-12",
      "NVDA:earnings:2031-11-19", // only the next earnings date, not both window days
      "MSFT:exDividend:2031-11-24",
    ]);
    expect(out[0]).toMatchObject({ daysAway: 2, held: true, dividendRate: 2.6 });
    expect(out[1]).toMatchObject({ held: false, estimated: false });
  });

  it("drops past dates and anything after 14 days; today and day 14 are in", () => {
    const out = upcomingEvents(
      cache({
        A: { earningsDates: ["2031-11-09T21:00:00.000Z", "2031-11-10T13:00:00.000Z"] }, // yesterday's passed → today's counts
        B: { exDividendDate: "2031-11-24" }, // day 14
        C: { exDividendDate: "2031-11-25" }, // day 15
        D: { earningsDates: ["2031-10-28T21:00:00.000Z"] }, // stale cache, past
      }),
      new Set(),
      NOW,
    );
    expect(out.map((e) => [e.ticker, e.daysAway])).toEqual([
      ["A", 0],
      ["B", 14],
    ]);
  });

  it("flags estimated earnings and puts held names before watchlist names on the same day", () => {
    const out = upcomingEvents(
      cache({
        ZZZ: { earningsDates: ["2031-11-15T12:00:00Z"], isEarningsDateEstimate: true },
        AAA: { earningsDates: ["2031-11-15T20:00:00Z"] },
      }),
      new Set(["ZZZ"]),
      NOW,
    );
    expect(out.map((e) => e.ticker)).toEqual(["ZZZ", "AAA"]);
    expect(out[0].estimated).toBe(true);
  });

  it("is empty when nothing is due (empty state)", () => {
    expect(upcomingEvents(cache({ X: {} , Y: { earningsDates: ["garbage"] } }), new Set(), NOW)).toEqual([]);
  });
});
