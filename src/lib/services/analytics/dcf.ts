// DCF valuation.
// Editable-assumptions alternative to FMP's black-box getDCFValue().

import { getQuote } from "../yahooFinance";
import { getCashFlow } from "../fmp";
import { getRate } from "../forex";
import { toMajorCurrency } from "../fxUnits";

export interface DcfAssumptions {
  growthRate: number; // FCF growth during projection
  terminalGrowth: number;
  discountRate: number; // WACC
  projectionYears: number;
}

export interface DcfResult {
  ticker: string;
  /** Currency of the price and the fair value: the one the share trades in. */
  currency?: string;
  currentPrice: number | null;
  fairValuePerShare: number | null;
  enterpriseValue: number | null;
  pvProjectedFcf: number | null;
  pvTerminalValue: number | null;
  upsidePct: number | null;
  verdict: "Undervalued" | "Overvalued" | "Fairly Valued" | null;
  assumptions: DcfAssumptions & { baseFcf: number | null };
  projectedFcf: Array<{ year: number; fcf: number; pv: number }>;
  error?: string;
}

export const DEFAULT_DCF: DcfAssumptions = {
  growthRate: 0.08,
  terminalGrowth: 0.025,
  discountRate: 0.1,
  projectionYears: 10,
};

const round = (x: number, dp: number) => {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
};

/** Source base FCF (FMP cash-flow) + shares (marketCap/price from Yahoo). The cash flow comes in the company's
 * reporting currency and is converted into the one the share trades in; market cap is in pounds where the price is in
 * pence. */
export async function getDcfInputs(ticker: string): Promise<{
  fcf: number | null;
  shares: number | null;
  currentPrice: number | null;
  currency: string;
  error?: string;
}> {
  const upper = ticker.toUpperCase();
  const [quote, cashflows] = await Promise.all([
    getQuote(upper),
    getCashFlow(upper, 1),
  ]);

  const cf = cashflows[0];
  let fcf: number | null = null;
  if (cf) {
    if (typeof cf.freeCashFlow === "number") {
      fcf = cf.freeCashFlow;
    } else if (typeof cf.operatingCashFlow === "number") {
      fcf = cf.operatingCashFlow;
    }
  }

  const price = quote?.price ?? null;
  const currency = quote?.currency ?? "";
  const { code, toMajor } = toMajorCurrency(currency);
  const shares =
    quote && quote.marketCap > 0 && price && price > 0
      ? quote.marketCap / (price * toMajor)
      : null;

  const reported = cf?.reportedCurrency;
  if (fcf !== null && reported && code && reported !== code) {
    const rate = await getRate(reported, code);
    if (rate === null)
      return { fcf: null, shares, currentPrice: price, currency, error: `The company reports in ${reported} and there is no exchange rate to ${code}.` };
    fcf *= rate;
  }

  return { fcf, shares, currentPrice: price, currency };
}

/** Core DCF math — deterministic FCF projection + Gordon terminal value. */
export function dcfValuation(
  fcf: number,
  shares: number,
  assumptions: DcfAssumptions = DEFAULT_DCF,
): {
  fairValuePerShare: number;
  enterpriseValue: number;
  pvProjectedFcf: number;
  pvTerminalValue: number;
  projectedFcf: Array<{ year: number; fcf: number; pv: number }>;
} {
  const { growthRate, terminalGrowth, discountRate, projectionYears } =
    assumptions;

  const projectedFcf: Array<{ year: number; fcf: number; pv: number }> = [];
  let currentFcf = fcf;
  for (let year = 1; year <= projectionYears; year++) {
    currentFcf *= 1 + growthRate;
    const pv = currentFcf / (1 + discountRate) ** year;
    projectedFcf.push({ year, fcf: currentFcf, pv });
  }

  const terminalFcf =
    projectedFcf[projectedFcf.length - 1].fcf * (1 + terminalGrowth);
  const terminalValue = terminalFcf / (discountRate - terminalGrowth);
  const pvTerminal = terminalValue / (1 + discountRate) ** projectionYears;

  const pvFcfSum = projectedFcf.reduce((a, p) => a + p.pv, 0);
  const enterpriseValue = pvFcfSum + pvTerminal;
  const fairValuePerShare = enterpriseValue / shares;

  return {
    fairValuePerShare,
    enterpriseValue,
    pvProjectedFcf: pvFcfSum,
    pvTerminalValue: pvTerminal,
    projectedFcf,
  };
}

/** Full DCF for a ticker with optional assumption overrides. */
export async function computeDcf(
  ticker: string,
  overrides: Partial<DcfAssumptions> = {},
): Promise<DcfResult> {
  const assumptions = { ...DEFAULT_DCF, ...overrides };
  const upper = ticker.toUpperCase();
  const { fcf, shares, currentPrice, currency, error } = await getDcfInputs(upper);

  const base: DcfResult = {
    ticker: upper,
    currency,
    currentPrice,
    fairValuePerShare: null,
    enterpriseValue: null,
    pvProjectedFcf: null,
    pvTerminalValue: null,
    upsidePct: null,
    verdict: null,
    assumptions: { ...assumptions, baseFcf: fcf },
    projectedFcf: [],
  };

  if (error) return { ...base, error };
  if (!fcf || fcf <= 0 || !shares) {
    return {
      ...base,
      error: "Insufficient data for DCF (negative or zero FCF / no shares).",
    };
  }
  if (assumptions.discountRate <= assumptions.terminalGrowth) {
    return {
      ...base,
      error: "Discount rate must exceed terminal growth rate.",
    };
  }

  const v = dcfValuation(fcf, shares, assumptions);
  // The valuation is in the major unit (pounds); the price may be in the minor one (pence).
  const perShare = v.fairValuePerShare / toMajorCurrency(currency).toMajor;
  let upsidePct: number | null = null;
  let verdict: DcfResult["verdict"] = null;
  if (currentPrice && currentPrice > 0) {
    upsidePct =
      ((perShare - currentPrice) / currentPrice) * 100;
    verdict =
      upsidePct > 10
        ? "Undervalued"
        : upsidePct < -10
          ? "Overvalued"
          : "Fairly Valued";
  }

  return {
    ...base,
    fairValuePerShare: round(perShare, 2),
    enterpriseValue: round(v.enterpriseValue, 0),
    pvProjectedFcf: round(v.pvProjectedFcf, 0),
    pvTerminalValue: round(v.pvTerminalValue, 0),
    upsidePct: upsidePct !== null ? round(upsidePct, 1) : null,
    verdict,
    projectedFcf: v.projectedFcf.map((p) => ({
      year: p.year,
      fcf: round(p.fcf, 0),
      pv: round(p.pv, 0),
    })),
  };
}
