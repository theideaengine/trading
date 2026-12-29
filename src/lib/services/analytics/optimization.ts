// Portfolio optimization.
// Python uses scipy.optimize SLSQP; there is no trusted pure-JS SLSQP, so this
// uses projected-gradient descent/ascent with Euclidean projection onto the
// probability simplex (long-only, weights sum to 1, 0<=w<=1). For the small
// asset counts here (2-15) this converges in milliseconds. Weights may differ
// from scipy at the 2nd-3rd decimal when the box constraint binds — acceptable
// for a research tool; the method is labeled in the UI.

const TRADING_DAYS = 252;

export interface PortfolioStats {
  return: number; // % annualized
  volatility: number; // % annualized
  sharpe: number;
}

export interface OptimizationResult {
  tickers: string[];
  maxSharpe: PortfolioStats & { weights: Record<string, number> };
  minVolatility: PortfolioStats & { weights: Record<string, number> };
  equalWeight: PortfolioStats;
  frontier: Array<{ return: number; volatility: number }>;
  method: string;
}

const round = (x: number, dp: number) => {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
};

function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** Sample covariance matrix (ddof=1), matching pandas DataFrame.cov(). */
function covariance(returns: number[][]): number[][] {
  const n = returns.length; // assets
  const T = returns[0]?.length ?? 0; // observations
  const means = returns.map(mean);
  const cov: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      let s = 0;
      for (let t = 0; t < T; t++) {
        s += (returns[i][t] - means[i]) * (returns[j][t] - means[j]);
      }
      const c = T > 1 ? s / (T - 1) : 0;
      cov[i][j] = c;
      cov[j][i] = c;
    }
  }
  return cov;
}

/** Euclidean projection of v onto the simplex {w >= 0, sum w = 1}. */
function projectSimplex(v: number[]): number[] {
  const n = v.length;
  const u = [...v].sort((a, b) => b - a);
  let cssv = 0;
  let theta = 0;
  for (let i = 0; i < n; i++) {
    cssv += u[i];
    const t = (cssv - 1) / (i + 1);
    if (u[i] - t > 0) {
      theta = t;
    }
  }
  return v.map((x) => Math.max(x - theta, 0));
}

function matVec(m: number[][], v: number[]): number[] {
  return m.map((row) => row.reduce((a, x, j) => a + x * v[j], 0));
}

function dot(a: number[], b: number[]): number {
  return a.reduce((s, x, i) => s + x * b[i], 0);
}

interface Annualized {
  meanAnn: number[];
  covAnn: number[][];
  trace: number;
}

function annualize(returns: number[][], periods: number): Annualized {
  const meanAnn = returns.map((r) => mean(r) * periods);
  const covDaily = covariance(returns);
  const n = covDaily.length;
  // Annualize + ridge regularization to avoid singular covariance.
  let trace = 0;
  for (let i = 0; i < n; i++) trace += covDaily[i][i] * periods;
  const ridge = (trace / n) * 1e-6;
  const covAnn = covDaily.map((row, i) =>
    row.map((c, j) => c * periods + (i === j ? ridge : 0)),
  );
  return { meanAnn, covAnn, trace };
}

function stats(
  w: number[],
  a: Annualized,
  riskFree: number,
): PortfolioStats {
  const ret = dot(w, a.meanAnn);
  const variance = dot(w, matVec(a.covAnn, w));
  const vol = Math.sqrt(Math.max(variance, 0));
  const sharpe = vol > 0 ? (ret - riskFree) / vol : 0;
  return { return: ret, volatility: vol, sharpe };
}

const ITERS = 8000;

/**
 * The portfolio with the least `variance − tilt × return` (tilt 0 = minimum variance). Accelerated projected
 * gradient: the problem is convex and the step 1 / (2 × trace) is never too long, so it converges. Walking the tilt
 * up traces the efficient frontier from the minimum-variance portfolio to the asset with the highest return.
 */
function tilted(a: Annualized, tilt: number): number[] {
  const n = a.meanAnn.length;
  const step = 1 / (2 * (a.trace || 1));
  let w: number[] = new Array(n).fill(1 / n);
  let y = w;
  let t = 1;
  for (let k = 0; k < ITERS; k++) {
    const grad = matVec(a.covAnn, y).map((x, i) => 2 * x - tilt * a.meanAnn[i]);
    const next = projectSimplex(y.map((x, i) => x - step * grad[i]));
    const tNext = (1 + Math.sqrt(1 + 4 * t * t)) / 2;
    // Restart the momentum when it points uphill.
    const uphill = dot(grad, next.map((x, i) => x - w[i])) > 0;
    y = uphill ? next : next.map((x, i) => x + ((t - 1) / tNext) * (x - w[i]));
    t = uphill ? 1 : tNext;
    w = next;
  }
  return w;
}

/** The smallest tilt at which everything sits in the highest-return asset. */
function fullTilt(a: Annualized): number {
  const best = a.meanAnn.indexOf(Math.max(...a.meanAnn));
  return a.meanAnn.reduce((top, m, j) => {
    const gain = a.meanAnn[best] - m;
    return gain > 1e-9 ? Math.max(top, (2 * (a.covAnn[best][best] - a.covAnn[best][j])) / gain) : top;
  }, 0);
}

function maxSharpe(a: Annualized, riskFree: number): number[] {
  const n = a.meanAnn.length;
  const starts: number[][] = [new Array(n).fill(1 / n)];
  // a few deterministic corner-biased starts for robustness
  for (let i = 0; i < Math.min(n, 4); i++) {
    const s = new Array(n).fill(0.1 / n);
    s[i] = 1 - 0.1 + 0.1 / n;
    starts.push(projectSimplex(s));
  }

  let best: number[] = starts[0];
  let bestSharpe = -Infinity;
  const eps = 1e-5;

  for (const start of starts) {
    let w = [...start];
    for (let k = 0; k < ITERS; k++) {
      const base = stats(w, a, riskFree).sharpe;
      // numerical gradient of Sharpe
      const grad = new Array(n).fill(0);
      for (let i = 0; i < n; i++) {
        const wp = [...w];
        wp[i] += eps;
        grad[i] = (stats(wp, a, riskFree).sharpe - base) / eps;
      }
      const norm = Math.sqrt(dot(grad, grad)) || 1;
      const step = 0.02 * (1 - k / ITERS); // decaying
      w = projectSimplex(w.map((x, i) => x + (step * grad[i]) / norm));
    }
    const sh = stats(w, a, riskFree).sharpe;
    if (sh > bestSharpe) {
      bestSharpe = sh;
      best = w;
    }
  }
  return best;
}

function weightsRecord(
  tickers: string[],
  w: number[],
): Record<string, number> {
  const out: Record<string, number> = {};
  tickers.forEach((t, i) => (out[t] = round(w[i] * 100, 1)));
  return out;
}

/**
 * Optimize a basket. `returns` is the aligned daily-returns matrix
 * (returns[i] = series for tickers[i]).
 */
export function optimizePortfolio(
  tickers: string[],
  returns: number[][],
  riskFree = 0.04,
  frontierPoints = 50,
  periods = TRADING_DAYS,
): OptimizationResult {
  const a = annualize(returns, periods);
  const n = tickers.length;

  const msW = maxSharpe(a, riskFree);
  const mvW = tilted(a, 0);
  const eqW = new Array(n).fill(1 / n);

  const msS = stats(msW, a, riskFree);
  const mvS = stats(mvW, a, riskFree);
  const eqS = stats(eqW, a, riskFree);

  const top = fullTilt(a);
  const frontier: Array<{ return: number; volatility: number }> = [];
  for (let i = 0; i < frontierPoints; i++) {
    const share = frontierPoints > 1 ? i / (frontierPoints - 1) : 0;
    const s = stats(tilted(a, top * share * share), a, riskFree);
    frontier.push({
      return: round(s.return * 100, 2),
      volatility: round(s.volatility * 100, 2),
    });
  }

  return {
    tickers,
    maxSharpe: {
      weights: weightsRecord(tickers, msW),
      return: round(msS.return * 100, 2),
      volatility: round(msS.volatility * 100, 2),
      sharpe: round(msS.sharpe, 3),
    },
    minVolatility: {
      weights: weightsRecord(tickers, mvW),
      return: round(mvS.return * 100, 2),
      volatility: round(mvS.volatility * 100, 2),
      sharpe: round(mvS.sharpe, 3),
    },
    equalWeight: {
      return: round(eqS.return * 100, 2),
      volatility: round(eqS.volatility * 100, 2),
      sharpe: round(eqS.sharpe, 3),
    },
    frontier,
    method: "projected-gradient (long-only); may differ slightly from SLSQP",
  };
}
