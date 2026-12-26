import { prisma } from "../prisma";
import { getCached, setCache, TTL } from "./cache";
import { logger } from "../logger";
import YahooFinance from "yahoo-finance2";
import { toMajorCurrency } from "./fxUnits";

const yahooFinance = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

/** Major currencies with a Yahoo pair. Minor units ride on their major one:
 * "GBp" (pence, how Yahoo quotes London listings) = GBP / 100. */
export const SUPPORTED_CURRENCIES = ["USD", "EUR", "GBP", "KRW"] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

const CURRENCY_PAIRS: Array<{ from: string; to: string; ticker: string }> = [
  { from: "EUR", to: "USD", ticker: "EURUSD=X" },
  { from: "EUR", to: "GBP", ticker: "EURGBP=X" },
  { from: "GBP", to: "USD", ticker: "GBPUSD=X" },
  { from: "USD", to: "EUR", ticker: "USDEUR=X" },
  { from: "USD", to: "GBP", ticker: "USDGBP=X" },
  { from: "GBP", to: "EUR", ticker: "GBPEUR=X" },
  // Korea-listed names (e.g. 005930.KS) quote in KRW. The reverse directions
  // come from the inverse-pair fallback in getRate.
  { from: "EUR", to: "KRW", ticker: "EURKRW=X" },
  { from: "USD", to: "KRW", ticker: "KRW=X" },
];

/** Maximum age for a cached exchange rate (24 hours) */
const MAX_RATE_AGE_MS = 24 * 60 * 60 * 1000;

interface RateResult {
  from: string;
  to: string;
  rate: number;
  fetchedAt: Date;
}

/**
 * Get exchange rate between two currencies.
 * Checks Redis/memory cache first, then DB, then fetches from Yahoo.
 * Returns null when no rate is available — callers must handle the missing
 * rate explicitly (never silently assume 1.0).
 */
export async function getRate(
  fromCcy: string,
  toCcy: string,
): Promise<number | null> {
  // Minor units first (GBp → GBP × 0.01) — upper-casing "GBp" to "GBP" would
  // silently overstate a pence amount 100×.
  const f = toMajorCurrency(fromCcy);
  const t = toMajorCurrency(toCcy);
  if (f.toMajor !== 1 || t.toMajor !== 1) {
    const major = await getRate(f.code, t.code);
    return major === null ? null : (major * f.toMajor) / t.toMajor;
  }
  const from = f.code;
  const to = t.code;
  if (from === to) return 1;

  // 1. Check short-term cache
  const cacheKey = `fx:${from}:${to}`;
  const cached = await getCached<number>(cacheKey);
  if (cached !== null) return cached;

  // 2. Check DB cache
  try {
    const dbRate = await prisma.exchangeRate.findUnique({
      where: { fromCcy_toCcy: { fromCcy: from, toCcy: to } },
    });

    if (dbRate && Date.now() - dbRate.fetchedAt.getTime() < MAX_RATE_AGE_MS) {
      await setCache(cacheKey, dbRate.rate, TTL.PRICE);
      return dbRate.rate;
    }
  } catch (error) {
    logger.debug("DB rate lookup failed", { from, to, error: String(error) });
  }

  // 3. Fetch from Yahoo Finance
  const pair = CURRENCY_PAIRS.find((p) => p.from === from && p.to === to);
  if (!pair) {
    // Try inverse
    const inverse = CURRENCY_PAIRS.find((p) => p.from === to && p.to === from);
    if (inverse) {
      const inverseRate = await fetchYahooRate(inverse.ticker);
      if (inverseRate > 0) {
        const rate = 1 / inverseRate;
        await storeRate(from, to, rate);
        return rate;
      }
    }
    logger.warn("Unsupported currency pair", { from, to });
    return null;
  }

  const rate = await fetchYahooRate(pair.ticker);
  if (rate > 0) {
    await storeRate(from, to, rate);
    return rate;
  }

  logger.warn("Could not fetch FX rate", { from, to });
  return null;
}

/**
 * Convert an amount from one currency to another.
 * Returns null when the FX rate is unavailable.
 */
export async function convert(
  amount: number,
  from: string,
  to: string,
): Promise<number | null> {
  if (from === to) return amount;
  const rate = await getRate(from, to);
  if (rate === null) return null;
  return amount * rate;
}

/**
 * Refresh all supported currency pairs.
 * Fetches fresh rates from Yahoo Finance and stores in DB.
 */
export async function refreshRates(): Promise<RateResult[]> {
  // Fetch every configured currency pair in parallel
  const fetchResults = await Promise.allSettled(
    CURRENCY_PAIRS.map(async (pair) => {
      const rate = await fetchYahooRate(pair.ticker);
      return { pair, rate };
    }),
  );

  // Collect successful fetches
  const successfulFetches: Array<{ from: string; to: string; rate: number }> =
    [];
  for (const result of fetchResults) {
    if (result.status === "fulfilled" && result.value.rate > 0) {
      successfulFetches.push({
        from: result.value.pair.from,
        to: result.value.pair.to,
        rate: result.value.rate,
      });
    } else if (result.status === "rejected") {
      logger.error("Failed to refresh rate", {
        error:
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason),
      });
    }
  }

  // Batch all DB upserts in a single transaction
  if (successfulFetches.length > 0) {
    try {
      await prisma.$transaction(
        successfulFetches.map((f) =>
          prisma.exchangeRate.upsert({
            where: { fromCcy_toCcy: { fromCcy: f.from, toCcy: f.to } },
            create: {
              fromCcy: f.from,
              toCcy: f.to,
              rate: f.rate,
              source: "yahoo",
            },
            update: { rate: f.rate, fetchedAt: new Date(), source: "yahoo" },
          }),
        ),
      );
    } catch (error) {
      logger.error("Failed to batch store FX rates", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Update short-term caches
  for (const f of successfulFetches) {
    const cacheKey = `fx:${f.from}:${f.to}`;
    await setCache(cacheKey, f.rate, TTL.PRICE);
  }

  return successfulFetches.map((f) => ({
    from: f.from,
    to: f.to,
    rate: f.rate,
    fetchedAt: new Date(),
  }));
}

/**
 * Get all stored exchange rates.
 */
export async function getAllRates(): Promise<RateResult[]> {
  try {
    const rates = await prisma.exchangeRate.findMany({
      orderBy: { fromCcy: "asc" },
    });
    return rates.map((r) => ({
      from: r.fromCcy,
      to: r.toCcy,
      rate: r.rate,
      fetchedAt: r.fetchedAt,
    }));
  } catch {
    return [];
  }
}

/** Fetch a single FX rate from Yahoo Finance */
async function fetchYahooRate(ticker: string): Promise<number> {
  try {
    const result = await yahooFinance.quote(ticker);
    const price = result?.regularMarketPrice;
    if (typeof price === "number" && price > 0) {
      return price;
    }
    return 0;
  } catch (error) {
    logger.error("Yahoo FX fetch error", {
      ticker,
      error: error instanceof Error ? error.message : String(error),
    });
    return 0;
  }
}

/** Store rate in DB + short-term cache */
async function storeRate(
  from: string,
  to: string,
  rate: number,
): Promise<void> {
  const cacheKey = `fx:${from}:${to}`;
  await setCache(cacheKey, rate, TTL.PRICE);

  try {
    await prisma.exchangeRate.upsert({
      where: { fromCcy_toCcy: { fromCcy: from, toCcy: to } },
      create: { fromCcy: from, toCcy: to, rate, source: "yahoo" },
      update: { rate, fetchedAt: new Date(), source: "yahoo" },
    });
  } catch (error) {
    logger.error("Failed to store FX rate in DB", {
      from,
      to,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
