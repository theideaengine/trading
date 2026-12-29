import { getHistoricalPrices } from "./yahooFinance";
import { getListedQuote } from "./listedQuote";
import { quoteSymbol } from "./listing";
import { getRate } from "./forex";
import { atr } from "./analytics/indicators";
import { mapLimit, CONCURRENCY } from "./scanUtils";

const ATR_MULT = 2; // 2x ATR(14) stop assumption
const CORR_WINDOW = 90; // trading days for correlation

export interface HeatRow {
  ticker: string;
  shares: number;
  /** Currency of `price`, `atr` and `stop`: the one the share trades in ("GBp" = pence). */
  currency: string;
  price: number;
  atr: number | null;
  stop: number | null; // 2x ATR below price (long assumption)
  risk: number | null; // shares * (price - stop), in the base currency
  riskPct: number | null; // % of total portfolio value
}

export interface PortfolioRisk {
  /** Currency of `totalValue` and every `risk`. */
  baseCurrency: string;
  /** Tickers left out of the totals because their currency has no rate right now. */
  excluded: string[];
  totalValue: number;
  totalHeatPct: number;
  rows: HeatRow[];
  correlation: { tickers: string[]; matrix: (number | null)[][] };
}

const lastNum = (s: (number | null)[]): number | null => {
  for (let i = s.length - 1; i >= 0; i--) if (s[i] != null) return s[i] as number;
  return null;
};

function pearson(a: number[], b: number[]): number | null {
  const n = a.length;
  if (n < 5) return null;
  const mx = a.reduce((s, v) => s + v, 0) / n;
  const my = b.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    const dx = a[i] - mx;
    const dy = b[i] - my;
    cov += dx * dy;
    vx += dx * dx;
    vy += dy * dy;
  }
  if (vx === 0 || vy === 0) return null;
  return cov / Math.sqrt(vx * vy);
}

/** Returns of both series between the same dates: exchanges and crypto do not trade on the same days. */
function pairedReturns(a: Map<string, number>, b: Map<string, number>): [number[], number[]] {
  const days = [...a.keys()].filter((d) => b.has(d)).sort().slice(-(CORR_WINDOW + 1));
  const of = (m: Map<string, number>) => days.slice(1).map((d, i) => m.get(d)! / m.get(days[i])! - 1);
  return [of(a), of(b)];
}

export async function computePortfolioRisk(
  holdings: { ticker: string; shares: number; listingCurrency?: string | null; brokerPrice?: number | null }[],
  base: string,
): Promise<PortfolioRisk> {
  const tickers = holdings.map((h) => h.ticker);
  const hist = new Map<
    string,
    { closes: Map<string, number>; atr: number | null; price: number; currency: string; rate: number | null }
  >();

  const listings = new Map(holdings.map((h) => [h.ticker, h.listingCurrency]));
  await mapLimit(tickers, CONCURRENCY, async (t) => {
    try {
      const listed = listings.get(t);
      const bars = await getHistoricalPrices(quoteSymbol(t, listed), "1y");
      const priced = bars.filter((b) => b.close > 0);
      const closes = new Map(priced.map((b) => [b.date, b.close]));
      if (priced.length === 0) return;
      const a = lastNum(
        atr(
          bars.map((b) => b.high),
          bars.map((b) => b.low),
          bars.map((b) => b.close),
          14,
        ),
      );
      const quote = await getListedQuote(t, listed, holdings.find((h) => h.ticker === t)?.brokerPrice);
      // Without a quote of its own listing the history may be another share's: left out and named.
      const currency = quote?.currency || listed || "USD";
      const rate = !quote && listed ? null : await getRate(currency, base);
      hist.set(t, { closes, atr: a, price: priced[priced.length - 1].close, currency, rate });
    } catch {
      /* skip */
    }
  });

  // Heat rows
  let totalValue = 0;
  let totalRisk = 0;
  const excluded: string[] = [];
  const rowsRaw = holdings.map((h) => {
    const d = hist.get(h.ticker);
    const price = d?.price ?? 0;
    // Dollars, euros and pence are never added up as if they were the same: no rate, not in the total.
    const rate = d?.rate ?? null;
    if (d && rate === null) excluded.push(h.ticker);
    totalValue += price * h.shares * (rate ?? 0);
    const a = d?.atr ?? null;
    const stop = a != null && price > 0 ? price - ATR_MULT * a : null;
    const risk = stop != null && rate !== null ? h.shares * (price - stop) * rate : null;
    if (risk != null) totalRisk += risk;
    return { ticker: h.ticker, shares: h.shares, currency: d?.currency ?? base, price, atr: a, stop, risk };
  });

  const rows: HeatRow[] = rowsRaw
    .map((r) => ({
      ...r,
      riskPct:
        r.risk != null && totalValue > 0
          ? (r.risk / totalValue) * 100
          : null,
    }))
    .sort((a, b) => (b.risk ?? 0) - (a.risk ?? 0));

  const totalHeatPct = totalValue > 0 ? (totalRisk / totalValue) * 100 : 0;

  // Correlation matrix of daily returns over the recent window.
  const none = new Map<string, number>();
  const matrix = tickers.map((ti) =>
    tickers.map((tj) => {
      if (ti === tj) return 1;
      const r = pearson(...pairedReturns(hist.get(ti)?.closes ?? none, hist.get(tj)?.closes ?? none));
      return r == null ? null : Math.round(r * 100) / 100;
    }),
  );

  return {
    baseCurrency: base,
    excluded,
    totalValue,
    totalHeatPct,
    rows,
    correlation: { tickers, matrix },
  };
}
