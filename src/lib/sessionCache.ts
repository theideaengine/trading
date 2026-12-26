import { getRedis } from "./redis";

export interface CachedSession {
  userId: string;
  user: {
    id: string;
    email: string;
    name: string | null;
    role: string;
  };
  expiresAt: number;
}

interface MemoryCacheEntry {
  session: CachedSession;
  ttl: number;
}

const memoryCache: Map<string, MemoryCacheEntry> = new Map();
const CLEANUP_INTERVAL = 60000;
let lastCleanup = Date.now();

function cleanupExpiredEntries(): void {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;
  lastCleanup = now;
  for (const [key, entry] of memoryCache.entries()) {
    if (entry.ttl < now) memoryCache.delete(key);
  }
}

const SESSION_CACHE_PREFIX = "session:";
const SESSION_CACHE_TTL = 5 * 60;

export async function getCachedSession(
  token: string,
): Promise<CachedSession | null> {
  const key = `${SESSION_CACHE_PREFIX}${token}`;
  const client = getRedis();

  if (client) {
    try {
      const data = await client.get(key);
      if (data) {
        const session: CachedSession = JSON.parse(data);
        if (session.expiresAt < Date.now()) {
          await client.del(key);
          return null;
        }
        return session;
      }
    } catch {
      // Fall through to memory cache
    }
  }

  cleanupExpiredEntries();
  const entry = memoryCache.get(key);
  if (entry && entry.ttl > Date.now()) {
    if (entry.session.expiresAt < Date.now()) {
      memoryCache.delete(key);
      return null;
    }
    return entry.session;
  }
  return null;
}

export async function setCachedSession(
  token: string,
  session: CachedSession,
): Promise<void> {
  const key = `${SESSION_CACHE_PREFIX}${token}`;
  const client = getRedis();
  const data = JSON.stringify(session);

  if (client) {
    try {
      await client.setex(key, SESSION_CACHE_TTL, data);
      return;
    } catch {
      // Fall through to memory
    }
  }

  memoryCache.set(key, {
    session,
    ttl: Date.now() + SESSION_CACHE_TTL * 1000,
  });
}

export async function invalidateCachedSession(token: string): Promise<void> {
  const key = `${SESSION_CACHE_PREFIX}${token}`;
  const client = getRedis();

  if (client) {
    try {
      await client.del(key);
    } catch {
      /* continue */
    }
  }
  memoryCache.delete(key);
}
