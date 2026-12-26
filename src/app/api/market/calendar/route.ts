import { getCached, setCache } from "@/lib/services/cache";
import { apiSuccess, apiError } from "@/lib/api-response";
import { routeLogger as logger } from "@/lib/routeLogger";
import { verifyAuth } from "@/lib/auth";

/* Upcoming US economic calendar from FRED release dates (free, keyed by the
 * existing FRED_API_KEY). FMP's economic calendar moved to a paid tier, so this
 * is the schedule-only free alternative — dates of high-impact releases, no
 * consensus/actual figures. Research/education only. */

/* FRED release_ids for high-impact US data. (FOMC's FRED release publishes noisy
 * non-meeting dates, so it is intentionally excluded — better omitted than wrong.)
 * Each release is capped to its next 2 scheduled dates to keep the list tight. */
const RELEASES: { id: number; name: string; importance: "high" | "medium" | "low" }[] = [
  { id: 10, name: "CPI — Inflation", importance: "high" },
  { id: 50, name: "Employment Situation (NFP)", importance: "high" },
  { id: 54, name: "Personal Income & Outlays (PCE)", importance: "high" },
  { id: 53, name: "GDP", importance: "high" },
  { id: 46, name: "Producer Price Index (PPI)", importance: "medium" },
  { id: 21, name: "Retail Sales", importance: "medium" },
  { id: 180, name: "Jobless Claims (weekly)", importance: "low" },
];

const MAX_PER_RELEASE = 2;

const CACHE_KEY = "market:calendar";
const WINDOW_DAYS = 45;
const FRED = "https://api.stlouisfed.org/fred/release/dates";

interface CalEvent {
  date: string;
  name: string;
  importance: "high" | "medium" | "low";
}

export async function GET() {
  // Session check (not just the JWT): a logged-out token must not keep reading market data.
  try {
    await verifyAuth();
  } catch {
    return apiError("Unauthorized", 401);
  }
  const apiKey = process.env.FRED_API_KEY || "";
  if (!apiKey) {
    return apiSuccess({ configured: false, events: [] as CalEvent[] });
  }

  try {
    const cached = await getCached<{ configured: boolean; events: CalEvent[] }>(
      CACHE_KEY,
    );
    if (cached) return apiSuccess(cached);

    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    const horizon = new Date(today.getTime() + WINDOW_DAYS * 86_400_000)
      .toISOString()
      .slice(0, 10);

    const events: CalEvent[] = [];

    await Promise.all(
      RELEASES.map(async (rel) => {
        try {
          // FRED only authenticates via the api_key query param — it ignores
          // X-FRED-API-Key / Authorization headers (verified: returns
          // "Variable api_key is not set"). The key is a free, read-only,
          // low-sensitivity credential and is never logged here (the error
          // handler logs err.message only, and per-release errors are swallowed).
          const url = `${FRED}?release_id=${rel.id}&api_key=${apiKey}&file_type=json&realtime_start=${todayStr}&include_release_dates_with_no_data=true&sort_order=asc&limit=4`;
          const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
          if (!res.ok) return;
          const json = (await res.json()) as {
            release_dates?: { date: string }[];
          };
          const upcoming = (json.release_dates ?? [])
            .map((d) => d.date)
            .filter((date) => date >= todayStr && date <= horizon)
            .slice(0, MAX_PER_RELEASE);
          for (const date of upcoming) {
            events.push({ date, name: rel.name, importance: rel.importance });
          }
        } catch {
          /* skip this release on error */
        }
      }),
    );

    events.sort((a, b) => a.date.localeCompare(b.date));
    const payload = { configured: true, events };
    await setCache(CACHE_KEY, payload, 12 * 3600);
    return apiSuccess(payload);
  } catch (err) {
    logger.error("Economic calendar failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return apiError("Failed to load economic calendar", 500);
  }
}
