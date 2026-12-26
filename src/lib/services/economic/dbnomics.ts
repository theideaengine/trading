// DBnomics connector. Keyless public API aggregating 100s of providers
// (IMF, OECD, Eurostat, ECB, World Bank, ...).
// https://api.db.nomics.world/v22/series/{provider}/{dataset}/{series}?observations=1

import { getCached, setCache, TTL } from "../cache";
import { logger } from "../../logger";
import type { NormalizedSeries, SeriesObservation } from "./types";

const DBN_BASE = "https://api.db.nomics.world/v22";

interface DbnomicsResponse {
  series?: {
    docs?: Array<{
      series_code: string;
      series_name?: string;
      "@frequency"?: string;
      period: string[];
      value: Array<number | "NA">;
      unit?: string;
    }>;
  };
}

async function dbnFetch(
  path: string,
  cacheKey: string,
  ttl: number,
): Promise<DbnomicsResponse | null> {
  const cached = await getCached<DbnomicsResponse>(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(`${DBN_BASE}${path}`, {
      next: { revalidate: ttl },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      logger.error("DBnomics API error", { path, status: res.status });
      return null;
    }
    const data = (await res.json()) as DbnomicsResponse;
    await setCache(cacheKey, data, ttl);
    return data;
  } catch (error) {
    logger.error("DBnomics fetch error", {
      path,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * Fetch a DBnomics series, normalized for charting.
 * Series id format: provider/dataset/series_code, e.g.
 * "IMF/WEO:latest/USA.NGDP_RPCH" or "ECB/FM/D.U2.EUR.4F.KR.MRR_FR.LEV".
 */
export async function getSeries(
  provider: string,
  dataset: string,
  seriesCode: string,
): Promise<NormalizedSeries | null> {
  const data = await dbnFetch(
    `/series/${provider}/${dataset}/${seriesCode}?observations=1`,
    `dbn:${provider}:${dataset}:${seriesCode}`,
    TTL.FUNDAMENTALS,
  );

  const doc = data?.series?.docs?.[0];
  if (!doc) return null;

  const observations: SeriesObservation[] = doc.period.map((p, i) => ({
    date: p,
    value: doc.value[i] === "NA" ? null : (doc.value[i] as number),
  }));

  return {
    id: doc.series_code,
    title: doc.series_name ?? doc.series_code,
    source: "DBnomics",
    unit: doc.unit,
    frequency: doc["@frequency"],
    observations,
  };
}
