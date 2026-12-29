/** Portfolio return maths — money-weighted (XIRR), time-weighted (chain-linked
 * over daily snapshots) and drawdown. Pure — no I/O. Amounts are in the base currency; dates are
 * YYYY-MM-DD or Date. Measurement of the past, never a forecast. */

export interface DatedAmount {
  date: string | Date;
  amount: number;
}

const DAY_MS = 86_400_000;

function dayOf(d: string | Date): string {
  return (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
}
function ms(d: string | Date): number {
  return Date.parse(`${dayOf(d)}T00:00:00Z`);
}

/** Net present value at annual rate `r` (actual/365, compounding from the first flow). */
export function xnpv(r: number, flows: DatedAmount[]): number {
  if (!flows.length) return 0;
  const t0 = Math.min(...flows.map((f) => ms(f.date)));
  let s = 0;
  for (const f of flows) {
    const years = (ms(f.date) - t0) / DAY_MS / 365;
    s += f.amount / Math.pow(1 + r, years);
  }
  return s;
}

/**
 * Annual internal rate of return of dated flows (investor view: money in = −,
 * money out / terminal value = +). Newton from 10 %, with a bisection fallback
 * on (−0.9999, 10]. Null when there is no sign change, no time span, or no root.
 */
export function xirr(flows: DatedAmount[]): number | null {
  const fs = flows.filter((f) => Number.isFinite(f.amount) && f.amount !== 0 && Number.isFinite(ms(f.date)));
  if (fs.length < 2) return null;
  const hasPos = fs.some((f) => f.amount > 0);
  const hasNeg = fs.some((f) => f.amount < 0);
  if (!hasPos || !hasNeg) return null;
  const times = fs.map((f) => ms(f.date));
  if (Math.max(...times) === Math.min(...times)) return null;

  const f = (r: number) => xnpv(r, fs);
  const LO = -0.9999;
  const HI = 10;

  // Newton.
  let r = 0.1;
  for (let i = 0; i < 60; i++) {
    const v = f(r);
    if (Math.abs(v) < 1e-9) return r;
    const h = 1e-6;
    const d = (f(r + h) - v) / h;
    if (!Number.isFinite(d) || d === 0) break;
    const next = r - v / d;
    if (!Number.isFinite(next) || next <= LO || next > HI) break;
    if (Math.abs(next - r) < 1e-10) return next;
    r = next;
  }

  // Bisection on a bracket found by scanning.
  let lo = LO;
  let hi = HI;
  let flo = f(lo);
  let fhi = f(hi);
  if (!(flo * fhi < 0)) {
    // Scan for a sign change on a coarse grid.
    const grid = [-0.99, -0.9, -0.7, -0.5, -0.3, -0.1, 0, 0.1, 0.3, 0.6, 1, 2, 5, 10];
    let found = false;
    for (let i = 1; i < grid.length; i++) {
      const a = f(grid[i - 1]);
      const b = f(grid[i]);
      if (a * b <= 0 && Number.isFinite(a) && Number.isFinite(b)) {
        lo = grid[i - 1];
        hi = grid[i];
        flo = a;
        fhi = b;
        found = true;
        break;
      }
    }
    if (!found) return null;
  }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.abs(fm) < 1e-9 || hi - lo < 1e-12) return mid;
    if (flo * fm < 0) {
      hi = mid;
      fhi = fm;
    } else {
      lo = mid;
      flo = fm;
    }
  }
  void fhi;
  return (lo + hi) / 2;
}

export interface ExternalFlow {
  date: string | Date;
  /** Deposit +, withdrawal −, base currency. */
  amount: number;
}

/** A window shorter than this is never annualised (a 3-week +2 % is not "+40 % a year"). */
export const MIN_ANNUALISE_DAYS = 365;

export interface MwrResult {
  /** XIRR a year — only when the flows span at least a year, else null. */
  annualizedPct: number | null;
  /** Money-weighted return over the whole span (not annualised). */
  periodPct: number | null;
  /** Calendar days from the first flow to the NAV date. */
  spanDays: number;
  /** Date of the first flow used. */
  since: string | null;
  flows: number;
}

/**
 * Money-weighted return "since first flow": external flows (deposit = money in) plus
 * today's NAV as the terminal value. Span ≥ 1 year → XIRR (annual) and its period
 * equivalent. Shorter → Modified Dietz period return only (start value 0, each flow
 * weighted by the share of the span it was invested) — never annualised.
 */
export function mwrFromFlows(flows: ExternalFlow[], nav: number, navDate: string | Date): MwrResult {
  const navDay = dayOf(navDate);
  const used = flows.filter((f) => Number.isFinite(f.amount) && f.amount !== 0 && dayOf(f.date) <= navDay);
  if (!used.length) return { annualizedPct: null, periodPct: null, spanDays: 0, since: null, flows: 0 };
  const since = used.map((f) => dayOf(f.date)).sort()[0];
  const spanDays = Math.round((ms(navDay) - ms(since)) / DAY_MS);
  if (spanDays >= MIN_ANNUALISE_DAYS) {
    const dated: DatedAmount[] = used.map((f) => ({ date: dayOf(f.date), amount: -f.amount }));
    dated.push({ date: navDay, amount: nav });
    const r = xirr(dated);
    return {
      annualizedPct: r === null ? null : r * 100,
      periodPct: r === null ? null : (Math.pow(1 + r, spanDays / 365) - 1) * 100,
      spanDays,
      since,
      flows: used.length,
    };
  }
  // Modified Dietz. A same-day span has no time to weight by → treat every flow as full weight.
  let net = 0;
  let weighted = 0;
  for (const f of used) {
    const w = spanDays > 0 ? (ms(navDay) - ms(f.date)) / DAY_MS / spanDays : 1;
    net += f.amount;
    weighted += w * f.amount;
  }
  const periodPct = weighted > 0 ? ((nav - net) / weighted) * 100 : null;
  return { annualizedPct: null, periodPct, spanDays, since, flows: used.length };
}

/**
 * Each point with the money that came in or went out since the point before it. Snapshots are only taken when the app
 * is opened, so a deposit on a day without one belongs to the next snapshot. So does a deposit dated on a snapshot day
 * but recorded after that snapshot was taken (`takenAt`, `recordedAt`): it is not in that day's value. Flows up to the
 * first point are already inside its value.
 */
export function withFlows<T extends { date: string | Date; takenAt?: Date | null }>(
  points: T[],
  flows: Array<ExternalFlow & { recordedAt?: Date | null }>,
): (T & { cashFlow: number })[] {
  const sorted = [...points].sort((a, b) => (dayOf(a.date) < dayOf(b.date) ? -1 : 1));
  const sums = sorted.map(() => 0);
  for (const f of flows) {
    const day = dayOf(f.date);
    let at = sorted.findIndex((p) => dayOf(p.date) >= day);
    if (at < 0) continue;
    const takenAt = sorted[at].takenAt;
    if (dayOf(sorted[at].date) === day && takenAt && f.recordedAt && f.recordedAt > takenAt) at++;
    if (at > 0 && at < sorted.length) sums[at] += f.amount;
  }
  return sorted.map((p, i) => ({ ...p, cashFlow: sums[i] }));
}

export interface SnapshotPoint {
  date: string | Date;
  value: number;
  /** External flow booked on that date (deposit +, withdrawal −), base currency. */
  cashFlow: number;
}

export interface TwrResult {
  totalPct: number | null;
  /** Only when the snapshots span at least a year (MIN_ANNUALISE_DAYS), else null. */
  annualizedPct: number | null;
  periods: number;
}

/**
 * Chain-linked time-weighted return over snapshots: each sub-period return is
 * (V_t − CF_t) / V_{t−1} − 1 (the flow is assumed to land at the start of day t,
 * so it is neither gain nor loss). A sub-period whose previous value is ≤ 0 is
 * skipped. Annualised over the calendar span only when it is at least a year.
 */
export function twr(points: SnapshotPoint[]): TwrResult {
  const ps = [...points]
    .filter((p) => Number.isFinite(p.value))
    .sort((a, b) => (dayOf(a.date) < dayOf(b.date) ? -1 : 1));
  if (ps.length < 2) return { totalPct: null, annualizedPct: null, periods: 0 };
  let growth = 1;
  let periods = 0;
  for (let i = 1; i < ps.length; i++) {
    const prev = ps[i - 1].value;
    if (!(prev > 0)) continue;
    const r = (ps[i].value - (ps[i].cashFlow || 0)) / prev;
    if (!Number.isFinite(r) || r <= 0) continue;
    growth *= r;
    periods++;
  }
  if (!periods) return { totalPct: null, annualizedPct: null, periods: 0 };
  const totalPct = (growth - 1) * 100;
  const days = (ms(ps[ps.length - 1].date) - ms(ps[0].date)) / DAY_MS;
  const annualizedPct = days >= MIN_ANNUALISE_DAYS ? (Math.pow(growth, 365 / days) - 1) * 100 : null;
  return { totalPct, annualizedPct, periods };
}

export interface BookSnapshot {
  portfolioId: string;
  date: string | Date;
  totalValue: number;
  cashFlow: number;
  /** When the value was taken (the snapshot's last write). */
  takenAt?: Date | null;
}

/** Total per date across books; a date missing any book that has snapshots is skipped. */
export function aggregateByDate(rows: BookSnapshot[], bookIds: string[]): (SnapshotPoint & { takenAt?: Date })[] {
  const present = new Set(rows.map((r) => r.portfolioId));
  const required = bookIds.filter((id) => present.has(id));
  const byDate = new Map<string, Map<string, BookSnapshot>>();
  for (const r of rows) {
    const d = dayOf(r.date);
    const m = byDate.get(d) ?? new Map<string, BookSnapshot>();
    m.set(r.portfolioId, r);
    byDate.set(d, m);
  }
  const out: SnapshotPoint[] = [];
  for (const d of [...byDate.keys()].sort()) {
    const m = byDate.get(d)!;
    if (required.some((id) => !m.has(id))) continue;
    let value = 0;
    let cashFlow = 0;
    let takenAt: Date | null = null;
    for (const id of required) {
      const s = m.get(id)!;
      value += s.totalValue;
      cashFlow += s.cashFlow || 0;
      if (s.takenAt && (!takenAt || s.takenAt < takenAt)) takenAt = s.takenAt;
    }
    out.push({ date: d, value, cashFlow, ...(takenAt ? { takenAt } : {}) });
  }
  return out;
}

export interface DrawdownPoint {
  date: string;
  value: number;
  peak: number;
  drawdownPct: number;
}

export interface DrawdownResult {
  series: DrawdownPoint[];
  current: { drawdownPct: number; peakDate: string | null; peakValue: number; daysSincePeak: number };
  max: { drawdownPct: number; peakDate: string | null; troughDate: string | null };
  /** First date in the series ("history starts …"). */
  start: string | null;
}

/** Falls are measured with deposits and withdrawals (`cashFlow`) taken out: taking money out is not a loss. */
export function drawdownSeries(points: { date: string | Date; value: number; cashFlow?: number }[]): DrawdownResult {
  const ps = [...points]
    .filter((p) => Number.isFinite(p.value))
    .sort((a, b) => (dayOf(a.date) < dayOf(b.date) ? -1 : 1));
  const series: DrawdownPoint[] = [];
  let peak = -Infinity;
  let peakDate: string | null = null;
  let maxDd = 0;
  let maxPeakDate: string | null = null;
  let maxTroughDate: string | null = null;
  // The value with the flows taken out, chained day by day, in the units of the first value.
  let index = 0;
  let previous = 0;
  let indexPeak = -Infinity;
  for (const p of ps) {
    const d = dayOf(p.date);
    const growth = previous > 0 ? (p.value - (p.cashFlow || 0)) / previous : null;
    if (growth === null) index = p.value;
    else if (growth > 0) index *= growth;
    previous = p.value;
    if (index > indexPeak) {
      indexPeak = index;
      peak = p.value;
      peakDate = d;
    }
    const dd = indexPeak > 0 ? ((index - indexPeak) / indexPeak) * 100 : 0;
    series.push({ date: d, value: p.value, peak, drawdownPct: dd });
    if (dd < maxDd) {
      maxDd = dd;
      maxPeakDate = peakDate;
      maxTroughDate = d;
    }
  }
  const last = series[series.length - 1];
  const daysSincePeak = last && peakDate ? Math.round((ms(last.date) - ms(peakDate)) / DAY_MS) : 0;
  return {
    series,
    current: {
      drawdownPct: last ? last.drawdownPct : 0,
      peakDate,
      peakValue: Number.isFinite(peak) ? peak : 0,
      daysSincePeak,
    },
    max: { drawdownPct: maxDd, peakDate: maxPeakDate, troughDate: maxTroughDate },
    start: series.length ? series[0].date : null,
  };
}
