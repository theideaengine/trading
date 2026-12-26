// FRED (Federal Reserve Economic Data) connector.
// Free API, requires a key (register at https://fredaccount.stlouisfed.org/apikeys).
// Mirrors the fmp.ts fetch+cache wrapper pattern.

import { getCached, setCache, TTL } from "../cache";
import { logger } from "../../logger";
import type { NormalizedSeries, SeriesObservation } from "./types";

const FRED_BASE = "https://api.stlouisfed.org/fred";

function getApiKey(): string {
  return process.env.FRED_API_KEY || "";
}

async function fredFetch<T>(
  path: string,
  cacheKey: string,
  ttl: number,
): Promise<T | null> {
  const cached = await getCached<T>(cacheKey);
  if (cached) return cached;

  const apiKey = getApiKey();
  if (!apiKey) {
    logger.warn("FRED_API_KEY not configured");
    return null;
  }

  try {
    const separator = path.includes("?") ? "&" : "?";
    const res = await fetch(
      `${FRED_BASE}${path}${separator}api_key=${apiKey}&file_type=json`,
      { next: { revalidate: ttl }, signal: AbortSignal.timeout(15_000) },
    );
    if (!res.ok) {
      logger.error("FRED API error", { path, status: res.status });
      return null;
    }
    const data = (await res.json()) as T;
    await setCache(cacheKey, data, ttl);
    return data;
  } catch (error) {
    logger.error("FRED fetch error", {
      path,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

interface FredSeriesResponse {
  seriess?: Array<{
    id: string;
    title: string;
    units: string;
    frequency: string;
  }>;
}

interface FredObservationsResponse {
  observations?: Array<{ date: string; value: string }>;
}

/**
 * Fetch a FRED series with its observations, normalized for charting.
 * `seriesId` examples: FEDFUNDS (Fed Funds rate), CPIAUCSL (CPI),
 * UNRATE (unemployment), DGS10 (10Y Treasury), GDPC1 (real GDP).
 */
export async function getSeries(
  seriesId: string,
): Promise<NormalizedSeries | null> {
  const id = seriesId.toUpperCase();
  const [meta, obs] = await Promise.all([
    fredFetch<FredSeriesResponse>(
      `/series?series_id=${id}`,
      `fred:meta:${id}`,
      TTL.FUNDAMENTALS,
    ),
    fredFetch<FredObservationsResponse>(
      `/series/observations?series_id=${id}`,
      `fred:obs:${id}`,
      TTL.FUNDAMENTALS,
    ),
  ]);

  if (!obs?.observations) return null;

  const observations: SeriesObservation[] = obs.observations.map((o) => ({
    date: o.date,
    value: o.value === "." ? null : Number(o.value),
  }));

  const info = meta?.seriess?.[0];
  return {
    id,
    title: info?.title ?? id,
    source: "FRED",
    unit: info?.units,
    frequency: info?.frequency,
    observations,
  };
}
