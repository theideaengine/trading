import { describe, it, expect } from "vitest";
import {
  clusterReports,
  computeEvents,
  earningsMoves,
  moveStats,
  reportFromUtc,
  sessionOf,
  toEt,
} from "@/lib/services/risk/events";
import { parseSecEarnings } from "@/lib/services/risk/data";
import type { BookLine } from "@/lib/services/risk/book";
import type { LoadedSeries } from "@/lib/services/risk/data";

describe("New York time and session", () => {
  it("converts UTC to New York across daylight saving", () => {
    expect(toEt("2031-08-04T20:16:24.000Z")).toEqual({ date: "2031-08-04", minutes: 16 * 60 + 16 }); // EDT
    expect(toEt("2031-02-03T21:15:00.000Z")).toEqual({ date: "2031-02-03", minutes: 16 * 60 + 15 }); // EST
    expect(toEt("2031-01-15T03:00:00.000Z")!.date).toBe("2031-01-14");
  });
  it("classifies before the open, during, after the close", () => {
    expect(sessionOf(8 * 60)).toBe("pre");
    expect(sessionOf(12 * 60)).toBe("during");
    expect(sessionOf(16 * 60)).toBe("post");
    expect(reportFromUtc("2018-07-02T13:04:06.000Z")).toEqual({ etDate: "2018-07-02", session: "pre" });
  });
});

describe("clusterReports", () => {
  it("keeps the later filing when two sit within 45 days (delivery numbers, then results)", () => {
    const r = clusterReports([
      { etDate: "2031-07-02", session: "pre" },
      { etDate: "2031-07-22", session: "post" },
      { etDate: "2031-10-22", session: "post" },
    ]);
    expect(r.map((x) => x.etDate)).toEqual(["2031-07-22", "2031-10-22"]);
  });
});

describe("earningsMoves", () => {
  // Mon 2 … Fri 6, Mon 9 (no weekend rows)
  const s = {
    dates: ["2031-03-02", "2031-03-03", "2031-03-04", "2031-03-05", "2031-03-06", "2031-03-09"],
    values: [100, 101, 110, 99, 100, 120],
  };
  it("after the close → next day's close vs that day's close", () => {
    const m = earningsMoves(s, [{ etDate: "2031-03-03", session: "post" }]);
    expect(m[0].move).toBeCloseTo(110 / 101 - 1, 12);
  });
  it("before the open → that day's close vs the prior close", () => {
    const m = earningsMoves(s, [{ etDate: "2031-03-05", session: "pre" }]);
    expect(m[0].move).toBeCloseTo(99 / 110 - 1, 12);
  });
  it("Friday after the close reacts on Monday", () => {
    const m = earningsMoves(s, [{ etDate: "2031-03-06", session: "post" }]);
    expect(m[0].move).toBeCloseTo(120 / 100 - 1, 12);
  });
  it("skips reports with no price after them", () => {
    expect(earningsMoves(s, [{ etDate: "2031-03-09", session: "post" }])).toEqual([]);
  });
  it("median of absolute moves and the worst move over the last N", () => {
    const st = moveStats(
      [
        { date: "a", move: 0.1 },
        { date: "b", move: -0.2 },
        { date: "c", move: 0.05 },
        { date: "d", move: -0.01 },
      ],
      3,
    )!;
    expect(st.n).toBe(3);
    expect(st.medianAbs).toBeCloseTo(0.05, 12);
    expect(st.worst).toBeCloseTo(-0.2, 12);
  });
});

describe("parseSecEarnings", () => {
  it("keeps 8-K filings with item 2.02, one per day", () => {
    const r = parseSecEarnings({
      form: ["8-K", "10-Q", "8-K", "8-K", "4"],
      items: ["2.02,9.01", "", "5.02", "2.02", ""],
      acceptanceDateTime: ["2031-08-04T20:16:24.000Z", "x", "y", "2031-05-05T20:10:00.000Z", "z"],
      filingDate: ["2031-08-04", "2031-08-05", "2031-06-01", "2031-05-05", "2031-06-02"],
    });
    expect(r).toEqual([
      { accepted: "2031-05-05T20:10:00.000Z", filingDate: "2031-05-05" },
      { accepted: "2031-08-04T20:16:24.000Z", filingDate: "2031-08-04" },
    ]);
  });
});

describe("computeEvents", () => {
  const dates: string[] = [];
  const values: number[] = [];
  {
    const d = new Date("2030-01-01T00:00:00Z");
    let v = 100;
    while (d <= new Date("2031-09-21T00:00:00Z")) {
      const dow = d.getUTCDay();
      if (dow !== 0 && dow !== 6) {
        const iso = d.toISOString().slice(0, 10);
        // big drop the day after the 2031-02-03 report
        v = iso === "2031-02-04" ? v * 0.8 : iso === "2030-11-05" ? v * 1.1 : v * 1.0005;
        dates.push(iso);
        values.push(v);
      }
      d.setUTCDate(d.getUTCDate() + 1);
    }
  }
  const loaded = (symbol: string, currency = "USD"): LoadedSeries => ({
    symbol,
    currency,
    series: { dates, values },
    lastClose: values[values.length - 1],
    lastCloseDate: dates[dates.length - 1],
    notes: [],
    refreshedAt: null,
    error: null,
  });
  const lines: BookLine[] = [
    { key: "aapl", ticker: "AAPL", label: "Apple", sleeve: "Large companies", value: 7000, weight: 0.07, priceSymbol: "AAPL", proxy: "SPX" },
    { key: "ko", ticker: "KO", label: "Coca-Cola", sleeve: "Large companies", value: 1000, weight: 0.01, priceSymbol: "KO", proxy: "SPX" },
  ];
  const events = new Map([
    [
      "AAPL",
      {
        fetchedAt: "2031-09-22T00:00:00.000Z",
        payload: {
          earningsDates: ["2031-11-03T20:00:00.000Z"],
          isEarningsDateEstimate: true,
          secReports: [
            { accepted: "2030-11-04T21:15:00.000Z", filingDate: "2030-11-04" },
            { accepted: "2031-02-03T21:15:00.000Z", filingDate: "2031-02-03" },
            { accepted: "2031-05-05T20:15:00.000Z", filingDate: "2031-05-05" },
          ],
        },
      },
    ],
    [
      "KO",
      {
        fetchedAt: "2031-09-22T00:00:00.000Z",
        payload: {
          exDividendDate: "2031-09-24",
          dividends: [
            { date: "2030-12-20", amount: 0.72 },
            { date: "2031-03-25", amount: 0.72 },
            { date: "2031-06-24", amount: 0.74 },
          ],
        },
      },
    ],
  ]);
  const fx = new Map([["USD", { dates: ["2031-09-21"], values: [1.25] }]]);
  const res = computeEvents({
    lines,
    events,
    series: new Map([
      ["AAPL", loaded("AAPL")],
      ["KO", loaded("KO")],
    ]),
    fx,
    today: "2031-09-22",
  });
  const all = res.months.flatMap((m) => m.rows);

  it("spans 12 months from the current month", () => {
    expect(res.months).toHaveLength(12);
    expect(res.months[0].month).toBe("2031-09");
    expect(res.months[11].month).toBe("2032-08");
  });

  it("lists the next earnings as estimated with past moves and euros at stake", () => {
    const amd = all.find((r) => r.ticker === "AAPL" && r.date === "2031-11-03")!;
    expect(amd.status).toBe("estimated");
    expect(amd.session).toBe("post");
    expect(amd.moves!.n).toBe(3);
    expect(amd.moves!.worst).toBeCloseTo(-0.2, 10);
    expect(amd.valueAtWorst).toBeCloseTo(-1400, 6);
    expect(amd.moves!.source).toBe("SEC 8-K item 2.02");
  });

  it("projects later quarters from last year's dates and labels them", () => {
    const proj = all.filter((r) => r.ticker === "AAPL" && r.status === "projected").map((r) => r.date);
    expect(proj).toContain("2032-02-02"); // 2031-02-03 + 364 days
    expect(proj).not.toContain("2031-11-03");
  });

  it("dividends: announced ex-date with last amount, projected ones after", () => {
    const ann = all.find((r) => r.ticker === "KO" && r.kind === "ex-dividend" && r.status === "announced")!;
    expect(ann.date).toBe("2031-09-24");
    expect(ann.perShare).toBe(0.74);
    const shares = 1000 / (values[values.length - 1] / 1.25);
    expect(ann.grossValue).toBeCloseTo((shares * 0.74) / 1.25, 8);
    // the 2031-06-24 payment + 52 weeks falls within ±25 days of nothing announced → projected
    expect(all.some((r) => r.ticker === "KO" && r.status === "projected" && r.date === "2031-12-19")).toBe(true);
  });

  it("answers for the next 30 days (AAPL's Nov report is outside it)", () => {
    expect(res.answer.earnings).toBe(0);
    const later = computeEvents({
      lines,
      events,
      series: new Map([["AAPL", loaded("AAPL")]]),
      fx,
      today: "2031-10-10",
    });
    expect(later.answer.earnings).toBe(1);
    expect(later.answer.positionValue).toBe(7000);
    expect(later.answer.valueAtWorst).toBeCloseTo(-1400, 6);
  });

  it("converts the dividend into the base currency it is given (a dollar base needs no rate)", () => {
    const usd = computeEvents({
      lines,
      events,
      series: new Map([["KO", loaded("KO")]]),
      fx,
      today: "2031-09-22",
      base: "USD",
    });
    const ann = usd.months.flatMap((m) => m.rows).find((r) => r.ticker === "KO" && r.status === "announced")!;
    const shares = 1000 / values[values.length - 1];
    // The position (1000 dollars) is that many shares; each pays 0.74 dollars.
    expect(ann.grossValue).toBeCloseTo(shares * 0.74, 8);
  });

  it("monthly totals add the rows", () => {
    for (const m of res.months) {
      expect(m.totals.grossValue).toBeCloseTo(m.rows.reduce((a, r) => a + (r.grossValue ?? 0), 0), 10);
      expect(m.totals.earnings).toBe(m.rows.filter((r) => r.kind === "earnings").length);
    }
  });
});
