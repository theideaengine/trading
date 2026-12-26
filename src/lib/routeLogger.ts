import { headers } from "next/headers";
import { logger } from "./logger";

/**
 * The logger for route handlers (`src/app/api/**`): same calls as `logger`, and every
 * line also carries `requestId` + `route` — the correlation id and the path that
 * `src/proxy.ts` stamps on each request (`x-request-id`, `x-request-path`).
 *
 * Use it by import alias so the call sites stay as they are:
 *
 *   import { routeLogger as logger } from "@/lib/routeLogger";
 *
 * Server-only (it reads `next/headers`) — client components and shared services keep
 * using `@/lib/logger`. A `requestId` or `route` passed in the meta wins over the
 * header value. Outside a request (background job, `after()`, a unit test) the line
 * is written as is, without the two fields — logging must never throw.
 *
 * `headers()` is async in Next 16, so inside a request the line is written a tick
 * later than the call; it is started synchronously, in the request's own scope.
 */

type LogMeta = Record<string, unknown>;
type Level = "error" | "warn" | "info" | "debug";

/** Pure: put the request id + path in front of the caller's meta (the caller's keys win). */
export function withRequestMeta(
  requestHeaders: { get(name: string): string | null } | null | undefined,
  meta?: LogMeta,
): LogMeta | undefined {
  const requestId = requestHeaders?.get("x-request-id") ?? undefined;
  const route = requestHeaders?.get("x-request-path") ?? undefined;
  if (!requestId && !route) return meta;
  return {
    ...(requestId ? { requestId } : {}),
    ...(route ? { route } : {}),
    ...(meta ?? {}),
  };
}

function emit(level: Level, message: string, meta?: LogMeta): void {
  let pending: ReturnType<typeof headers>;
  try {
    pending = headers();
  } catch {
    // Not in a request scope.
    logger[level](message, meta);
    return;
  }
  Promise.resolve(pending).then(
    (h) => logger[level](message, withRequestMeta(h, meta)),
    () => logger[level](message, meta),
  );
}

export const routeLogger = {
  error: (message: string, meta?: LogMeta) => emit("error", message, meta),
  warn: (message: string, meta?: LogMeta) => emit("warn", message, meta),
  info: (message: string, meta?: LogMeta) => emit("info", message, meta),
  debug: (message: string, meta?: LogMeta) => emit("debug", message, meta),
};

export default routeLogger;
