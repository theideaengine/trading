import Redis from "ioredis";

let redis: Redis | null = null;
let redisAvailable = true;
let reconnectTimer: NodeJS.Timeout | null = null;

/** How long to wait after a failure before attempting to reconnect. */
const RECONNECT_INTERVAL_MS = 30_000;

/**
 * Mark Redis unavailable and schedule a reconnect attempt in 30s.
 * Previously one error permanently disabled Redis for the process lifetime;
 * now the client is torn down and recreated on a timer until it comes back.
 */
function markUnavailable(source?: Redis): void {
  // An error from an already-replaced client must not tear down the current
  // one — just make sure the stale client is fully stopped.
  if (source && source !== redis) {
    source.disconnect();
    return;
  }

  redisAvailable = false;
  if (redis) {
    // Stop ioredis's own retry loop — we own the reconnect schedule.
    redis.disconnect();
    redis = null;
  }
  if (reconnectTimer) return; // a reconnect is already scheduled
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    redisAvailable = true;
    // Eager reconnect attempt — if it fails, the error handler lands back
    // here and schedules the next attempt.
    getRedis();
  }, RECONNECT_INTERVAL_MS);
  // Don't hold the process open just for the reconnect timer.
  reconnectTimer.unref?.();
}

export function getRedis(): Redis | null {
  if (!redisAvailable) return null;
  if (redis) return redis;

  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    // No URL configured — permanently unavailable (nothing to reconnect to).
    redisAvailable = false;
    return null;
  }

  try {
    const client = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      connectTimeout: 2000,
      enableReadyCheck: false,
    });
    redis = client;

    client.on("error", () => {
      markUnavailable(client);
    });

    client.connect().catch(() => {
      markUnavailable(client);
    });

    return client;
  } catch {
    markUnavailable();
    return null;
  }
}

export function isRedisAvailable(): boolean {
  return redisAvailable;
}
