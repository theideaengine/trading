/* Portfolio rule checklist — pure, no I/O.
 *
 * Five limits checked against the valuation of every book together, in the base currency:
 *   1. largest single position  ≤ maxPositionPct of NAV
 *   2. top three positions      ≤ maxTop3Pct of NAV
 *   3. any ONE currency other than the base currency ≤ maxForeignCurrencyPct of NAV
 *   4. cash                     ≥ minCashPct of NAV
 *   5. fees + financing, trailing 12 months ÷ average NAV ≤ maxFeePct
 *
 * Rules:
 *  - NAV = the valuation total (manual books at accountValue, live books at
 *    live quotes + cash). Rows without an FX rate are left out and listed.
 *  - A manual (CFD) book's position is its NOTIONAL exposure, never value —
 *    concentration and currency limits measure exposure against NAV, which is
 *    the honest reading for a leveraged row (it can exceed 100 %).
 *  - The same ticker held in two books counts as one position.
 *  - Wording is "outside your limit", never an instruction to act.
 */

import { toMajorCurrency, type RateFn } from "./fxUnits";
import { formatCurrency } from "../formatCurrency";
import {
  TOTALS_CURRENCY,
  type PortfolioInput,
  type ValuationResult,
} from "./portfolioValuation";

export interface RuleThresholds {
  maxPositionPct: number;
  maxTop3Pct: number;
  maxForeignCurrencyPct: number;
  minCashPct: number;
  maxFeePct: number;
}

export const DEFAULT_THRESHOLDS: RuleThresholds = {
  maxPositionPct: 20,
  maxTop3Pct: 50,
  maxForeignCurrencyPct: 60,
  minCashPct: 10,
  maxFeePct: 1,
};

export interface RuleHolding {
  ticker: string;
  /** Major ISO code (GBp → GBP). */
  currency: string;
  /** Value (live books) or notional exposure (manual books), in the base currency. */
  value: number;
  /** True when the figure is a manual book's notional, not value. */
  exposure: boolean;
}

export interface RulesInput {
  /** The base currency every amount below is in. */
  currency: string;
  nav: number;
  cash: number;
  holdings: RuleHolding[];
  /** Σ fees + financing cost over the trailing 12 months, base currency (positive = cost). */
  fees: number;
  /** Average NAV over the same 12 months; null → current NAV is used. */
  avgNav: number | null;
  /** Rows left out for a missing FX rate (shown under the card). */
  excluded: string[];
}

export type RuleId = "maxPosition" | "top3" | "foreignCurrency" | "cash" | "fees";

export interface RuleResult {
  id: RuleId;
  label: string;
  /** Measured value in %; null when it cannot be measured (empty book). */
  actualPct: number | null;
  limitPct: number;
  /** "max" = actual must be ≤ limit, "min" = actual must be ≥ limit. */
  kind: "max" | "min";
  pass: boolean | null;
  /** What drove the figure (ticker, currency, …) — information only. */
  detail: string;
}

export interface RulesEvaluation {
  currency: string;
  nav: number;
  rules: RuleResult[];
  passed: number;
  failed: number;
  notMeasured: number;
  excluded: string[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function check(kind: "max" | "min", actual: number | null, limit: number): boolean | null {
  if (actual === null) return null;
  return kind === "max" ? actual <= limit + 1e-9 : actual >= limit - 1e-9;
}

/** Merge holdings by ticker (same ticker in two books = one position). */
export function aggregateHoldings(holdings: RuleHolding[]): RuleHolding[] {
  const byTicker = new Map<string, RuleHolding>();
  for (const h of holdings) {
    if (!Number.isFinite(h.value)) continue;
    const key = h.ticker.trim().toUpperCase();
    const prev = byTicker.get(key);
    if (prev) {
      prev.value += h.value;
      prev.exposure = prev.exposure || h.exposure;
    } else {
      byTicker.set(key, { ...h, ticker: key });
    }
  }
  return [...byTicker.values()].sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
}

export function evaluateRules(
  input: RulesInput,
  thresholds: RuleThresholds = DEFAULT_THRESHOLDS,
): RulesEvaluation {
  const nav = input.nav;
  const hasNav = Number.isFinite(nav) && nav > 0;
  const share = (v: number) => (hasNav ? round2((Math.abs(v) / nav) * 100) : null);
  const holdings = aggregateHoldings(input.holdings);

  const rules: RuleResult[] = [];

  // 1. Largest position
  const top = holdings[0];
  const topPct = top ? share(top.value) : hasNav ? 0 : null;
  rules.push({
    id: "maxPosition",
    label: "Largest position",
    actualPct: topPct,
    limitPct: thresholds.maxPositionPct,
    kind: "max",
    pass: check("max", topPct, thresholds.maxPositionPct),
    detail: top ? `${top.ticker}${top.exposure ? " (CFD notional)" : ""}` : "no positions",
  });

  // 2. Top three
  const top3 = holdings.slice(0, 3);
  const top3Pct = hasNav
    ? round2((top3.reduce((s, h) => s + Math.abs(h.value), 0) / nav) * 100)
    : null;
  rules.push({
    id: "top3",
    label: "Top three positions",
    actualPct: top3Pct,
    limitPct: thresholds.maxTop3Pct,
    kind: "max",
    pass: check("max", top3Pct, thresholds.maxTop3Pct),
    detail: top3.length ? top3.map((h) => h.ticker).join(", ") : "no positions",
  });

  // 3. Largest single currency other than the base currency
  const byCcy = new Map<string, number>();
  for (const h of holdings) {
    const code = toMajorCurrency(h.currency).code;
    if (!code || code === input.currency) continue;
    byCcy.set(code, (byCcy.get(code) ?? 0) + Math.abs(h.value));
  }
  const ccyTop = [...byCcy.entries()].sort((a, b) => b[1] - a[1])[0];
  const ccyPct = ccyTop ? share(ccyTop[1]) : hasNav ? 0 : null;
  rules.push({
    id: "foreignCurrency",
    label: `Largest non-${input.currency} currency`,
    actualPct: ccyPct,
    limitPct: thresholds.maxForeignCurrencyPct,
    kind: "max",
    pass: check("max", ccyPct, thresholds.maxForeignCurrencyPct),
    detail: ccyTop ? ccyTop[0] : `all ${input.currency}`,
  });

  // 4. Cash
  const cashPct = hasNav ? round2((input.cash / nav) * 100) : null;
  rules.push({
    id: "cash",
    label: "Cash",
    actualPct: cashPct,
    limitPct: thresholds.minCashPct,
    kind: "min",
    pass: check("min", cashPct, thresholds.minCashPct),
    detail: formatCurrency(input.cash, input.currency, 0),
  });

  // 5. Fees + financing, trailing 12 m
  const denom =
    input.avgNav !== null && Number.isFinite(input.avgNav) && input.avgNav > 0
      ? input.avgNav
      : hasNav
        ? nav
        : null;
  const feePct = denom !== null ? round2((Math.max(0, input.fees) / denom) * 100) : null;
  rules.push({
    id: "fees",
    label: "Fees + financing (12 m)",
    actualPct: feePct,
    limitPct: thresholds.maxFeePct,
    kind: "max",
    pass: check("max", feePct, thresholds.maxFeePct),
    detail: `${formatCurrency(Math.max(0, input.fees), input.currency, 0)} over ${
      input.avgNav !== null && input.avgNav > 0 ? "average" : "current"
    } NAV`,
  });

  return {
    currency: input.currency,
    nav: hasNav ? round2(nav) : 0,
    rules,
    passed: rules.filter((r) => r.pass === true).length,
    failed: rules.filter((r) => r.pass === false).length,
    notMeasured: rules.filter((r) => r.pass === null).length,
    excluded: input.excluded,
  };
}

/** Holdings + cash in the base currency from a valuation result. Rows without an FX rate are
 * left out and named in `excluded`. Inputs and valuation are index-aligned. */
export function holdingsFromValuation(
  inputs: PortfolioInput[],
  valuation: ValuationResult,
  rate: RateFn,
  totalsCcy: string = TOTALS_CURRENCY,
): { holdings: RuleHolding[]; cash: number; excluded: string[] } {
  const holdings: RuleHolding[] = [];
  const excluded: string[] = [];
  let cash = 0;

  valuation.portfolios.forEach((vp, i) => {
    const p = inputs[i];
    if (!p) return;
    for (const pos of vp.positions) {
      if (pos.unpriced) {
        excluded.push(`${p.name}: ${pos.ticker} (no price)`);
        continue;
      }
      const r = rate(pos.positionCurrency, totalsCcy);
      if (r === null || pos.fxMissing) {
        excluded.push(`${p.name}: ${pos.ticker} (no ${pos.positionCurrency} rate)`);
        continue;
      }
      holdings.push({
        ticker: pos.ticker,
        currency: toMajorCurrency(pos.positionCurrency).code,
        value: pos.marketValue * r,
        exposure: vp.isManual,
      });
    }
    if (p.cash) {
      const ccy = p.accountCurrency || p.baseCurrency || totalsCcy;
      const r = rate(ccy, totalsCcy);
      if (r === null) excluded.push(`${p.name}: cash (no ${ccy} rate)`);
      else cash += p.cash * r;
    }
  });

  return { holdings, cash, excluded };
}

export interface FeeTrade {
  portfolioId: string;
  fees: number;
  currency: string;
  executedAt: Date;
}

export interface FeeLot {
  portfolioId: string;
  fees: number;
  closeFees: number | null;
  realizedGain: number | null;
  currency: string;
  closeDate: Date | null;
  /** Category from inferTaxCategory. */
  category: string;
}

/** Trailing-window fee + financing cost in the base currency (positive = cost).
 *  - Commissions: a book's stored trades when it has any in the window; a book
 *    without trades (lot-only sync) uses its closed lots' open + close fees —
 *    never both for one book, so a fee is not counted twice.
 *  - Financing: the loss of every "financing" lot closed in the window (a
 *    financing credit lowers the cost; never below 0 overall per book). */
export function trailingFees(
  trades: FeeTrade[],
  lots: FeeLot[],
  rate: RateFn,
  since: Date,
  totalsCcy: string = TOTALS_CURRENCY,
): { fees: number; unconverted: string[] } {
  const unconverted = new Set<string>();
  const conv = (amount: number, ccy: string): number => {
    const r = rate(ccy, totalsCcy);
    if (r === null) {
      unconverted.add(ccy);
      return 0;
    }
    return amount * r;
  };

  const inWindowTrades = trades.filter((t) => t.executedAt >= since);
  const booksWithTrades = new Set(inWindowTrades.map((t) => t.portfolioId));
  const perBook = new Map<string, number>();
  const add = (book: string, v: number) => perBook.set(book, (perBook.get(book) ?? 0) + v);

  for (const t of inWindowTrades) add(t.portfolioId, conv(Math.abs(t.fees || 0), t.currency));

  for (const l of lots) {
    if (!l.closeDate || l.closeDate < since) continue;
    if (l.category === "financing") {
      add(l.portfolioId, conv(-(l.realizedGain ?? 0), l.currency));
      continue;
    }
    if (booksWithTrades.has(l.portfolioId)) continue;
    add(l.portfolioId, conv(Math.abs(l.fees || 0) + Math.abs(l.closeFees ?? 0), l.currency));
  }

  let total = 0;
  for (const v of perBook.values()) total += Math.max(0, v);
  return { fees: round2(total), unconverted: [...unconverted] };
}
