import { sma, rsi } from "./analytics/indicators";
import { computeSignal } from "./signals";

export type StrategyId = "sma_cross" | "rsi_reversal" | "signal";

export interface BacktestParams {
  fast: number;
  slow: number;
  rsiBuy: number;
  rsiExit: number;
}

export const DEFAULT_PARAMS: BacktestParams = {
  fast: 50,
  slow: 200,
  rsiBuy: 30,
  rsiExit: 60,
};

export interface BTTrade {
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  returnPct: number;
  bars: number;
}

/** A reason to distrust the result, surfaced next to the metrics rather than
 * buried in a caveat nobody reads. `severity` drives the UI colour. */
export interface BTWarning {
  code:
    | "SHORT_SAMPLE"
    | "FEW_TRADES"
    | "LOW_EXPOSURE"
    | "UNDERPERFORMS_HOLD"
    | "SINGLE_REGIME"
    | "TUNED_PARAMS"
    | "LOOKAHEAD_SUSPECTED"
    | "COSTS_EXCLUDED";
  severity: "high" | "medium" | "info";
  message: string;
}

export interface BTDiagnostics {
  /** Sample length in calendar years (252 share trading days, or 365 crypto days, == 1). */
  years: number;
  /** Deepest peak-to-trough fall in buy & hold — proxies whether the window
   * contains a real bear market or only one benign regime. */
  holdMaxDrawdownPct: number;
  /** Structural re-check that bar i's decision used only bars 0..i. */
  lookaheadSafe: boolean;
  warnings: BTWarning[];
}

export interface BacktestResult {
  strategy: StrategyId;
  trades: BTTrade[];
  equity: { date: string; strat: number; hold: number }[];
  diagnostics: BTDiagnostics;
  metrics: {
    totalReturnPct: number;
    buyHoldReturnPct: number;
    cagr: number;
    trades: number;
    winRate: number;
    avgWinPct: number;
    avgLossPct: number;
    profitFactor: number | null;
    expectancyPct: number;
    maxDrawdownPct: number;
    exposurePct: number;
  };
}

interface Bar {
  date: string;
  close: number;
  high: number;
  low: number;
}

/** Build the desired-position array (true = long) per bar using only past+current
 * data, per strategy. */
function desiredPositions(
  bars: Bar[],
  strategy: StrategyId,
  p: BacktestParams,
): boolean[] {
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const want = new Array<boolean>(n).fill(false);

  if (strategy === "sma_cross") {
    const f = sma(closes, p.fast);
    const s = sma(closes, p.slow);
    for (let i = 0; i < n; i++) {
      want[i] = f[i] != null && s[i] != null && (f[i] as number) > (s[i] as number);
    }
    return want;
  }

  if (strategy === "rsi_reversal") {
    const r = rsi(closes, 14);
    let pos = false;
    for (let i = 0; i < n; i++) {
      const v = r[i];
      if (v == null) {
        want[i] = false;
        continue;
      }
      if (!pos && v < p.rsiBuy) pos = true; // buy oversold
      else if (pos && v > p.rsiExit) pos = false; // exit on strength
      want[i] = pos;
    }
    return want;
  }

  // signal: recompute the app's composite on the expanding window; long while the
  // action is (STRONG_)BUY. O(n^2) but fine for a single ticker.
  const MIN = 60;
  for (let i = 0; i < n; i++) {
    if (i < MIN) {
      want[i] = false;
      continue;
    }
    const slice = bars.slice(0, i + 1);
    const sig = computeSignal({
      ticker: "BT",
      name: "BT",
      closes: slice.map((b) => b.close),
      highs: slice.map((b) => b.high),
      lows: slice.map((b) => b.low),
    });
    want[i] = sig.action === "BUY" || sig.action === "STRONG_BUY";
  }
  return want;
}

/** Prove — rather than assert in a comment — that the decision at bar i does not
 * depend on bars after i. Recomputes the desired-position array on truncated
 * prefixes and checks the last element still matches the full-history run. Any
 * mismatch means a future bar leaked into a past decision, which is the single
 * most common way a backtest flatters itself.
 *
 * Sampled rather than exhaustive because the "signal" strategy is already O(n^2)
 * per call; a handful of spread-out probes catches a structural leak just as
 * reliably as checking all of them. */
export function verifyNoLookahead(
  bars: Bar[],
  strategy: StrategyId,
  p: BacktestParams,
  full: boolean[],
  samples = 6,
): boolean {
  const n = bars.length;
  if (n < 30) return true; // too short to say anything either way
  const first = Math.floor(n * 0.4); // skip indicator warm-up
  const span = n - 1 - first;
  if (span <= 0) return true;

  for (let k = 0; k < samples; k++) {
    const i = first + Math.floor((span * k) / Math.max(1, samples - 1));
    const prefix = desiredPositions(bars.slice(0, i + 1), strategy, p);
    if (prefix[i] !== full[i]) return false;
  }
  return true;
}

export function runBacktest(
  bars: Bar[],
  strategy: StrategyId,
  params: Partial<BacktestParams> = {},
  barsPerYear = 252,
): BacktestResult {
  const p = { ...DEFAULT_PARAMS, ...params };
  const n = bars.length;
  const want = desiredPositions(bars, strategy, p);

  let equity = 1;
  let hold = 1;
  const equityCurve: BacktestResult["equity"] = [];
  const trades: BTTrade[] = [];

  let inPos = false;
  let entryPrice = 0;
  let entryDate = "";
  let entryIdx = 0;
  let barsInPos = 0;
  let peak = 1;
  let maxDD = 0;

  for (let i = 1; i < n; i++) {
    // Position earns this bar's move if we were long coming into it (decided <= i-1).
    if (inPos) {
      equity *= bars[i].close / bars[i - 1].close;
      barsInPos++;
    }
    hold *= bars[i].close / bars[i - 1].close;
    peak = Math.max(peak, equity);
    maxDD = Math.max(maxDD, (peak - equity) / peak);
    equityCurve.push({ date: bars[i].date, strat: equity, hold });

    // Decide at this close (uses data through i — no look-ahead).
    const w = want[i];
    if (!inPos && w) {
      inPos = true;
      entryPrice = bars[i].close;
      entryDate = bars[i].date;
      entryIdx = i;
    } else if (inPos && !w) {
      inPos = false;
      trades.push({
        entryDate,
        entryPrice,
        exitDate: bars[i].date,
        exitPrice: bars[i].close,
        returnPct: (bars[i].close / entryPrice - 1) * 100,
        bars: i - entryIdx,
      });
    }
  }
  // Close any open trade at the last bar.
  if (inPos) {
    const lastBar = bars[n - 1];
    trades.push({
      entryDate,
      entryPrice,
      exitDate: lastBar.date,
      exitPrice: lastBar.close,
      returnPct: (lastBar.close / entryPrice - 1) * 100,
      bars: n - 1 - entryIdx,
    });
  }

  // Metrics
  const wins = trades.filter((t) => t.returnPct > 0);
  // Exact-0% trades are scratch, not losses (consistent with the trade journal,
  // which classifies on strict pnl>0 / pnl<0).
  const losses = trades.filter((t) => t.returnPct < 0);
  const sumWin = wins.reduce((s, t) => s + t.returnPct, 0);
  const sumLoss = Math.abs(losses.reduce((s, t) => s + t.returnPct, 0));
  const totalReturnPct = (equity - 1) * 100;
  const buyHoldReturnPct = (hold - 1) * 100;
  const years = n / barsPerYear;
  const cagr = years > 0 && equity > 0 ? (Math.pow(equity, 1 / years) - 1) * 100 : 0;

  const exposurePct = n > 1 ? (barsInPos / (n - 1)) * 100 : 0;

  // Deepest buy & hold fall in the window — if the market never really broke,
  // the strategy has not been tested against the thing that matters.
  let holdPeak = 0;
  let holdMaxDD = 0;
  for (const pt of equityCurve) {
    holdPeak = Math.max(holdPeak, pt.hold);
    if (holdPeak > 0) holdMaxDD = Math.max(holdMaxDD, (holdPeak - pt.hold) / holdPeak);
  }
  const holdMaxDrawdownPct = holdMaxDD * 100;

  const lookaheadSafe = verifyNoLookahead(bars, strategy, p, want);

  const warnings: BTWarning[] = [];
  if (!lookaheadSafe)
    warnings.push({
      code: "LOOKAHEAD_SUSPECTED",
      severity: "high",
      message:
        "A decision changed when future bars were removed — the result is using information it could not have had. Treat every metric here as invalid.",
    });
  if (years < 2)
    warnings.push({
      code: "SHORT_SAMPLE",
      severity: "high",
      message: `Only ${years.toFixed(1)} years of data. Under 2 years the metrics are noise, not evidence — a single good run can carry the whole result.`,
    });
  if (trades.length < 30)
    warnings.push({
      code: "FEW_TRADES",
      severity: trades.length < 10 ? "high" : "medium",
      message: `${trades.length} trade${trades.length === 1 ? "" : "s"}. Win rate, profit factor and expectancy need roughly 30+ before they mean anything.`,
    });
  if (exposurePct < 10 && trades.length > 0)
    warnings.push({
      code: "LOW_EXPOSURE",
      severity: "medium",
      message: `In the market only ${exposurePct.toFixed(1)}% of the time. The return comes from very few bars, so it rests on a handful of moves.`,
    });
  if (totalReturnPct < buyHoldReturnPct)
    warnings.push({
      code: "UNDERPERFORMS_HOLD",
      severity: "medium",
      message: `Buy & hold returned ${buyHoldReturnPct.toFixed(1)}% against the strategy's ${totalReturnPct.toFixed(1)}%. Doing nothing beat this.`,
    });
  if (holdMaxDrawdownPct < 20 && years >= 1)
    warnings.push({
      code: "SINGLE_REGIME",
      severity: "medium",
      message: `Buy & hold never fell more than ${holdMaxDrawdownPct.toFixed(1)}% in this window — the strategy has not been tested through a real drawdown.`,
    });
  const tuned =
    (strategy === "sma_cross" &&
      (p.fast !== DEFAULT_PARAMS.fast || p.slow !== DEFAULT_PARAMS.slow)) ||
    (strategy === "rsi_reversal" &&
      (p.rsiBuy !== DEFAULT_PARAMS.rsiBuy || p.rsiExit !== DEFAULT_PARAMS.rsiExit));
  if (tuned && years < 5)
    warnings.push({
      code: "TUNED_PARAMS",
      severity: "medium",
      message:
        "Non-default parameters on a window under 5 years. If these were chosen by trying combinations on this same data, the result is fitted to it — hold back a period you never looked at.",
    });
  warnings.push({
    code: "COSTS_EXCLUDED",
    severity: "info",
    message:
      "Excludes commission, slippage, spread, dividends and gap risk. Real returns are lower, and more so the more it trades.",
  });

  return {
    strategy,
    trades: trades.slice().reverse(),
    equity: equityCurve,
    diagnostics: { years, holdMaxDrawdownPct, lookaheadSafe, warnings },
    metrics: {
      totalReturnPct,
      buyHoldReturnPct,
      cagr,
      trades: trades.length,
      winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
      avgWinPct: wins.length ? sumWin / wins.length : 0,
      avgLossPct: losses.length ? -sumLoss / losses.length : 0,
      profitFactor: sumLoss > 0 ? sumWin / sumLoss : wins.length ? null : 0,
      expectancyPct: trades.length
        ? trades.reduce((s, t) => s + t.returnPct, 0) / trades.length
        : 0,
      maxDrawdownPct: maxDD * 100,
      exposurePct,
    },
  };
}
