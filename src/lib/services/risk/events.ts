/** Events view — earnings and dividends over the next 12 months, with the
 * amounts at stake. Pure: works on the loaded book + event_cache payloads +
 * price series. Facts and arithmetic only.
 *
 * Past earnings dates: SEC EDGAR 8-K item 2.02 acceptance times (US filers),
 * else Yahoo's last four report dates. The one-day move is measured from the
 * last close before the news to the first close after it:
 *   before the open / during the session → that day's close vs the prior close;
 *   after the close → the next trading day's close vs that day's close. */

import type { BookLine } from "./book";
import type { EventPayload, LoadedSeries } from "./data";
import { instrumentFor } from "./instruments";
import { type Series, addDays, asOfIndex, unitValue } from "./series";

export type Session = "pre" | "during" | "post";

export interface ReportTime {
  /** New York calendar date of the release. */
  etDate: string;
  session: Session;
}

const ET = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** UTC instant → New York date + minutes after midnight. */
export function toEt(isoUtc: string): { date: string; minutes: number } | null {
  const t = Date.parse(isoUtc);
  if (!Number.isFinite(t)) return null;
  const parts = Object.fromEntries(ET.formatToParts(new Date(t)).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export function sessionOf(minutes: number): Session {
  if (minutes < 9 * 60 + 30) return "pre";
  if (minutes >= 16 * 60) return "post";
  return "during";
}

export function reportFromUtc(isoUtc: string): ReportTime | null {
  const e = toEt(isoUtc);
  return e ? { etDate: e.date, session: sessionOf(e.minutes) } : null;
}

/** Collapse releases closer than `minGapDays`, keeping the LATER one — item
 * 2.02 is also used for pre-announcements and (Tesla) delivery numbers, which
 * come a few weeks before the quarter's results. */
export function clusterReports(reports: ReportTime[], minGapDays = 45): ReportTime[] {
  const sorted = [...reports].sort((a, b) => (a.etDate < b.etDate ? -1 : 1));
  const out: ReportTime[] = [];
  for (const r of sorted) {
    const prev = out[out.length - 1];
    if (prev && Date.parse(`${r.etDate}T00:00:00Z`) - Date.parse(`${prev.etDate}T00:00:00Z`) < minGapDays * 86_400_000) {
      out[out.length - 1] = r;
    } else out.push(r);
  }
  return out;
}

/** One-day price reaction per report on a daily (exchange-local) series. */
export function earningsMoves(s: Series, reports: ReportTime[]): { date: string; move: number }[] {
  const out: { date: string; move: number }[] = [];
  for (const r of reports) {
    const react = r.session === "post" ? addDays(r.etDate, 1) : r.etDate;
    const before = asOfIndex(s.dates, addDays(react, -1)); // last close strictly before the reaction day
    const after = before + 1; // first close on/after the reaction day
    if (before < 0 || after >= s.dates.length) continue;
    if (s.dates[after] < react) continue;
    // Guard against gaps in the feed (holidays are fine; a week is not).
    if (Date.parse(`${s.dates[after]}T00:00:00Z`) - Date.parse(`${react}T00:00:00Z`) > 6 * 86_400_000) continue;
    out.push({ date: r.etDate, move: s.values[after] / s.values[before] - 1 });
  }
  return out;
}

export interface MoveStats {
  n: number;
  medianAbs: number;
  worst: number;
  best: number;
  from: string;
  to: string;
}

export function moveStats(moves: { date: string; move: number }[], lastN: number): MoveStats | null {
  const m = moves.slice(-lastN);
  if (!m.length) return null;
  const abs = m.map((x) => Math.abs(x.move)).sort((a, b) => a - b);
  const mid = abs.length >> 1;
  const medianAbs = abs.length % 2 ? abs[mid] : (abs[mid - 1] + abs[mid]) / 2;
  return {
    n: m.length,
    medianAbs,
    worst: Math.min(...m.map((x) => x.move)),
    best: Math.max(...m.map((x) => x.move)),
    from: m[0].date,
    to: m[m.length - 1].date,
  };
}

/* ------------------------------------------------------------------ */
/* Calendar                                                            */
/* ------------------------------------------------------------------ */

export type EventKind = "earnings" | "ex-dividend" | "dividend payment";
export type EventStatus = "confirmed" | "estimated" | "announced" | "projected";

export interface EventRow {
  key: string;
  date: string;
  session: Session | null;
  sessionNote: string | null;
  ticker: string;
  label: string;
  sleeve: string;
  kind: EventKind;
  status: EventStatus;
  statusNote: string;
  positionValue: number;
  moves: (MoveStats & { source: "SEC 8-K item 2.02" | "Yahoo (last 4)" }) | null;
  valueAtMedian: number | null;
  valueAtWorst: number | null;
  perShare: number | null;
  currency: string | null;
  grossValue: number | null;
}

export interface EventMonth {
  month: string; // YYYY-MM
  rows: EventRow[];
  totals: {
    earnings: number;
    earningsPositionValue: number;
    valueAtWorst: number;
    grossValue: number;
  };
}

export interface EventsResult {
  from: string;
  to: string;
  months: EventMonth[];
  answer: {
    days: number;
    earnings: number;
    positionValue: number;
    valueAtWorst: number;
    tickers: string[];
    dividends12m: number;
  };
  params: { lastN: number };
  flags: string[];
}

export interface EventsInput {
  lines: BookLine[];
  events: Map<string, { payload: EventPayload; fetchedAt: string }>;
  series: Map<string, LoadedSeries>;
  fx: Map<string, Series>;
  today: string;
  /** The currency the amounts are shown in; euro when left out. */
  base?: string;
  horizonMonths?: number;
  lastN?: number;
}

function monthOf(d: string) {
  return d.slice(0, 7);
}

function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

function lastDayOfMonth(ym: string): string {
  const next = addMonths(ym, 1);
  return addDays(`${next}-01`, -1);
}

/** Past report times for a symbol: SEC (clustered) if present, else Yahoo's four. */
export function pastReports(p: EventPayload | undefined): { reports: ReportTime[]; source: "SEC 8-K item 2.02" | "Yahoo (last 4)" } | null {
  if (!p) return null;
  const sec = (p.secReports ?? []).map((r) => reportFromUtc(r.accepted)).filter((r): r is ReportTime => !!r);
  if (sec.length) return { reports: clusterReports(sec), source: "SEC 8-K item 2.02" };
  const y = (p.reported ?? []).map((r) => reportFromUtc(r.reportedAt)).filter((r): r is ReportTime => !!r);
  if (y.length) return { reports: clusterReports(y), source: "Yahoo (last 4)" };
  return null;
}

function usualSession(reports: ReportTime[]): Session | null {
  const last = reports.slice(-8);
  if (!last.length) return null;
  const count = { pre: 0, during: 0, post: 0 } as Record<Session, number>;
  for (const r of last) count[r.session]++;
  return (Object.entries(count).sort((a, b) => b[1] - a[1])[0][0] as Session) ?? null;
}

export function computeEvents(input: EventsInput): EventsResult {
  const horizon = input.horizonMonths ?? 12;
  const lastN = input.lastN ?? 12;
  const today = input.today;
  const firstMonth = monthOf(today);
  const lastMonth = addMonths(firstMonth, horizon - 1);
  const end = lastDayOfMonth(lastMonth);
  const flags: string[] = [];
  const rows: EventRow[] = [];

  /** Base-currency value of one unit of `ccy`, at the latest rates. */
  const basePerUnit = (ccy: string): number | null => unitValue(input.fx, ccy, input.base ?? "EUR");

  for (const line of input.lines) {
    if (!line.priceSymbol || !line.ticker) continue;
    const inst = instrumentFor(line.ticker);
    const ev = input.events.get(line.priceSymbol)?.payload;
    const loaded = input.series.get(line.priceSymbol);
    const base = {
      ticker: line.ticker,
      label: line.label,
      sleeve: line.sleeve,
      positionValue: line.value,
    };

    /* ---- earnings ---- */
    if (inst.earnings) {
      const past = pastReports(ev);
      const moves = past && loaded ? earningsMoves(loaded.series, past.reports) : [];
      const stats = moveStats(moves, lastN);
      const withSrc = stats && past ? { ...stats, source: past.source } : null;
      if (!withSrc) flags.push(`${line.ticker}: no past earnings dates with prices — moves n/a`);
      else if (past!.source !== "SEC 8-K item 2.02") flags.push(`${line.ticker}: past earnings from Yahoo (last ${withSrc.n}) — no SEC 8-K item 2.02 on file`);
      const usual = past ? usualSession(past.reports) : null;
      const mk = (date: string, status: EventStatus, statusNote: string): EventRow => ({
        key: `${line.key}:earn:${date}`,
        date,
        session: usual,
        sessionNote: usual ? `${usual === "post" ? "after the close" : usual === "pre" ? "before the open" : "during the session"} in past reports` : null,
        ...base,
        kind: "earnings",
        status,
        statusNote,
        moves: withSrc,
        valueAtMedian: withSrc ? -line.value * withSrc.medianAbs : null,
        valueAtWorst: withSrc ? line.value * withSrc.worst : null,
        perShare: null,
        currency: null,
        grossValue: null,
      });
      const next = (ev?.earningsDates ?? []).map((d) => d.slice(0, 10)).find((d) => d >= today);
      if (next && next <= end) {
        rows.push(mk(next, ev?.isEarningsDateEstimate ? "estimated" : "confirmed", ev?.isEarningsDateEstimate ? "Yahoo: estimated date" : "Yahoo: company-announced date"));
      }
      // Later quarters: last year's release dates + 52 weeks (same weekday), labelled projected.
      if (past) {
        const cutoff = next ? addDays(next, 45) : addDays(today, 1);
        for (const r of past.reports) {
          const d = addDays(r.etDate, 364);
          if (d >= cutoff && d <= end && d > addDays(today, 0)) {
            rows.push(mk(d, "projected", `projected: last year's release ${r.etDate} + 52 weeks`));
          }
        }
      }
    }

    /* ---- dividends ---- */
    const divs = ev?.dividends ?? [];
    if (divs.length && loaded) {
      const ccy = loaded.currency;
      const rate = basePerUnit(ccy);
      const shares =
        line.valuation?.shares ??
        (loaded.lastClose && rate ? line.value / (loaded.lastClose * rate) : null);
      const money = (perShare: number) => {
        if (shares == null || !rate) return { grossValue: null };
        return { grossValue: shares * perShare * rate };
      };
      const lastYear = divs.filter((d) => d.date > addDays(today, -365) && d.date <= today);
      const latestAmt = divs[divs.length - 1].amount;
      const announced = ev?.exDividendDate && ev.exDividendDate >= today ? ev.exDividendDate : null;
      const exRows: { date: string; amount: number; status: EventStatus; note: string }[] = [];
      if (announced && announced <= end)
        exRows.push({ date: announced, amount: latestAmt, status: "announced", note: "Yahoo: next ex-date · amount = last paid" });
      for (const d of lastYear) {
        const pd = addDays(d.date, 364);
        if (pd <= today || pd > end) continue;
        if (announced && Math.abs(Date.parse(pd) - Date.parse(announced)) < 25 * 86_400_000) continue;
        exRows.push({ date: pd, amount: d.amount, status: "projected", note: `projected: ex-date ${d.date} + 52 weeks, same amount` });
      }
      for (const x of exRows) {
        rows.push({
          key: `${line.key}:exdiv:${x.date}`,
          date: x.date,
          session: null,
          sessionNote: null,
          ...base,
          kind: "ex-dividend",
          status: x.status,
          statusNote: x.note,
          moves: null,
          valueAtMedian: null,
          valueAtWorst: null,
          perShare: x.amount,
          currency: ccy,
          ...money(x.amount),
        });
      }
      const pay = ev?.dividendDate && ev.dividendDate >= today && ev.dividendDate <= end ? ev.dividendDate : null;
      if (pay) {
        rows.push({
          key: `${line.key}:pay:${pay}`,
          date: pay,
          session: null,
          sessionNote: null,
          ...base,
          kind: "dividend payment",
          status: "announced",
          statusNote: "Yahoo: next payment date · amounts sit on the ex-dividend row",
          moves: null,
          valueAtMedian: null,
          valueAtWorst: null,
          perShare: null,
          currency: ccy,
          grossValue: null,
        });
      }
    }
  }

  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ticker < b.ticker ? -1 : 1));

  const months: EventMonth[] = [];
  for (let i = 0; i < horizon; i++) {
    const ym = addMonths(firstMonth, i);
    const mr = rows.filter((r) => monthOf(r.date) === ym);
    const earn = mr.filter((r) => r.kind === "earnings");
    months.push({
      month: ym,
      rows: mr,
      totals: {
        earnings: earn.length,
        earningsPositionValue: earn.reduce((a, r) => a + r.positionValue, 0),
        valueAtWorst: earn.reduce((a, r) => a + (r.valueAtWorst ?? 0), 0),
        grossValue: mr.reduce((a, r) => a + (r.grossValue ?? 0), 0),
      },
    });
  }

  const days = 30;
  const until = addDays(today, days);
  const soon = rows.filter((r) => r.kind === "earnings" && r.date <= until);
  return {
    from: today,
    to: end,
    months,
    answer: {
      days,
      earnings: soon.length,
      positionValue: soon.reduce((a, r) => a + r.positionValue, 0),
      valueAtWorst: soon.reduce((a, r) => a + (r.valueAtWorst ?? 0), 0),
      tickers: soon.map((r) => r.ticker),
      dividends12m: rows.reduce((a, r) => a + (r.grossValue ?? 0), 0),
    },
    params: { lastN },
    flags: [...new Set(flags)],
  };
}
