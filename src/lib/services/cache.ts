import { getRedis } from "../redis";

const memoryCache = new Map<string, { data: string; expiresAt: number }>();
// Hard cap on the in-process fallback (only grows while Redis is unavailable).
// Without it a sustained Redis outage + many distinct keys (per-ticker bars,
// backtests) leaks memory in the long-lived Next.js server. Map preserves
// insertion order, so evicting the first key drops the oldest entry.
const MEMORY_CACHE_MAX = 2000;

export async function getCached<T>(key: string): Promise<T | null> {
  const client = getRedis();

  if (client) {
    try {
      const data = await client.get(key);
      if (data) return JSON.parse(data) as T;
    } catch {
      // Fall through to memory
    }
  }

  const entry = memoryCache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return JSON.parse(entry.data) as T;
  }
  if (entry) memoryCache.delete(key);
  return null;
}

export async function setCache(
  key: string,
  data: unknown,
  ttlSeconds: number,
): Promise<void> {
  const json = JSON.stringify(data);
  const client = getRedis();

  if (client) {
    try {
      await client.setex(key, ttlSeconds, json);
      return;
    } catch {
      // Fall through to memory
    }
  }

  memoryCache.set(key, {
    data: json,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
  if (memoryCache.size > MEMORY_CACHE_MAX) {
    const oldest = memoryCache.keys().next().value;
    if (oldest !== undefined) memoryCache.delete(oldest);
  }
}

/** Drop one key from Redis and the memory fallback (a forced re-read). */
export async function deleteCache(key: string): Promise<void> {
  const client = getRedis();
  if (client) {
    try {
      await client.del(key);
    } catch {
      // Memory entry is dropped below either way
    }
  }
  memoryCache.delete(key);
}

// TTL presets
export const TTL = {
  PRICE: 30, // 30s — live prices should track the broker closely, not lag 5 min
  QUOTE: 30, // 30s — quotes refresh fast so the app price ~matches the broker
  FUNDAMENTALS: 24 * 3600, // 24 hours for financials
  SCREENER: 3600, // 1 hour for screener results
  SEARCH: 3600, // 1 hour for search results
  ANALYTICS: 3600, // 1 hour for computed analytics (risk/optimization)
  SIGNALS: 5 * 60, // 5 minutes — signals are derived from live prices
  // The user's *last* signals/setups scan is persisted far longer so the page
  // isn't empty on return (it carries a generatedAt timestamp + Scan button).
  SIGNALS_LAST: 24 * 3600, // 24 hours — remembered last signals/setups scan
  MOVERS: 60, // 1 minute — stock movers (Yahoo throttles aggressive polling)
  CRYPTO: 8, // 8 seconds — Binance is real-time + tolerant of frequent polls
  SCANNER: 60, // 1 minute — momentum scanner results (underlying movers data)
  // The user's *last scan result* is persisted far longer so the page is not
  // empty when they navigate away and come back. It carries a generatedAt
  // timestamp + a Scan button to refresh, so showing a slightly stale snapshot
  // is fine — an empty page is not.
  SCANNER_LAST: 24 * 3600, // 24 hours — remembered last scan per user
  CATALYSTS: 5 * 60, // 5 minutes — market-wide catalyst feed
} as const;
