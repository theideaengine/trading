/** EARNINGS_IN_DAYS alert: is the next earnings date within N calendar days?
 * Pure — the check route feeds it the cached Yahoo calendar (event_cache).
 * Days are counted in your own time zone (APP_TIMEZONE, default UTC), not
 * always in UTC: a report at 23:30 UTC is already the next day in a zone
 * that is ahead of UTC. */

function resolveZone(name: string | undefined): string {
  if (!name) return "UTC";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: name });
    return name;
  } catch {
    return "UTC";
  }
}

export const ALERT_TZ = resolveZone(process.env.APP_TIMEZONE?.trim());

/** YYYY-MM-DD of an instant in a time zone. */
export function dayInZone(at: Date, tz: string = ALERT_TZ): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

function dayNumber(isoDay: string): number {
  return Math.round(Date.parse(`${isoDay}T00:00:00Z`) / 86_400_000);
}

export interface EarningsDue {
  /** The earnings instant (ISO) as Yahoo gave it. */
  date: string;
  /** Calendar day in ALERT_TZ. */
  day: string;
  /** Calendar days from today (0 = today). */
  days: number;
  /** Yahoo flags a projected (not company-confirmed) date. */
  estimated: boolean;
}

/** The next earnings date that is today or later, with its distance in days. */
export function nextEarnings(
  earningsDates: string[] | undefined | null,
  now: Date,
  estimated: boolean | null | undefined,
  tz: string = ALERT_TZ,
): EarningsDue | null {
  const today = dayNumber(dayInZone(now, tz));
  let best: EarningsDue | null = null;
  for (const raw of earningsDates ?? []) {
    const at = new Date(raw);
    if (!Number.isFinite(at.getTime())) continue;
    const day = dayInZone(at, tz);
    const days = dayNumber(day) - today;
    if (days < 0) continue;
    if (!best || days < best.days) best = { date: at.toISOString(), day, days, estimated: !!estimated };
  }
  return best;
}

/** Fire when 0 ≤ days ≤ threshold. */
export function earningsDue(
  earningsDates: string[] | undefined | null,
  now: Date,
  thresholdDays: number,
  estimated?: boolean | null,
  tz: string = ALERT_TZ,
): EarningsDue | null {
  const next = nextEarnings(earningsDates, now, estimated, tz);
  return next && next.days <= thresholdDays ? next : null;
}
