// IMF connector. Keyless public SDMX-JSON API (CompactData).
// http://dataservices.imf.org/REST/SDMX_JSON.svc/CompactData/{dataset}/{key}
//
// Note: the direct IMF endpoint is occasionally unstable. For IMF data with
// higher reliability, the DBnomics connector (provider "IMF") is an alternative.

import { getCached, setCache, TTL } from "../cache";
import { logger } from "../../logger";
import type { NormalizedSeries, SeriesObservation } from "./types";

const IMF_BASE = "http://dataservices.imf.org/REST/SDMX_JSON.svc/CompactData";

interface ImfObs {
  "@TIME_PERIOD": string;
  "@OBS_VALUE": string;
}
interface ImfSeries {
  "@INDICATOR"?: string;
  "@REF_AREA"?: string;
  Obs?: ImfObs | ImfObs[];
}
interface ImfResponse {
  CompactData?: {
    DataSet?: {
      Series?: ImfSeries | ImfSeries[];
    };
  };
}

async function imfFetch(
  path: string,
  cacheKey: string,
  ttl: number,
): Promise<ImfResponse | null> {
  const cached = await getCached<ImfResponse>(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(`${IMF_BASE}${path}`, {
      next: { revalidate: ttl },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      logger.error("IMF API error", { path, status: res.status });
      return null;
    }
    const data = (await res.json()) as ImfResponse;
    await setCache(cacheKey, data, ttl);
    return data;
  } catch (error) {
    logger.error("IMF fetch error", {
      path,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * Fetch an IMF series via CompactData, normalized for charting.
 * `dataset` examples: IFS (International Financial Statistics).
 * `key` format: frequency.area.indicator, e.g. "M.US.PMP_IX" or "A.DE.NGDP_RPCH".
 */
export async function getSeries(
  dataset: string,
  key: string,
): Promise<NormalizedSeries | null> {
  const data = await imfFetch(
    `/${dataset}/${key}`,
    `imf:${dataset}:${key}`,
    TTL.FUNDAMENTALS,
  );

  const seriesNode = data?.CompactData?.DataSet?.Series;
  const series = Array.isArray(seriesNode) ? seriesNode[0] : seriesNode;
  if (!series?.Obs) return null;

  const obsArray = Array.isArray(series.Obs) ? series.Obs : [series.Obs];
  const observations: SeriesObservation[] = obsArray.map((o) => ({
    date: o["@TIME_PERIOD"],
    value: o["@OBS_VALUE"] != null ? Number(o["@OBS_VALUE"]) : null,
  }));

  return {
    id: key,
    title: `IMF ${dataset} — ${series["@INDICATOR"] ?? key} (${series["@REF_AREA"] ?? ""})`.trim(),
    source: "IMF",
    observations,
  };
}
