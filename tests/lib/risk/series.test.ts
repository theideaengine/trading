import { describe, it, expect } from "vitest";
import {
  asOf,
  asOfIndex,
  cleanBars,
  fridayGrid,
  fridayOnOrBefore,
  normalizeCurrency,
  sampleOn,
  splice,
  toBase,
  unitValue,
  historyYears,
  cashInBase,
} from "@/lib/services/risk/series";

describe("normalizeCurrency", () => {
  it("maps pence to pounds with a 1/100 factor", () => {
    expect(normalizeCurrency("GBp")).toEqual({ ccy: "GBP", scale: 0.01 });
    expect(normalizeCurrency("GBX")).toEqual({ ccy: "GBP", scale: 0.01 });
  });
  it("leaves ISO currencies alone and survives null", () => {
    expect(normalizeCurrency("USD")).toEqual({ ccy: "USD", scale: 1 });
    expect(normalizeCurrency(null)).toEqual({ ccy: "", scale: 1 });
  });
});

describe("asOf / sampleOn", () => {
  const s = { dates: ["2024-01-02", "2024-01-05", "2024-01-09"], values: [1, 2, 3] };
  it("finds the last value on or before a date", () => {
    expect(asOfIndex(s.dates, "2024-01-01")).toBe(-1);
    expect(asOf(s, "2024-01-02")).toBe(1);
    expect(asOf(s, "2024-01-08")).toBe(2);
    expect(asOf(s, "2030-01-01")).toBe(3);
  });
  it("samples with carry-forward and null before the start", () => {
    expect(sampleOn(s, ["2024-01-01", "2024-01-03", "2024-01-09"])).toEqual([null, 1, 3]);
  });
});

describe("toBase", () => {
  it("in euro: divides by the ECB rate on or before each day and drops days before the first rate", () => {
    const px = { dates: ["2023-12-29", "2024-01-02", "2024-01-03"], values: [110, 120, 132] };
    const usd = { dates: ["2024-01-02", "2024-01-03"], values: [1.1, 1.2] };
    const e = toBase(px, "USD", usd);
    expect(e.dates).toEqual(["2024-01-02", "2024-01-03"]);
    expect(e.values[0]).toBeCloseTo(120 / 1.1, 10);
    expect(e.values[1]).toBeCloseTo(110, 10);
  });
  it("returns the input when it is already in the base currency and empty when a rate is missing", () => {
    const px = { dates: ["2024-01-02"], values: [5] };
    expect(toBase(px, "EUR", null)).toBe(px);
    expect(toBase(px, "USD", null, "USD")).toBe(px);
    expect(toBase(px, "USD", null).dates).toEqual([]);
    expect(toBase(px, "EUR", null, "GBP", null).dates).toEqual([]);
  });
  it("crosses through the euro for a dollar base: euro prices are multiplied by dollars per euro", () => {
    const px = { dates: ["2024-01-02", "2024-01-03"], values: [100, 100] };
    const usd = { dates: ["2024-01-02", "2024-01-03"], values: [1.1, 1.25] };
    const e = toBase(px, "EUR", null, "USD", usd);
    expect(e.values[0]).toBeCloseTo(110, 10);
    expect(e.values[1]).toBeCloseTo(125, 10);
  });
  it("crosses between two non-euro currencies: pounds to dollars", () => {
    const px = { dates: ["2024-01-03"], values: [50] }; // GBP
    const gbp = { dates: ["2024-01-02"], values: [0.8] }; // per EUR, the day before: carried forward
    const usd = { dates: ["2024-01-03"], values: [1.2] };
    const e = toBase(px, "GBP", gbp, "USD", usd);
    expect(e.values[0]).toBeCloseTo((50 / 0.8) * 1.2, 10);
  });
  it("drops days before either rate exists", () => {
    const px = { dates: ["2024-01-02", "2024-01-03"], values: [10, 10] };
    const usd = { dates: ["2024-01-02", "2024-01-03"], values: [1.1, 1.1] };
    const gbp = { dates: ["2024-01-03"], values: [0.85] };
    expect(toBase(px, "USD", usd, "GBP", gbp).dates).toEqual(["2024-01-03"]);
  });
});

describe("cashInBase", () => {
  it("values USD cash in euro as 1 / rate", () => {
    const c = cashInBase({ dates: ["2024-01-02"], values: [1.25] });
    expect(c.values[0]).toBeCloseTo(0.8, 10);
  });
  it("values USD cash in pounds as pounds per euro divided by dollars per euro", () => {
    const c = cashInBase({ dates: ["2024-01-02"], values: [1.25] }, "GBP", { dates: ["2024-01-01"], values: [0.85] });
    expect(c.values[0]).toBeCloseTo(0.85 / 1.25, 10);
    expect(cashInBase({ dates: ["2024-01-02"], values: [1.25] }, "GBP", null).dates).toEqual([]);
  });
});

describe("unitValue", () => {
  const fx = new Map([
    ["USD", { dates: ["2024-01-02", "2024-01-03"], values: [1.1, 1.25] }],
    ["GBP", { dates: ["2024-01-02", "2024-01-03"], values: [0.8, 0.85] }],
  ]);
  it("is 1 for the base currency itself and the euro value of a unit in euro", () => {
    expect(unitValue(fx, "EUR")).toBe(1);
    expect(unitValue(fx, "USD", "USD")).toBe(1);
    expect(unitValue(fx, "USD")).toBeCloseTo(1 / 1.25, 10);
    expect(unitValue(fx, "USD", "EUR", "2024-01-02")).toBeCloseTo(1 / 1.1, 10);
  });
  it("crosses through the euro for other bases and gives null without a rate", () => {
    expect(unitValue(fx, "USD", "GBP")).toBeCloseTo(0.85 / 1.25, 10);
    expect(unitValue(fx, "EUR", "USD")).toBeCloseTo(1.25, 10);
    expect(unitValue(fx, "JPY", "GBP")).toBeNull();
    expect(unitValue(fx, "USD", "GBP", "2023-12-01")).toBeNull();
  });
});

describe("cleanBars", () => {
  it("rescales the earlier segment on a pence/pounds switch", () => {
    const { series, notes } = cleanBars(
      [
        { date: "2008-12-30", close: 13400 },
        { date: "2008-12-31", close: 13470 },
        { date: "2009-01-02", close: 129.5 },
        { date: "2009-01-05", close: 130 },
      ],
      "fund",
    );
    expect(series.values[0]).toBeCloseTo(134, 6);
    expect(series.values[1]).toBeCloseTo(134.7, 6);
    expect(notes.some((n) => n.code === "UNIT_SWITCH_FIXED")).toBe(true);
  });

  it("trims launch placeholder prints on funds", () => {
    const { series, notes } = cleanBars(
      [
        { date: "2019-02-20", close: 5 },
        { date: "2019-02-21", close: 5 },
        { date: "2019-02-22", close: 99.2 },
        { date: "2019-02-25", close: 99.3 },
      ],
      "fund",
    );
    expect(series.dates[0]).toBe("2019-02-22");
    expect(notes.some((n) => n.code === "BAD_TICKS_TRIMMED")).toBe(true);
  });

  it("keeps large one-day moves on equities but flags them", () => {
    const { series, notes } = cleanBars(
      [
        { date: "2020-01-02", close: 10 },
        { date: "2020-01-03", close: 20 },
      ],
      "equity",
    );
    expect(series.values).toEqual([10, 20]);
    expect(notes.find((n) => n.code === "LARGE_MOVES")).toBeTruthy();
  });

  it("prefers adjclose, drops nulls/non-positive, sorts and de-duplicates", () => {
    const { series } = cleanBars(
      [
        { date: "2020-01-03", close: 11, adjclose: 10.5 },
        { date: "2020-01-02", close: 10, adjclose: null },
        { date: "2020-01-02", close: 99 },
        { date: "2020-01-06", close: null },
        { date: "2020-01-07", close: -1 },
      ],
      "equity",
    );
    expect(series.dates).toEqual(["2020-01-02", "2020-01-03"]);
    expect(series.values).toEqual([10, 10.5]);
  });
});

describe("calendar helpers", () => {
  it("finds the Friday on or before a date", () => {
    expect(fridayOnOrBefore("2026-09-22")).toBe("2026-09-18"); // Tuesday
    expect(fridayOnOrBefore("2026-09-18")).toBe("2026-09-18");
    expect(fridayOnOrBefore("2026-09-20")).toBe("2026-09-18"); // Sunday
  });
  it("builds weeks + 1 Fridays ending on the last Friday", () => {
    const g = fridayGrid("2026-09-22", 156);
    expect(g).toHaveLength(157);
    expect(g[156]).toBe("2026-09-18");
    expect(g[0]).toBe("2023-09-22");
  });
  it("measures history length in years", () => {
    expect(historyYears({ dates: ["2020-01-01", "2022-01-01"], values: [1, 1] })).toBeCloseTo(2, 2);
  });
});

describe("splice", () => {
  it("backfills with proxy returns and keeps the level continuous at the join", () => {
    const own = { dates: ["2024-01-03", "2024-01-04"], values: [50, 55] };
    const proxy = { dates: ["2024-01-01", "2024-01-02", "2024-01-03"], values: [100, 110, 100] };
    const s = splice(own, proxy);
    expect(s.dates).toEqual(["2024-01-01", "2024-01-02", "2024-01-03", "2024-01-04"]);
    expect(s.values[0]).toBeCloseTo(50, 10); // 100 × (50/100)
    expect(s.values[1]).toBeCloseTo(55, 10);
    expect(s.values[2]).toBe(50);
  });
  it("returns own unchanged when the proxy starts later", () => {
    const own = { dates: ["2024-01-01"], values: [1] };
    expect(splice(own, { dates: ["2024-02-01"], values: [1] })).toBe(own);
  });
});
