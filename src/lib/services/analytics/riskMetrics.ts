// Risk metrics: pure array math.
// Validated to match the Python --json output (annualized with 252 trading days).

const TRADING_DAYS = 252;

export interface RiskMetrics {
  annual_return: number; // %
  annual_volatility: number; // %
  sharpe_ratio: number;
  sortino_ratio: number;
  var_95_daily: number; // %
  cvar_95_daily: number; // %
  max_drawdown: number; // %
  win_rate: number; // %
  trading_days: number;
}

function mean(xs: number[]): number {
  if (xs.length === 0) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Sample standard deviation (ddof=1), matching pandas Series.std(). */
function std(xs: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const m = mean(xs);
  const variance = xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  return Math.sqrt(variance);
}

/**
 * numpy.percentile with default linear interpolation between ranks.
 * p in [0,100].
 */
function percentile(xs: number[], p: number): number {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const rank = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const frac = rank - lower;
  if (lower + 1 >= sorted.length) return sorted[lower];
  return sorted[lower] + frac * (sorted[lower + 1] - sorted[lower]);
}

const round = (x: number, dp: number) => {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
};

/**
 * Compute risk metrics for a daily-return series. Returns the same fields as the tests expect.
 */
export function computeRiskMetrics(
  returns: number[],
  riskFreeRate = 0.04,
  periods = TRADING_DAYS,
): RiskMetrics {
  const n = returns.length;
  const annualReturn = mean(returns) * periods;
  const annualVol = std(returns) * Math.sqrt(periods);

  const sharpe =
    annualVol > 0 ? (annualReturn - riskFreeRate) / annualVol : 0;

  // Downside deviation against the target (the daily risk-free rate), over all returns.
  const target = riskFreeRate / periods;
  const downsideStd = n > 0 ? Math.sqrt((returns.reduce((s, r) => s + Math.min(0, r - target) ** 2, 0) / n) * periods) : 0;
  const sortino =
    downsideStd > 0 ? (annualReturn - riskFreeRate) / downsideStd : 0;

  const var95 = percentile(returns, 5);
  const tail = returns.filter((r) => r <= var95);
  const cvar95 = tail.length > 0 ? mean(tail) : var95;

  // Maximum drawdown over the cumulative product curve.
  let cum = 1;
  let peak = 1;
  let maxDrawdown = 0;
  for (const r of returns) {
    cum *= 1 + r;
    if (cum > peak) peak = cum;
    const dd = (cum - peak) / peak;
    if (dd < maxDrawdown) maxDrawdown = dd;
  }

  const winRate = n > 0 ? returns.filter((r) => r > 0).length / n : 0;

  return {
    annual_return: round(annualReturn * 100, 2),
    annual_volatility: round(annualVol * 100, 2),
    sharpe_ratio: round(sharpe, 3),
    sortino_ratio: round(sortino, 3),
    var_95_daily: round(var95 * 100, 3),
    cvar_95_daily: round(cvar95 * 100, 3),
    max_drawdown: round(maxDrawdown * 100, 2),
    win_rate: round(winRate * 100, 1),
    trading_days: n,
  };
}
