/** Journal metrics: R-multiples, R-expectancy and excursions (MAE/MFE) of a
 * closed round-trip. Pure — no I/O. Process review of PAST trades only. */

export type Direction = "long" | "short";

export interface DailyBar {
  date: string; // YYYY-MM-DD
  high: number;
  low: number;
  close: number;
}

/** Risk per share implied by the planned stop; null when the stop is missing
 * or on the wrong side of the entry (it would not limit the loss). */
export function riskPerShare(entry: number, stop: number | null | undefined, dir: Direction): number | null {
  if (stop == null || !Number.isFinite(stop) || !(entry > 0)) return null;
  const r = dir === "long" ? entry - stop : stop - entry;
  return r > 0 ? r : null;
}

/** R-multiple of a round-trip: result per share ÷ planned risk per share. */
export function rMultiple(
  entry: number,
  exit: number,
  stop: number | null | undefined,
  dir: Direction,
): number | null {
  const risk = riskPerShare(entry, stop, dir);
  if (risk == null) return null;
  const move = dir === "long" ? exit - entry : entry - exit;
  return move / risk;
}

/** Mean R over the trades that had a stop (null when none did). */
export function rExpectancy(rs: (number | null | undefined)[]): { avgR: number | null; count: number } {
  const xs = rs.filter((r): r is number => r != null && Number.isFinite(r));
  return { avgR: xs.length ? xs.reduce((s, r) => s + r, 0) / xs.length : null, count: xs.length };
}

export interface Excursions {
  /** Max adverse excursion from the entry, percent (≤ 0). */
  maePct: number;
  /** Max favourable excursion from the entry, percent (≥ 0). */
  mfePct: number;
  maeR: number | null;
  mfeR: number | null;
  /** Share of the best available move that was kept, percent (null without a favourable move). */
  capturePct: number | null;
  bars: number;
}

/** Bars from the entry day through the exit day, inclusive (dates as YYYY-MM-DD). */
export function holdBars(bars: DailyBar[], entryDay: string, exitDay: string): DailyBar[] {
  return bars.filter((b) => b.date >= entryDay && b.date <= exitDay);
}

/**
 * MAE/MFE over the hold, measured from the actual fill. Daily bars cannot order
 * the moves inside one bar, so the entry and exit days count in full (the
 * conservative reading). Null when no bar falls inside the hold (data gap).
 */
export function excursions(
  bars: DailyBar[],
  entry: number,
  dir: Direction,
  opts: { entryDay: string; exitDay: string; exit?: number; stop?: number | null },
): Excursions | null {
  const hold = holdBars(bars, opts.entryDay, opts.exitDay);
  if (!hold.length || !(entry > 0)) return null;
  const hi = Math.max(...hold.map((b) => b.high));
  const lo = Math.min(...hold.map((b) => b.low));
  const favourable = dir === "long" ? hi - entry : entry - lo;
  const adverse = dir === "long" ? lo - entry : entry - hi;
  const mfePct = Math.max(0, (favourable / entry) * 100);
  const maePct = Math.min(0, (adverse / entry) * 100);
  const risk = riskPerShare(entry, opts.stop, dir);
  let capturePct: number | null = null;
  if (opts.exit != null && mfePct > 0.05) {
    const kept = ((dir === "long" ? opts.exit - entry : entry - opts.exit) / entry) * 100;
    capturePct = Math.max(0, (kept / mfePct) * 100);
  }
  return {
    maePct,
    mfePct,
    maeR: risk ? Math.min(0, adverse) / risk : null,
    mfeR: risk ? Math.max(0, favourable) / risk : null,
    capturePct,
    bars: hold.length,
  };
}

/** Round-trip ↔ journal entry key: portfolio, ticker, entry instant, direction. */
export function signature(portfolioId: string, ticker: string, entryDate: string | Date, direction: Direction): string {
  const iso = (entryDate instanceof Date ? entryDate : new Date(entryDate)).toISOString();
  return `${portfolioId}|${ticker.toUpperCase()}|${iso}|${direction}`;
}

/** Tag normalisation: trimmed, lower-case, de-duplicated, max 12. */
export function normaliseTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const v = t.trim().toLowerCase();
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 12);
}
