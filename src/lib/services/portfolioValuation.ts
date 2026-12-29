/* Portfolio valuation — pure, no I/O (quotes and FX rates are passed in).
 *
 * Rules:
 *  - A MANUAL portfolio (broker="manual", a hand-kept mirror of a broker
 *    screen) is worth its recorded accountValue. Its positions are holdings /
 *    exposure: for a CFD row, shares × price is the NOTIONAL, never the
 *    account's value, so positions never add up to a manual book's value.
 *  - An imported/live portfolio is worth the sum of its positions at the live
 *    quote.
 *  - A row written by a broker sync carries the broker's own value and P&L in the ACCOUNT currency
 *    (`valueCurrency`). Its cost is value − P&L: what was really paid, at the exchange rate of the
 *    purchase days, not the cost at today's rate.
 *  - Every amount is converted to the totals currency (the user's base currency)
 *    before any cross-portfolio sum. A row
 *    whose currency has no FX rate is EXCLUDED from the totals and reported —
 *    never added in its native currency, never assumed to be 1.0.
 *  - A live row without a quote of its own listing is worth what the broker said; without that it has NO price:
 *    it is left out of the totals and reported, never counted at cost or at another listing's price.
 */

import { toMajorCurrency, type RateFn } from "./fxUnits";
import { quoteSymbol, samePrice, sameListing } from "./listing";

/** Totals currency when the caller does not name one: what every installation used before the base currency became a choice. */
export const TOTALS_CURRENCY = "EUR";

export interface QuoteInput {
  price: number;
  change: number;
  changePercent: number;
  currency: string;
}

export interface PositionInput {
  id: string;
  ticker: string;
  shares: number;
  avgCost: number;
  /** Currency of avgCost — and, for manual rows, of every typed number. */
  currency: string;
  currentPrice: number | null;
  marketValue: number | null;
  unrealizedPnl: number | null;
  /** Currency of marketValue + unrealizedPnl when a broker sync wrote them; null = typed, in `currency`. */
  valueCurrency?: string | null;
  /** Currency the share trades in (listing.ts), when known: a quote in another currency is another listing. */
  listingCurrency?: string | null;
}

export interface PortfolioInput {
  id: string;
  name: string;
  broker: string;
  baseCurrency: string;
  accountValue: number | null;
  accountCurrency: string | null;
  /** Uninvested cash (accountCurrency). Added to a LIVE book's value; a manual
   *  book's accountValue already contains it. */
  cash?: number | null;
  positions: PositionInput[];
  /** Realized P&L of CLOSED lots, summed per lot currency. */
  realizedByCurrency: Array<{ currency: string; amount: number }>;
}

export interface ValuedPosition {
  id: string;
  ticker: string;
  currentPrice: number;
  /** Native, in positionCurrency. For a manual row this is exposure. */
  marketValue: number;
  /** Native, in costCurrency. */
  costBasis: number;
  /** Native when value and cost share a currency; else the base-currency figure (0 if unconvertible). */
  unrealizedPL: number;
  unrealizedPLPercent: number;
  dailyChange: number;
  dailyChangePercent: number;
  positionCurrency: string;
  costCurrency: string;
  /** True when a needed FX rate is missing — row shown natively, left out of totals. */
  fxMissing: boolean;
  /** True for a live row with neither a quote nor a broker value: shown without a price, left out of totals. */
  unpriced: boolean;
  /** Day change, cost and profit in the totals currency. */
  dailyChangeInTotals: number;
  costInTotals: number | null;
  unrealizedPLInTotals: number | null;
  /** True when cost and value are converted at the same rate today, so the profit leaves the exchange rate out. */
  fxLeftOut: boolean;
  /** Market value in the totals currency (the base currency); null when no rate is known. */
  valueInTotals: number | null;
  convertedMarketValue: number | null;
  convertedCostBasis: number | null;
  convertedUnrealizedPL: number | null;
}

export type ValueSource = "accountValue" | "positions" | "none";

export interface ValuedPortfolio {
  id: string;
  isManual: boolean;
  baseCurrency: string;
  positions: ValuedPosition[];
  /** Base-currency sums over the convertible positions (manual: exposure). */
  totalMarketValue: number;
  totalCostBasis: number;
  totalUnrealizedPL: number;
  totalUnrealizedPLPercent: number;
  totalDailyChange: number;
  totalConvertedMarketValue: number;
  totalConvertedCostBasis: number;
  totalConvertedUnrealizedPL: number;
  totalConvertedUnrealizedPLPercent: number;
  /** Realized P&L in the account currency (null when there are no closed lots). */
  realizedGain: number | null;
  valueSource: ValueSource;
  /** What the portfolio is worth, in the totals currency; null when it can't be valued. */
  value: number | null;
  /** Uninvested cash of a live book in its base currency (0 for a manual book, whose account value holds it). */
  cashInBase: number;
  /** Manual books: position notional in the totals currency (information, not value). */
  exposure: number;
  includedInTotals: boolean;
  exclusions: string[];
}

export interface ValuationTotals {
  currency: string;
  value: number;
  costBasis: number;
  unrealizedPL: number;
  unrealizedPLPercent: number;
  dailyChange: number;
  realized: number;
  exposure: number;
  portfoliosCounted: number;
  portfoliosExcluded: number;
}

export interface ValuationResult {
  portfolios: ValuedPortfolio[];
  totals: ValuationTotals;
  warnings: string[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (num: number, den: number) => (den > 0 ? (num / den) * 100 : 0);

export function valuePortfolios(
  portfolios: PortfolioInput[],
  quotes: Map<string, QuoteInput>,
  rate: RateFn,
  totalsCcy: string = TOTALS_CURRENCY,
): ValuationResult {
  const warnings: string[] = [];
  const missing = new Map<string, Set<string>>(); // currency → affected names
  const noPrice: string[] = [];
  const noteMissing = (ccy: string, what: string) => {
    const set = missing.get(ccy) ?? new Set<string>();
    set.add(what);
    missing.set(ccy, set);
  };

  const totals = {
    value: 0,
    costBasis: 0,
    unrealizedPL: 0,
    dailyChange: 0,
    realized: 0,
    exposure: 0,
    portfoliosCounted: 0,
    portfoliosExcluded: 0,
  };

  const valued: ValuedPortfolio[] = portfolios.map((p) => {
    const isManual = p.broker === "manual";
    const base = p.baseCurrency || totalsCcy;
    const accountCcy = p.accountCurrency || base;
    const exclusions: string[] = [];

    let mvBase = 0;
    let costBase = 0;
    let dailyBase = 0;
    let positionsTotal = 0;
    let costTotal = 0;
    let plTotal = 0;
    let dailyTotal = 0;
    let positionsExcluded = 0;
    let positionsUnpriced = 0;

    const positions: ValuedPosition[] = p.positions.map((pos) => {
      const found = isManual ? undefined : quotes.get(quoteSymbol(pos.ticker, pos.listingCurrency));
      // A synced row's stored price is the broker's: a quote far from it belongs to another share.
      const quote =
        found && sameListing(found.currency, pos.listingCurrency) && (!pos.valueCurrency || samePrice(found.price, found.currency, pos.currentPrice, pos.currency))
          ? found
          : undefined;
      const costCcy = pos.currency || base;
      // Manual rows are typed in one currency; live rows are valued in the
      // quote's currency (falling back to cost when no quote came back).
      const valueCcy = quote ? quote.currency || costCcy : costCcy;
      const currentPrice = isManual
        ? (pos.currentPrice ?? pos.avgCost)
        : (quote?.price ?? pos.currentPrice ?? pos.avgCost);
      // Set when a broker sync wrote the row: its stored value + P&L are in this currency, its prices are not.
      const syncedCcy = pos.marketValue !== null ? (pos.valueCurrency ?? null) : null;
      // What was paid, in the account currency, by the broker's own books.
      const paid =
        syncedCcy && pos.marketValue !== null && pos.unrealizedPnl !== null
          ? pos.marketValue - pos.unrealizedPnl
          : null;
      const unpriced = !isManual && !quote && !syncedCcy;
      const marketValue = isManual && !syncedCcy
        ? (pos.marketValue ?? pos.shares * currentPrice)
        : pos.shares * currentPrice;
      const costBasis = pos.shares * pos.avgCost;
      const dailyChange = quote ? pos.shares * quote.change : 0;
      const dailyChangePercent = quote?.changePercent ?? 0;

      const rValBase = rate(valueCcy, base);
      const rCostBase = rate(costCcy, base);
      const rValTotal = rate(valueCcy, totalsCcy);
      const rCostTotal = rate(costCcy, totalsCcy);
      const rPaidBase = paid !== null ? rate(syncedCcy!, base) : null;
      const rPaidTotal = paid !== null ? rate(syncedCcy!, totalsCcy) : null;
      // A manual book is never re-priced, and a live row may have no quote: then a synced row is worth what the broker said.
      const brokerValue = (isManual || !quote) && syncedCcy ? pos.marketValue : null;
      const rBrokerBase = brokerValue !== null ? rate(syncedCcy!, base) : null;
      const rBrokerTotal = brokerValue !== null ? rate(syncedCcy!, totalsCcy) : null;

      // Manual rows: the typed P&L is in the row currency (same as its price).
      const typedPL = isManual && !syncedCcy ? pos.unrealizedPnl : null;

      let convertedMarketValue: number | null = null;
      let convertedCostBasis: number | null = null;
      let convertedUnrealizedPL: number | null = null;
      if (!unpriced && rValBase !== null && rCostBase !== null) {
        convertedMarketValue =
          brokerValue !== null && rBrokerBase !== null ? brokerValue * rBrokerBase : marketValue * rValBase;
        convertedCostBasis = paid !== null && rPaidBase !== null ? paid * rPaidBase : costBasis * rCostBase;
        convertedUnrealizedPL =
          typedPL !== null
            ? typedPL * rValBase
            : convertedMarketValue - convertedCostBasis;
      }
      const fxMissing = !unpriced && convertedMarketValue === null;
      if (unpriced) {
        positionsUnpriced++;
        noPrice.push(`${pos.ticker} (${p.name})`);
      } else if (fxMissing) {
        const ccy = rValBase === null ? valueCcy : costCcy;
        noteMissing(ccy, `${p.name}/${pos.ticker}`);
      } else {
        mvBase += convertedMarketValue!;
        costBase += convertedCostBasis!;
        dailyBase += dailyChange * rValBase!;
      }

      let costInTotals: number | null = null;
      let unrealizedPLInTotals: number | null = null;
      if (unpriced) {
        // Neither value nor cost: a profit of zero would be a made-up figure.
      } else if (rValTotal !== null && rCostTotal !== null) {
        const mvT = brokerValue !== null && rBrokerTotal !== null ? brokerValue * rBrokerTotal : marketValue * rValTotal;
        const cT = paid !== null && rPaidTotal !== null ? paid * rPaidTotal : costBasis * rCostTotal;
        positionsTotal += mvT;
        costTotal += cT;
        costInTotals = cT;
        unrealizedPLInTotals = typedPL !== null ? typedPL * rValTotal : mvT - cT;
        plTotal += unrealizedPLInTotals;
        dailyTotal += dailyChange * rValTotal;
      } else {
        positionsExcluded++;
        if (rValTotal === null) noteMissing(valueCcy, `${p.name}/${pos.ticker}`);
        if (rCostTotal === null) noteMissing(costCcy, `${p.name}/${pos.ticker}`);
      }

      const sameCcy = valueCcy === costCcy;
      const unrealizedPL = unpriced
        ? 0
        : (typedPL ??
          (sameCcy && paid === null ? marketValue - costBasis : (convertedUnrealizedPL ?? 0)));
      const unrealizedPLPercent =
        convertedUnrealizedPL !== null && convertedCostBasis !== null
          ? pct(convertedUnrealizedPL, convertedCostBasis)
          : sameCcy && !unpriced
            ? pct(unrealizedPL, costBasis)
            : 0;

      return {
        id: pos.id,
        ticker: pos.ticker,
        currentPrice: unpriced ? 0 : currentPrice,
        marketValue: unpriced ? 0 : marketValue,
        costBasis,
        unrealizedPL,
        unrealizedPLPercent,
        dailyChange,
        dailyChangePercent,
        positionCurrency: valueCcy,
        costCurrency: costCcy,
        fxMissing,
        unpriced,
        dailyChangeInTotals: rValTotal !== null ? dailyChange * rValTotal : 0,
        costInTotals,
        unrealizedPLInTotals,
        fxLeftOut: !isManual && paid === null && toMajorCurrency(costCcy).code !== toMajorCurrency(totalsCcy).code,
        valueInTotals: unpriced
          ? null
          : brokerValue !== null && rBrokerTotal !== null
            ? brokerValue * rBrokerTotal
            : rValTotal !== null
              ? marketValue * rValTotal
              : null,
        convertedMarketValue,
        convertedCostBasis,
        convertedUnrealizedPL,
      };
    });

    if (positionsExcluded > 0)
      exclusions.push(
        `${positionsExcluded} position(s) without an FX rate are left out of the ${totalsCcy} totals`,
      );

    if (positionsUnpriced > 0)
      exclusions.push(
        `${positionsUnpriced} position(s) without a price are left out of the ${totalsCcy} totals, and while that is so this portfolio gets no daily snapshot and portfolio value alerts do not fire`,
      );

    // Realized, in the account currency (and in the totals currency).
    let realizedGain: number | null = null;
    let realizedTotal = 0;
    for (const r of p.realizedByCurrency) {
      const toAcct = rate(r.currency, accountCcy);
      const toTotal = rate(r.currency, totalsCcy);
      if (toAcct !== null) realizedGain = (realizedGain ?? 0) + r.amount * toAcct;
      else noteMissing(r.currency, `${p.name} realized`);
      if (toTotal !== null) realizedTotal += r.amount * toTotal;
      else exclusions.push(`realized P&L in ${r.currency} has no FX rate — left out`);
    }

    // What the portfolio is worth.
    let valueSource: ValueSource;
    let valueTotal: number | null = null;
    let cashInBase = 0;
    if (isManual) {
      if (p.accountValue === null) {
        valueSource = "none";
        exclusions.push(
          "no account value recorded — a manual book is valued at its account value, never at position notional",
        );
      } else {
        valueSource = "accountValue";
        const r = rate(accountCcy, totalsCcy);
        if (r === null) {
          noteMissing(accountCcy, `${p.name} account value`);
          exclusions.push(`account value in ${accountCcy} has no FX rate`);
        } else {
          valueTotal = p.accountValue * r;
        }
      }
    } else {
      valueSource = "positions";
      valueTotal = positionsTotal;
      if (p.cash) {
        const r = rate(accountCcy, totalsCcy);
        if (r === null) {
          noteMissing(accountCcy, `${p.name} cash`);
          exclusions.push(`cash in ${accountCcy} has no FX rate — left out`);
        } else {
          valueTotal += p.cash * r;
        }
        cashInBase = p.cash * (rate(accountCcy, base) ?? 0);
      }
    }

    const includedInTotals = valueTotal !== null;
    if (includedInTotals) {
      totals.value += valueTotal!;
      totals.portfoliosCounted++;
    } else {
      totals.portfoliosExcluded++;
      warnings.push(
        `${p.name}: excluded from the total value — ${exclusions[exclusions.length - 1]}.`,
      );
    }
    // P&L and cost are position figures and count wherever they convert.
    totals.costBasis += costTotal;
    totals.unrealizedPL += plTotal;
    totals.dailyChange += dailyTotal;
    totals.realized += realizedTotal;
    if (isManual) totals.exposure += positionsTotal;

    const totalUnrealized = positions.reduce(
      (s, x) => s + (x.convertedUnrealizedPL ?? 0),
      0,
    );

    return {
      id: p.id,
      isManual,
      baseCurrency: base,
      positions,
      totalMarketValue: mvBase,
      totalCostBasis: costBase,
      totalUnrealizedPL: totalUnrealized,
      totalUnrealizedPLPercent: pct(totalUnrealized, costBase),
      totalDailyChange: dailyBase,
      totalConvertedMarketValue: mvBase,
      totalConvertedCostBasis: costBase,
      totalConvertedUnrealizedPL: totalUnrealized,
      totalConvertedUnrealizedPLPercent: pct(totalUnrealized, costBase),
      realizedGain: realizedGain === null ? null : round2(realizedGain),
      valueSource,
      value: valueTotal === null ? null : round2(valueTotal),
      cashInBase,
      exposure: isManual ? round2(positionsTotal) : 0,
      includedInTotals,
      exclusions,
    };
  });

  if (noPrice.length) warnings.push(`No price for ${noPrice.join(", ")} — left out of the ${totalsCcy} totals.`);
  for (const [ccy, names] of missing) {
    warnings.push(
      `No FX rate for ${ccy} — ${[...names].join(", ")} excluded from the ${totalsCcy} totals.`,
    );
  }

  return {
    portfolios: valued,
    totals: {
      currency: totalsCcy,
      value: round2(totals.value),
      costBasis: round2(totals.costBasis),
      unrealizedPL: round2(totals.unrealizedPL),
      unrealizedPLPercent: pct(totals.unrealizedPL, totals.costBasis),
      dailyChange: round2(totals.dailyChange),
      realized: round2(totals.realized),
      exposure: round2(totals.exposure),
      portfoliosCounted: totals.portfoliosCounted,
      portfoliosExcluded: totals.portfoliosExcluded,
    },
    warnings,
  };
}
