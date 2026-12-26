import { describe, it, expect } from "vitest";
import {
  DEFAULT_THRESHOLDS,
  aggregateHoldings,
  evaluateRules,
  holdingsFromValuation,
  trailingFees,
  type RulesInput,
} from "@/lib/services/portfolioRules";
import { mergeThresholds } from "@/lib/services/portfolioRulesConfig";
import { makeRateFn } from "@/lib/services/fxUnits";
import { valuePortfolios, type PortfolioInput } from "@/lib/services/portfolioValuation";

const rate = makeRateFn({ "USD:EUR": 0.9, "GBP:EUR": 1.2 });

const base = (over: Partial<RulesInput> = {}): RulesInput => ({
  currency: "EUR",
  nav: 10_000,
  cash: 1_500,
  holdings: [
    { ticker: "AMD", currency: "USD", value: 1_500, exposure: false },
    { ticker: "SAP", currency: "EUR", value: 1_400, exposure: false },
    { ticker: "ASML", currency: "EUR", value: 1_200, exposure: false },
    { ticker: "VUSA", currency: "GBP", value: 1_000, exposure: false },
  ],
  fees: 50,
  avgNav: 10_000,
  excluded: [],
  ...over,
});

const rule = (r: ReturnType<typeof evaluateRules>, id: string) => r.rules.find((x) => x.id === id)!;

describe("evaluateRules", () => {
  it("all within the default limits", () => {
    const r = evaluateRules(base());
    expect(r.failed).toBe(0);
    expect(r.passed).toBe(5);
    expect(rule(r, "maxPosition").actualPct).toBe(15);
    expect(rule(r, "maxPosition").detail).toBe("AMD");
    expect(rule(r, "top3").actualPct).toBe(41);
    expect(rule(r, "foreignCurrency").actualPct).toBe(15);
    expect(rule(r, "foreignCurrency").detail).toBe("USD");
    expect(rule(r, "cash").actualPct).toBe(15);
    expect(rule(r, "fees").actualPct).toBe(0.5);
  });

  it("flags each rule outside its limit", () => {
    const r = evaluateRules(
      base({
        cash: 500,
        fees: 200,
        holdings: [
          { ticker: "AMD", currency: "USD", value: 4_000, exposure: false },
          { ticker: "NVDA", currency: "USD", value: 3_000, exposure: false },
        ],
      }),
    );
    expect(rule(r, "maxPosition").pass).toBe(false);
    expect(rule(r, "top3").pass).toBe(false);
    expect(rule(r, "foreignCurrency").pass).toBe(false); // USD 70 %
    expect(rule(r, "cash").pass).toBe(false);
    expect(rule(r, "fees").pass).toBe(false);
    expect(r.failed).toBe(5);
  });

  it("limit is inclusive", () => {
    const r = evaluateRules(
      base({ holdings: [{ ticker: "AMD", currency: "EUR", value: 2_000, exposure: false }], cash: 1_000 }),
    );
    expect(rule(r, "maxPosition").pass).toBe(true); // exactly 20 %
    expect(rule(r, "cash").pass).toBe(true); // exactly 10 %
  });

  it("same ticker in two books is one position", () => {
    const r = evaluateRules(
      base({
        holdings: [
          { ticker: "amd", currency: "USD", value: 1_200, exposure: false },
          { ticker: "AMD", currency: "USD", value: 1_200, exposure: true },
        ],
      }),
    );
    expect(rule(r, "maxPosition").actualPct).toBe(24);
    expect(rule(r, "maxPosition").detail).toBe("AMD (CFD notional)");
  });

  it("CFD notional can exceed NAV and is measured by absolute value (short)", () => {
    const r = evaluateRules(
      base({ holdings: [{ ticker: "USA Tech 100", currency: "USD", value: -25_000, exposure: true }] }),
    );
    expect(rule(r, "maxPosition").actualPct).toBe(250);
    expect(rule(r, "foreignCurrency").actualPct).toBe(250);
  });

  it("empty book → not measured, no false pass", () => {
    const r = evaluateRules({ nav: 0, cash: 0, holdings: [], fees: 0, avgNav: null, excluded: [] });
    expect(r.notMeasured).toBe(5);
    expect(r.passed).toBe(0);
    expect(r.failed).toBe(0);
    expect(r.rules.every((x) => x.actualPct === null && x.pass === null)).toBe(true);
  });

  it("all-EUR book passes the currency rule at 0 %", () => {
    const r = evaluateRules(base({ holdings: [{ ticker: "SAP", currency: "EUR", value: 1_000, exposure: false }] }));
    expect(rule(r, "foreignCurrency").actualPct).toBe(0);
    expect(rule(r, "foreignCurrency").detail).toBe("all EUR");
  });

  it("measures the foreign-currency share against the base currency, not against the euro", () => {
    const holdings = [
      { ticker: "AMD", currency: "USD", value: 4_000, exposure: false },
      { ticker: "SAP", currency: "EUR", value: 1_000, exposure: false },
    ];
    const inUsd = evaluateRules(base({ currency: "USD", holdings }));
    expect(rule(inUsd, "foreignCurrency").label).toBe("Largest non-USD currency");
    expect(rule(inUsd, "foreignCurrency").detail).toBe("EUR");
    expect(rule(inUsd, "foreignCurrency").actualPct).toBe(10);
    expect(inUsd.currency).toBe("USD");
    const inEur = evaluateRules(base({ currency: "EUR", holdings }));
    expect(rule(inEur, "foreignCurrency").detail).toBe("USD");
    expect(rule(inEur, "foreignCurrency").actualPct).toBe(40);
  });

  it("writes cash and fees in the base currency", () => {
    const r = evaluateRules(base({ currency: "GBP", cash: 1_234, fees: 56 }));
    expect(rule(r, "cash").detail).toBe("£1,234");
    expect(rule(r, "fees").detail).toContain("£56");
  });

  it("GBp counts as GBP", () => {
    const r = evaluateRules(base({ holdings: [{ ticker: "VOD.L", currency: "GBp", value: 7_000, exposure: false }] }));
    expect(rule(r, "foreignCurrency").detail).toBe("GBP");
  });

  it("fees fall back to current NAV without snapshot history; negative fee total = 0", () => {
    const r = evaluateRules(base({ avgNav: null, fees: 100 }));
    expect(rule(r, "fees").actualPct).toBe(1);
    expect(rule(r, "fees").detail).toContain("current");
    const r2 = evaluateRules(base({ fees: -40 }));
    expect(rule(r2, "fees").actualPct).toBe(0);
  });

  it("custom thresholds apply", () => {
    const r = evaluateRules(base(), { ...DEFAULT_THRESHOLDS, maxPositionPct: 10 });
    expect(rule(r, "maxPosition").pass).toBe(false);
    expect(rule(r, "maxPosition").limitPct).toBe(10);
  });

  it("skips non-finite holdings", () => {
    expect(aggregateHoldings([{ ticker: "X", currency: "EUR", value: NaN, exposure: false }])).toEqual([]);
  });
});

describe("holdingsFromValuation", () => {
  const books: PortfolioInput[] = [
    {
      id: "live",
      name: "IBKR",
      broker: "ibkr",
      baseCurrency: "EUR",
      accountValue: null,
      accountCurrency: "EUR",
      cash: 500,
      positions: [
        { id: "1", ticker: "AMD", shares: 10, avgCost: 100, currency: "USD", currentPrice: null, marketValue: null, unrealizedPnl: null },
        { id: "2", ticker: "SEK1", shares: 10, avgCost: 10, currency: "SEK", currentPrice: null, marketValue: null, unrealizedPnl: null },
      ],
      realizedByCurrency: [],
    },
    {
      id: "cfd",
      name: "CFD",
      broker: "manual",
      baseCurrency: "USD",
      accountValue: 2_000,
      accountCurrency: "GBP",
      cash: 300,
      positions: [
        { id: "3", ticker: "USA Tech 100", shares: 1, avgCost: 20_000, currency: "USD", currentPrice: 21_000, marketValue: 21_000, unrealizedPnl: 1_000 },
      ],
      realizedByCurrency: [],
    },
  ];

  it("converts to EUR, flags CFD exposure, drops rows without FX and adds cash", () => {
    const quotes = new Map([["AMD", { price: 150, change: 0, changePercent: 0, currency: "USD" }]]);
    const valuation = valuePortfolios(books, quotes, rate);
    const out = holdingsFromValuation(books, valuation, rate);
    const amd = out.holdings.find((h) => h.ticker === "AMD")!;
    expect(amd.value).toBeCloseTo(1_350);
    expect(amd.exposure).toBe(false);
    const cfd = out.holdings.find((h) => h.ticker === "USA Tech 100")!;
    expect(cfd.exposure).toBe(true);
    expect(cfd.value).toBeCloseTo(18_900);
    expect(out.holdings.some((h) => h.ticker === "SEK1")).toBe(false);
    expect(out.excluded[0]).toContain("SEK1");
    expect(out.cash).toBeCloseTo(500 + 300 * 1.2);
  });

  it("converts to a USD base: every figure in dollars, the dollar is the home currency", () => {
    const usdRate = makeRateFn({ "EUR:USD": 1 / 0.9, "GBP:USD": 1.2 / 0.9, "USD:EUR": 0.9 });
    const quotes = new Map([["AMD", { price: 150, change: 0, changePercent: 0, currency: "USD" }]]);
    const valuation = valuePortfolios(books, quotes, usdRate, "USD");
    const out = holdingsFromValuation(books, valuation, usdRate, "USD");
    expect(out.holdings.find((h) => h.ticker === "AMD")!.value).toBeCloseTo(1_500);
    expect(out.holdings.find((h) => h.ticker === "USA Tech 100")!.value).toBeCloseTo(21_000);
    expect(out.cash).toBeCloseTo(500 / 0.9 + 300 * (1.2 / 0.9));
  });
});

describe("trailingFees", () => {
  it("converts fees into the base currency it is given", () => {
    const r = trailingFees(
      [{ portfolioId: "a", fees: 10, currency: "EUR", executedAt: new Date("2031-03-01T12:00:00Z") }],
      [],
      makeRateFn({ "EUR:GBP": 0.85 }),
      new Date("2030-10-19T00:00:00Z"),
      "GBP",
    );
    expect(r.fees).toBe(8.5);
  });

  const since = new Date("2030-10-19T00:00:00Z");
  const d = (s: string) => new Date(`${s}T12:00:00Z`);

  it("uses trades for books that have them and lot fees only for books without", () => {
    const r = trailingFees(
      [
        { portfolioId: "a", fees: 2, currency: "USD", executedAt: d("2031-03-01") },
        { portfolioId: "a", fees: 5, currency: "USD", executedAt: d("2030-01-01") }, // outside window
      ],
      [
        { portfolioId: "a", fees: 3, closeFees: 3, realizedGain: 10, currency: "EUR", closeDate: d("2031-03-02"), category: "titles" },
        { portfolioId: "b", fees: 1, closeFees: 1.5, realizedGain: 5, currency: "EUR", closeDate: d("2031-04-01"), category: "titles" },
      ],
      rate,
      since,
    );
    expect(r.fees).toBeCloseTo(2 * 0.9 + 2.5);
  });

  it("counts financing losses as cost, credits net against them, never below 0 per book", () => {
    const r = trailingFees(
      [],
      [
        { portfolioId: "c", fees: 0, closeFees: 0, realizedGain: -120, currency: "EUR", closeDate: d("2031-05-01"), category: "financing" },
        { portfolioId: "c", fees: 0, closeFees: 0, realizedGain: 20, currency: "EUR", closeDate: d("2031-05-02"), category: "financing" },
        { portfolioId: "d", fees: 0, closeFees: 0, realizedGain: 50, currency: "EUR", closeDate: d("2031-05-02"), category: "financing" },
      ],
      rate,
      since,
    );
    expect(r.fees).toBe(100);
  });

  it("reports currencies without a rate", () => {
    const r = trailingFees(
      [{ portfolioId: "a", fees: 9, currency: "SEK", executedAt: d("2031-03-01") }],
      [],
      rate,
      since,
    );
    expect(r.fees).toBe(0);
    expect(r.unconverted).toEqual(["SEK"]);
  });
});

describe("mergeThresholds", () => {
  it("merges partial custom file over defaults", () => {
    const m = mergeThresholds({ maxPositionPct: 25 });
    expect(m.source).toBe("custom");
    expect(m.thresholds).toEqual({ ...DEFAULT_THRESHOLDS, maxPositionPct: 25 });
  });
  it("invalid file → generic defaults", () => {
    expect(mergeThresholds({ maxPositionPct: "x" }).source).toBe("generic");
    expect(mergeThresholds(null).thresholds).toEqual(DEFAULT_THRESHOLDS);
  });
});
