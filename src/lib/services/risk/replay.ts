/** Historical replay + hypothetical shocks on TODAY's weights — pure.
 *
 * Replay: inside an episode window, for every entry day s and later day t,
 * book return = Σ w_k · (P_k,t / P_k,s − 1). The reported number is the worst
 * (s, t) pair — "bought on the worst day inside the episode, marked at the
 * worst later day". */

export interface Episode {
  id: string;
  name: string;
  /** Window start / end (inclusive, ISO). */
  from: string;
  to: string;
}

/** Historical windows replayed against the book. */
export const EPISODES: Episode[] = [
  { id: "dotcom", name: "Dot-com 2000–03", from: "1999-07-01", to: "2003-03-31" },
  { id: "gfc", name: "GFC 2007–09", from: "2007-01-01", to: "2009-06-30" },
  { id: "y2018", name: "2018 Q4 sell-off", from: "2018-01-01", to: "2019-01-31" },
  { id: "covid", name: "COVID 2020", from: "2020-01-01", to: "2020-06-30" },
  { id: "y2022", name: "2022 rate shock", from: "2021-10-01", to: "2023-03-31" },
  { id: "y2024", name: "2024–25 tariff shock", from: "2024-06-01", to: "2025-06-30" },
];

export interface WorstPair {
  /** Grid index of the entry day and of the trough day. */
  entry: number;
  trough: number;
  /** Book return entry → trough (fraction, ≤ 0; 0 if the book never fell). */
  bookReturn: number;
  /** Per-line return contribution w_k · (P_k,t / P_k,s − 1), same order as input. */
  contrib: number[];
}

/**
 * Worst entry→trough pair.
 * @param M  lines × days matrix of positive values (no gaps — the caller
 *           resolves proxies / flat fills before calling)
 * @param w  weight per line as a fraction of book value
 */
export function worstEntryToTrough(M: number[][], w: number[]): WorstPair {
  const K = M.length;
  const D = K ? M[0].length : 0;
  const none: WorstPair = { entry: 0, trough: 0, bookReturn: 0, contrib: new Array(K).fill(0) };
  if (K === 0 || D < 2) return none;

  // days × lines, contiguous, for cache-friendly inner loops.
  const T = new Float64Array(D * K);
  for (let k = 0; k < K; k++) for (let d = 0; d < D; d++) T[d * K + k] = M[k][d];
  const wsum = w.reduce((a, b) => a + b, 0);
  const c = new Float64Array(K);

  let best = 0;
  let bi = 0;
  let bj = 0;
  for (let i = 0; i < D - 1; i++) {
    for (let k = 0; k < K; k++) c[k] = w[k] / T[i * K + k];
    for (let j = i + 1; j < D; j++) {
      let v = 0;
      const base = j * K;
      for (let k = 0; k < K; k++) v += c[k] * T[base + k];
      const r = v - wsum;
      if (r < best) {
        best = r;
        bi = i;
        bj = j;
      }
    }
  }
  if (best === 0) return none;
  const contrib = w.map((wk, k) => wk * (M[k][bj] / M[k][bi] - 1));
  return { entry: bi, trough: bj, bookReturn: best, contrib };
}

/** Hypothetical: a % shock per sleeve (e.g. { "Large companies": -30 }). Lines in
 * sleeves without a shock are unchanged. Returns the return contribution per line. */
export function sleeveShock(
  lines: { sleeve: string; weight: number }[],
  shocksPct: Record<string, number>,
): number[] {
  return lines.map((l) => {
    const s = shocksPct[l.sleeve];
    return Number.isFinite(s) ? l.weight * (s / 100) : 0;
  });
}

/** USD moves `pct` against the base currency, every other currency unchanged vs the base:
 * a line's base-currency value moves by pct × its USD share of underlying. */
export function currencyShock(
  lines: { weight: number; usdShare: number }[],
  pct: number,
): number[] {
  return lines.map((l) => l.weight * l.usdShare * (pct / 100));
}
