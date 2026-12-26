/** Book-level concentration + risk-decomposition maths — pure.
 *
 * Risk contribution (Euler): RC_i = w_i · (Σw)_i / (wᵀΣw). The RCs sum to 1,
 * so each is "share of the book's variance" — the number that shows a 32%
 * money weight carrying well over half the risk. */

export interface RiskDecomposition {
  /** Annualised book volatility (fraction). */
  vol: number;
  /** Share of book variance per asset; sums to 1 when vol > 0. */
  rc: number[];
  /** Standalone annualised vol per asset. */
  assetVol: number[];
}

export function riskDecomposition(w: number[], C: number[][]): RiskDecomposition {
  const k = w.length;
  const Cw = new Array(k).fill(0);
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) Cw[i] += C[i][j] * w[j];
  let v = 0;
  for (let i = 0; i < k; i++) v += w[i] * Cw[i];
  const assetVol = C.map((row, i) => Math.sqrt(Math.max(0, row[i])));
  if (!(v > 0)) return { vol: 0, rc: new Array(k).fill(0), assetVol };
  return { vol: Math.sqrt(v), rc: w.map((wi, i) => (wi * Cw[i]) / v), assetVol };
}

/** Herfindahl index of the absolute weights (normalised to sum to 1). */
export function hhi(w: number[]): number {
  const a = w.map((x) => Math.abs(x));
  const s = a.reduce((p, c) => p + c, 0);
  if (!(s > 0)) return 0;
  return a.reduce((p, c) => p + (c / s) ** 2, 0);
}

/** Effective number of lines by weight: 1 / HHI. */
export function effectiveByWeight(w: number[]): number {
  const h = hhi(w);
  return h > 0 ? 1 / h : 0;
}

/** Effective number of independent bets by risk: 1 / Σ RC². */
export function effectiveByRisk(rc: number[]): number {
  const s = rc.reduce((p, c) => p + c * c, 0);
  return s > 0 ? 1 / s : 0;
}

/** Diversification ratio: Σ |w_i| σ_i / σ_book. DR² ≈ number of independent bets. */
export function diversificationRatio(w: number[], C: number[][]): number {
  const { vol, assetVol } = riskDecomposition(w, C);
  if (!(vol > 0)) return 0;
  return w.reduce((p, wi, i) => p + Math.abs(wi) * assetVol[i], 0) / vol;
}

/** Collapse an asset-level covariance to group level for weights w:
 * group returns are Σ_{i∈g} w_i r_i / W_g, so the group covariance is exact. */
export function groupCovariance(
  w: number[],
  C: number[][],
  groupOf: number[],
  groups: number,
): { wg: number[]; Cg: number[][] } {
  const wg = new Array(groups).fill(0);
  for (let i = 0; i < w.length; i++) wg[groupOf[i]] += w[i];
  const Cg: number[][] = Array.from({ length: groups }, () => new Array(groups).fill(0));
  for (let i = 0; i < w.length; i++) {
    for (let j = 0; j < w.length; j++) {
      const gi = groupOf[i];
      const gj = groupOf[j];
      if (wg[gi] === 0 || wg[gj] === 0) continue;
      Cg[gi][gj] += (w[i] / wg[gi]) * (w[j] / wg[gj]) * C[i][j];
    }
  }
  return { wg, Cg };
}
