import { describe, it, expect } from "vitest";
import { computeRiskSheet, computeStress } from "@/lib/services/risk/engine";
import type { Book } from "@/lib/services/risk/book";
import type { LoadedSeries } from "@/lib/services/risk/data";
import type { Series } from "@/lib/services/risk/series";

/* Synthetic, deterministic market: business days 1999-01-04 … 2026-09-18,
 * a benchmark random walk, a "growth" index at ~2x its moves, and one stock
 * that is the growth index plus noise. USD rate flat at 1.25 per EUR. */

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 2 ** 32 - 0.5;
  };
}

function businessDays(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const DAYS = businessDays("1999-01-04", "2026-09-18");
const rnd = lcg(42);
const mkt: number[] = [];
const spx: number[] = [];
const aaa: number[] = [];
{
  let m = 100;
  let s = 100;
  let a = 50;
  for (let i = 0; i < DAYS.length; i++) {
    const e = rnd() * 0.02;
    // A crash in 2008 so replays have something to find.
    const shock = DAYS[i] >= "2008-09-15" && DAYS[i] <= "2008-11-20" ? -0.006 : 0.0003;
    m *= 1 + e + shock;
    s *= 1 + 2 * (e + shock) + rnd() * 0.01;
    a *= 1 + 2 * (e + shock) + rnd() * 0.02;
    mkt.push(m);
    spx.push(s);
    aaa.push(a);
  }
}

function loaded(symbol: string, dates: string[], values: number[], currency = "USD"): LoadedSeries {
  return {
    symbol,
    currency,
    series: { dates, values },
    lastClose: values[values.length - 1],
    lastCloseDate: dates[dates.length - 1],
    notes: [],
    refreshedAt: "2026-09-22T00:00:00.000Z",
    error: null,
  };
}

const since2026 = DAYS.findIndex((d) => d >= "2026-06-01");
const series = new Map<string, LoadedSeries>([
  ["^990100-USD-STRD", loaded("^990100-USD-STRD", DAYS, mkt)],
  ["^GSPC", loaded("^GSPC", DAYS, spx)],
  ["^NDX", loaded("^NDX", DAYS, mkt)],
  ["AAA", loaded("AAA", DAYS.slice(DAYS.findIndex((d) => d >= "2005-01-03")), aaa.slice(DAYS.findIndex((d) => d >= "2005-01-03")))],
  ["NEW", loaded("NEW", DAYS.slice(since2026), spx.slice(since2026))],
]);
const fx = new Map<string, Series>([["USD", { dates: DAYS, values: DAYS.map(() => 1.25) }]]);

const book: Book = {
  kind: "actual",
  currency: "EUR",
  name: "Test plan",
  totalValue: 100_000,
  asOf: "2026-09-22T00:00:00.000Z",
  notes: [],
  sleeves: ["Large companies", "Bonds & cash"],
  lines: [
    { key: "a", ticker: "AAA", label: "Aaa Corp", sleeve: "Large companies", value: 40_000, weight: 0.4, priceSymbol: "AAA", proxy: "SPX" },
    { key: "n", ticker: "NEW", label: "New Co", sleeve: "Large companies", value: 20_000, weight: 0.2, priceSymbol: "NEW", proxy: "SPX" },
    { key: "m", ticker: "GONE", label: "Missing Inc", sleeve: "Large companies", value: 10_000, weight: 0.1, priceSymbol: "GONE", proxy: "SPX" },
    { key: "c", ticker: null, label: "Cash", sleeve: "Bonds & cash", value: 30_000, weight: 0.3, priceSymbol: null, proxy: "BASE_FLAT" },
  ],
};

const input = { book, series, fx, today: "2026-09-22" };

describe("computeRiskSheet", () => {
  const sheet = computeRiskSheet(input);
  const by = Object.fromEntries(sheet.holdings.map((h) => [h.key, h]));

  it("uses own history where it covers the window and labels proxy use", () => {
    expect(by.a.betaSpx.basis).toBe("own");
    expect(by.a.maxDd.basis).toBe("own");
    expect(by.n.betaSpx.basis).toBe("proxy");
    expect(by.n.proxyColumns).toContain("beta / risk share");
    expect(by.n.proxyColumns).toContain("worst 5y");
    // < 1y of own history → max drawdown from the proxy, labelled
    expect(by.n.maxDd.basis).toBe("proxy");
    // current drawdown always uses own history when there is any
    expect(by.n.currentDd.basis).toBe("own");
  });

  it("flags missing data instead of zeroing it, and falls back to the proxy", () => {
    expect(sheet.flags.some((f) => f.symbol === "GONE" && /no price data/.test(f.message))).toBe(true);
    expect(by.m.riskBasis).toBe("proxy");
    expect(by.m.riskShare).toBeGreaterThan(0);
  });

  it("gives cash zero risk and a cash basis", () => {
    expect(by.c.riskShare).toBe(0);
    expect(by.c.riskBasis).toBe("cash");
    expect(by.c.maxDd.value).toBeNull();
  });

  it("risk shares sum to 1; sleeve shares equal the sum of their lines", () => {
    const sum = sheet.holdings.reduce((a, h) => a + h.riskShare, 0);
    expect(sum).toBeCloseTo(1, 10);
    const growth = sheet.sleeves.find((s) => s.sleeve === "Large companies")!;
    expect(growth.riskShare).toBeCloseTo(by.a.riskShare + by.n.riskShare + by.m.riskShare, 10);
    expect(growth.weight).toBeCloseTo(0.7, 12);
  });

  it("betas of a ~2x-market stock are near 2 vs the market and near 1 vs its index", () => {
    expect(by.a.betaMsciw.value!).toBeGreaterThan(1.6);
    expect(by.a.betaMsciw.value!).toBeLessThan(2.4);
    expect(by.a.betaSpx.value!).toBeGreaterThan(0.8);
    expect(by.a.betaSpx.value!).toBeLessThan(1.2);
  });

  it("answers with the worst replay, the top-risk sleeve and the proxy count", () => {
    expect(sheet.answer.totalValue).toBe(100_000);
    expect(sheet.answer.worstReplay!.value).toBeLessThan(0);
    expect(sheet.answer.topRisk!.sleeve).toBe("Large companies");
    // NEW (0.3y) and GONE (no data) are under the 5-year own-history threshold.
    expect(sheet.answer.linesOnProxy).toBe(2);
    expect(sheet.total.value).toBe(100_000);
  });

  it("reports concentration for lines, sleeves and the proxy-only check", () => {
    expect(sheet.concentration).toHaveLength(3);
    expect(sheet.concentration[0].effectiveByWeight).toBeCloseTo(1 / (0.16 + 0.04 + 0.01 + 0.09), 8);
    for (const c of sheet.concentration) expect(c.dr2).toBeGreaterThanOrEqual(1 - 1e-9);
  });
});

describe("computeStress", () => {
  const scen = [{ id: "h", name: "Companies −50", shocks: { "Large companies": -50 } }];
  const own = computeStress(input, "own", scen);
  const prox = computeStress(input, "proxy", scen);

  it("replays every episode; per-line euros sum to the book row", () => {
    const eps = own.rows.filter((r) => r.kind === "episode");
    expect(eps).toHaveLength(6);
    for (const r of own.rows) {
      const sumLines = r.lines.reduce((a, l) => a + l.value, 0);
      const sumSleeves = Object.values(r.sleeveValue).reduce((a, b) => a + b, 0);
      expect(sumLines).toBeCloseTo(r.bookValue, 6);
      expect(sumSleeves).toBeCloseTo(r.bookValue, 6);
      expect(r.valueAtTrough).toBeCloseTo(100_000 + r.bookValue, 6);
    }
  });

  it("finds the synthetic 2008 crash inside the GFC window", () => {
    const gfc = own.rows.find((r) => r.id === "gfc")!;
    expect(gfc.bookValue).toBeLessThan(-5_000);
    expect(gfc.entryDate! < gfc.troughDate!).toBe(true);
    expect(gfc.troughDate! >= "2008-09-15").toBe(true);
  });

  it("own-history variant uses own data where it existed; proxy variant never does", () => {
    const gfcOwn = own.rows.find((r) => r.id === "gfc")!;
    const gfcProxy = prox.rows.find((r) => r.id === "gfc")!;
    expect(gfcOwn.lines.find((l) => l.key === "a")!.basis).toBe("own");
    expect(gfcProxy.lines.find((l) => l.key === "a")!.basis).toBe("proxy");
    // own share = AAA 40% + cash 30%
    expect(gfcOwn.ownPct!).toBeCloseTo(0.7, 10);
    expect(gfcProxy.ownPct!).toBeCloseTo(0.3, 10);
  });

  it("applies a hypothetical sleeve shock to that sleeve only", () => {
    const h = own.rows.find((r) => r.id === "h")!;
    expect(h.bookValue).toBeCloseTo(-35_000, 6);
    expect(h.sleeveValue["Bonds & cash"]).toBe(0);
  });

  it("USD −10% hits only USD-denominated lines", () => {
    const u = own.rows.find((r) => r.id === "usd")!;
    // AAA, NEW, GONE: unknown instruments → by quote currency; GONE has no data → 0.
    expect(u.bookValue).toBeCloseTo(-0.1 * 60_000, 6);
    expect(u.approxNote).toMatch(/approximate/);
  });

  it("answers with the worst and the most recent episode", () => {
    expect(own.answer.worst!.value).toBeLessThanOrEqual(own.answer.recent!.value);
    expect(own.answer.recent!.name).toMatch(/2024/);
  });
});

describe("base currency", () => {
  const eurSheet = computeRiskSheet(input);

  it("labels every amount with the base currency of the run", () => {
    expect(eurSheet.book.currency).toBe("EUR");
    const usd = computeRiskSheet({ ...input, base: "USD", book: { ...book, currency: "USD" } });
    expect(usd.book.currency).toBe("USD");
  });

  it("leaves the percentages alone when the rate between the currencies is constant", () => {
    const usd = computeRiskSheet({ ...input, base: "USD", book: { ...book, currency: "USD" } });
    for (const h of eurSheet.holdings) {
      const other = usd.holdings.find((x) => x.key === h.key)!;
      expect(other.riskShare).toBeCloseTo(h.riskShare, 9);
      expect(other.maxDd.value?.dd ?? 0).toBeCloseTo(h.maxDd.value?.dd ?? 0, 9);
    }
    expect(usd.flags.some((f) => /no ECB rate/.test(f.message))).toBe(false);
  });

  it("says so, and falls back to the proxy, when the base currency has no ECB rates yet", () => {
    const gbp = computeRiskSheet({ ...input, base: "GBP", book: { ...book, currency: "GBP" } });
    expect(gbp.flags.some((f) => /no ECB rate for GBP/.test(f.message))).toBe(true);
  });

  it("values the lines through the euro when the base is a third currency", () => {
    const gbpFx = new Map(fx).set("GBP", { dates: DAYS, values: DAYS.map(() => 0.8) });
    const gbp = computeRiskSheet({ ...input, fx: gbpFx, base: "GBP", book: { ...book, currency: "GBP" } });
    expect(gbp.flags.some((f) => /no ECB rate/.test(f.message))).toBe(false);
    const own = gbp.holdings.find((h) => h.key === "a")!;
    expect(own.betaSpx.basis).toBe("own");
    expect(own.riskShare).toBeCloseTo(eurSheet.holdings.find((h) => h.key === "a")!.riskShare, 9);
  });

  it("has no USD-moves row for a USD base, because the dollar cannot move against itself", () => {
    const rowsOf = (base: string, currency: string) =>
      computeStress({ ...input, base, book: { ...book, currency } }, "own", []).rows.filter((r) => r.kind === "currency");
    expect(rowsOf("EUR", "EUR")).toHaveLength(1);
    expect(rowsOf("EUR", "EUR")[0].name).toBe("USD -10% vs EUR");
    expect(rowsOf("USD", "USD")).toHaveLength(0);
  });
});
