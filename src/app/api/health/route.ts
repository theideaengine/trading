import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { logger } from "@/lib/logger";
import Redis from "ioredis";

/**
 * GET /api/health — public (Docker polls it without a session).
 *
 * Public answer: `status`, `app`, `timestamp` and one ok/error flag
 * each for the database and Redis — nothing else. Uptime, heap, version, NODE_ENV,
 * latencies and the raw error text used to be in the public body;
 * they are now returned only to a signed-in caller (`details`). Raw errors always go
 * to the server log.
 *
 * 200 when Postgres and Redis both answer, 503 otherwise — the status code is what the
 * container healthcheck reads.
 */

type Probe = { ok: boolean; latency?: number; error?: string };

async function checkDatabase(): Promise<Probe> {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, latency: Date.now() - start };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Unknown error" };
  }
}

async function checkRedis(): Promise<Probe> {
  let redis: Redis | null = null;
  const start = Date.now();
  try {
    redis = new Redis(process.env.REDIS_URL!, {
      connectTimeout: 3000,
      maxRetriesPerRequest: 1,
      lazyConnect: false,
    });
    const pong = await redis.ping();
    return pong === "PONG"
      ? { ok: true, latency: Date.now() - start }
      : { ok: false, error: "unexpected PING reply" };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Unknown error" };
  } finally {
    redis?.disconnect();
  }
}

/** A signed-in caller gets the details. Any failure here (no cookie, DB down) = anonymous. */
async function isSignedIn(): Promise<boolean> {
  try {
    return (await getSession()) !== null;
  } catch {
    return false;
  }
}

const flag = (p: Probe) => ({ status: p.ok ? "ok" : "error" });

export async function GET() {
  const [database, redis] = await Promise.all([checkDatabase(), checkRedis()]);
  const healthy = database.ok && redis.ok;

  if (!database.ok) logger.error("health: database check failed", { route: "/api/health", error: database.error });
  if (!redis.ok) logger.error("health: redis check failed", { route: "/api/health", error: redis.error });

  const body: Record<string, unknown> = {
    status: healthy ? "healthy" : "degraded",
    app: "trading-desk",
    timestamp: new Date().toISOString(),
    checks: { database: flag(database), redis: flag(redis) },
  };

  if (await isSignedIn()) {
    body.details = {
      version: process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0",
      environment: process.env.NODE_ENV,
      uptime: process.uptime(),
      memory: {
        used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
      },
      checks: {
        database,
        redis,
      },
    };
  }

  return NextResponse.json(body, {
    status: healthy ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
