import { NextRequest, NextResponse } from "next/server";
import type Redis from "ioredis";
import { getRedis } from "./redis";

interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
  keyPrefix?: string;
}

interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

interface MemoryEntry {
  count: number;
  resetTime: number;
}
const memoryStore: Record<string, MemoryEntry> = {};
const CLEANUP_INTERVAL = 60000;
let lastCleanup = Date.now();

const MAX_MEMORY_STORE_SIZE = 10000;

function cleanupExpiredEntries(): void {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;
  lastCleanup = now;
  for (const key in memoryStore) {
    if (memoryStore[key].resetTime < now) delete memoryStore[key];
  }
  // Emergency purge if store grows too large (attack traffic)
  if (Object.keys(memoryStore).length > MAX_MEMORY_STORE_SIZE) {
    for (const key in memoryStore) delete memoryStore[key];
  }
}

async function memoryIncrement(key: string, windowMs: number) {
  cleanupExpiredEntries();
  const now = Date.now();
  let entry = memoryStore[key];
  if (!entry || entry.resetTime < now) {
    entry = { count: 0, resetTime: now + windowMs };
    memoryStore[key] = entry;
  }
  entry.count++;
  return { count: entry.count, resetTime: entry.resetTime };
}

function memoryDecrement(key: string) {
  const entry = memoryStore[key];
  if (entry && entry.count > 0) entry.count--;
}

async function redisIncrement(client: Redis, key: string, windowMs: number) {
  const count = await client.incr(key);
  if (count === 1) await client.pexpire(key, windowMs);
  const ttl = await client.pttl(key);
  return { count, resetTime: Date.now() + Math.max(ttl, 0) };
}

// One step, so a window that ends in between cannot leave a counter below zero that never expires.
const GIVE_BACK = "local n = tonumber(redis.call('get', KEYS[1]) or '0') if n > 0 then redis.call('decr', KEYS[1]) end return n";

/** Bucket used for every caller when no trusted proxy is configured. */
export const DIRECT_CLIENT_KEY = "direct";

/**
 * Number of trusted reverse proxies. `TRUST_PROXY_HOPS=N` wins; when it is unset,
 * `TRUST_PROXY=1` means one hop.
 * Anything else — unset, 0, garbage — trusts no forwarding header.
 */
export function trustedProxyHops(
  env: Record<string, string | undefined> = process.env,
): number {
  const raw = env.TRUST_PROXY_HOPS;
  if (raw === undefined || raw.trim() === "") {
    const flag = (env.TRUST_PROXY ?? "").trim().toLowerCase();
    return flag === "1" || flag === "true" ? 1 : 0;
  }
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 10) : 0;
}

const IP_LIKE = /^[0-9a-fA-F:.]{2,45}$/;

/**
 * Rate-limit key for a caller that has no user identifier (login, persona
 * panel).
 *
 * Forwarding headers are NOT trusted by default. No reverse proxy sits in
 * front of this app — compose publishes 127.0.0.1:3173 straight to the Next
 * server — and Next keeps a client-sent X-Forwarded-For as-is (it only fills
 * the header with the socket address when it is absent: `??=` in
 * base-server). Keying on it let a caller mint a fresh bucket per request by
 * rotating the header. Behind Docker's port publishing every request's socket
 * address is the network gateway anyway, so
 * the request IP is one value for all callers and a single bucket is exact.
 *
 * TRUST_PROXY_HOPS=N (or TRUST_PROXY=1 = one hop, when HOPS is unset; only when N reverse proxies you control sit in front,
 * each appending the peer it saw): the client address is the Nth entry from
 * the RIGHT — the one the outermost trusted proxy wrote. Entries further left
 * are client-supplied and ignored, as is X-Real-IP.
 */
export function clientKey(
  request: NextRequest,
  hops: number = trustedProxyHops(),
): string {
  if (hops <= 0) return DIRECT_CLIENT_KEY;
  const parts = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const ip = parts.length >= hops ? parts[parts.length - hops] : undefined;
  return ip && IP_LIKE.test(ip) ? ip : DIRECT_CLIENT_KEY;
}

export function createRateLimiter(config: RateLimitConfig) {
  const { maxRequests, windowMs, keyPrefix = "rl" } = config;

  const keyOf = (request: NextRequest, identifier?: string) => `${keyPrefix}:${identifier || clientKey(request)}`;

  /** Takes one attempt back, for a request that should not count (a login that worked). */
  async function giveBack(request: NextRequest, identifier?: string): Promise<void> {
    const key = keyOf(request, identifier);
    const client = getRedis();
    if (client) {
      try {
        await client.eval(GIVE_BACK, 1, key);
        return;
      } catch {
        // Redis is away: the count was kept in memory
      }
    }
    memoryDecrement(key);
  }

  async function rateLimit(
    request: NextRequest,
    identifier?: string,
  ): Promise<RateLimitResult> {
    const key = keyOf(request, identifier);

    let count: number;
    let resetTime: number;

    const client = getRedis();
    if (client) {
      try {
        const result = await redisIncrement(client, key, windowMs);
        count = result.count;
        resetTime = result.resetTime;
      } catch {
        const result = await memoryIncrement(key, windowMs);
        count = result.count;
        resetTime = result.resetTime;
      }
    } else {
      const result = await memoryIncrement(key, windowMs);
      count = result.count;
      resetTime = result.resetTime;
    }

    return {
      success: count <= maxRequests,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - count),
      reset: resetTime,
    };
  }

  return Object.assign(rateLimit, { giveBack });
}

export function rateLimitResponse(
  result: RateLimitResult,
  message = "Too many requests, please try again later.",
): NextResponse {
  const headers = {
    "X-RateLimit-Limit": result.limit.toString(),
    "X-RateLimit-Remaining": result.remaining.toString(),
    "X-RateLimit-Reset": result.reset.toString(),
    "Retry-After": Math.ceil((result.reset - Date.now()) / 1000).toString(),
  };

  if (!result.success) {
    return NextResponse.json({ error: message }, { status: 429, headers });
  }
  return NextResponse.next({ headers });
}

export const authRateLimit = createRateLimiter({
  maxRequests: 5,
  windowMs: 15 * 60 * 1000,
  keyPrefix: "rl:auth",
});
export const standardRateLimit = createRateLimiter({
  maxRequests: 100,
  windowMs: 60 * 1000,
  keyPrefix: "rl:api",
});
export const aiChatRateLimit = createRateLimiter({
  maxRequests: 20,
  windowMs: 60 * 1000,
  keyPrefix: "rl:ai",
});
export const setupRateLimit = createRateLimiter({
  maxRequests: 10,
  windowMs: 60 * 1000,
  keyPrefix: "rl:setup",
});
