import type { EventPayload } from "@/lib/services/risk/data";

/**
 * The dashboard's "Next 14 days" card: earnings and ex-dividend dates of the
 * current holdings + watchlist names, read from `event_cache` only (no Yahoo call on page
 * load — the cache is filled by /risk's refresh and the alert check). Pure; the route
 * `GET /api/events/upcoming` loads the rows.
 */

export const UPCOMING_DAYS = 14;

export interface UpcomingEvent {
  ticker: string;
  kind: "earnings" | "exDividend";
  /** YYYY-MM-DD (UTC calendar day). */
  date: string;
  daysAway: number;
  /** Earnings date is Yahoo's estimate, not confirmed. */
  estimated: boolean;
  held: boolean;
  /** Ex-dividend only: annual dividend rate per share (quote currency), when known. */
  dividendRate: number | null;
}

const DAY_MS = 86_400_000;

function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * Every earnings / ex-dividend date from today (UTC day) to today + `days`, soonest first, held
 * names before watchlist names on the same day. Only the NEXT earnings date counts (Yahoo often
 * lists a two-day window as two dates).
 */
export function upcomingEvents(
  cache: Map<string, { payload: EventPayload }>,
  held: Set<string>,
  now: Date,
  days = UPCOMING_DAYS,
): UpcomingEvent[] {
  const today = utcDay(now);
  const last = today + days * DAY_MS;
  const out: UpcomingEvent[] = [];
  const push = (ticker: string, kind: UpcomingEvent["kind"], iso: string, estimated: boolean, rate: number | null) => {
    const t = new Date(iso);
    if (!Number.isFinite(t.getTime())) return;
    const day = utcDay(t);
    if (day < today || day > last) return;
    out.push({
      ticker,
      kind,
      date: new Date(day).toISOString().slice(0, 10),
      daysAway: Math.round((day - today) / DAY_MS),
      estimated,
      held: held.has(ticker),
      dividendRate: rate,
    });
  };
  for (const [ticker, { payload }] of cache) {
    const next = (payload.earningsDates ?? [])
      .filter((d) => {
        const t = Date.parse(d);
        return Number.isFinite(t) && utcDay(new Date(t)) >= today;
      })
      .sort()[0];
    if (next) push(ticker, "earnings", next, payload.isEarningsDateEstimate === true, null);
    if (payload.exDividendDate) push(ticker, "exDividend", payload.exDividendDate, false, payload.dividendRate ?? null);
  }
  return out.sort(
    (a, b) => a.date.localeCompare(b.date) || Number(b.held) - Number(a.held) || a.ticker.localeCompare(b.ticker),
  );
}
