// World Bank Open Data connector. Keyless public API.
// https://api.worldbank.org/v2/country/{country}/indicator/{indicator}?format=json

import { getCached, setCache, TTL } from "../cache";
import { logger } from "../../logger";
import type { NormalizedSeries, SeriesObservation } from "./types";

const WB_BASE = "https://api.worldbank.org/v2";

// World Bank returns [metadata, dataArray]
type WorldBankResponse = [
  { total: number } | null,
  Array<{
    indicator: { id: string; value: string };
    country: { id: string; value: string };
    date: string;
    value: number | null;
  }> | null,
];

async function wbFetch(
  path: string,
  cacheKey: string,
  ttl: number,
): Promise<WorldBankResponse | null> {
  const cached = await getCached<WorldBankResponse>(cacheKey);
  if (cached) return cached;

  try {
    const separator = path.includes("?") ? "&" : "?";
    const res = await fetch(
      `${WB_BASE}${path}${separator}format=json&per_page=200`,
      { next: { revalidate: ttl }, signal: AbortSignal.timeout(15_000) },
    );
    if (!res.ok) {
      logger.error("World Bank API error", { path, status: res.status });
      return null;
    }
    const data = (await res.json()) as WorldBankResponse;
    await setCache(cacheKey, data, ttl);
    return data;
  } catch (error) {
    logger.error("World Bank fetch error", {
      path,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * Fetch a World Bank indicator for a country, normalized for charting.
 * `country`: ISO code (e.g. "US", "DE", "CY") or "all".
 * `indicator` examples: NY.GDP.MKTP.CD (GDP), FP.CPI.TOTL.ZG (inflation),
 * SL.UEM.TOTL.ZS (unemployment).
 */
export async function getIndicator(
  country: string,
  indicator: string,
): Promise<NormalizedSeries | null> {
  const c = country.toUpperCase();
  const ind = indicator.toUpperCase();
  const data = await wbFetch(
    `/country/${c}/indicator/${ind}`,
    `wb:${c}:${ind}`,
    TTL.FUNDAMENTALS,
  );

  const rows = data?.[1];
  if (!rows || rows.length === 0) return null;

  // World Bank returns newest-first; reverse for chronological charts.
  const observations: SeriesObservation[] = [...rows]
    .reverse()
    .map((r) => ({ date: r.date, value: r.value }));

  return {
    id: ind,
    title: `${rows[0].indicator.value} — ${rows[0].country.value}`,
    source: "World Bank",
    frequency: "Annual",
    observations,
  };
}
