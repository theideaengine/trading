const isServer = typeof window === "undefined";
const isDev = process.env.NODE_ENV === "development";

type LogLevel = "error" | "warn" | "info" | "debug";
type LogMeta = Record<string, unknown>;

function formatLog(level: LogLevel, message: string, meta?: LogMeta) {
  return {
    timestamp: new Date().toISOString(),
    level,
    message,
    service: "trading",
    ...(meta && Object.keys(meta).length > 0 ? { meta } : {}),
  };
}

function output(level: LogLevel, entry: ReturnType<typeof formatLog>): void {
  if (isServer) {
    const logFn =
      level === "error"
        ? console.error
        : level === "warn"
          ? console.warn
          : console.log;
    logFn(JSON.stringify(entry));
  } else if (isDev) {
    const logFn =
      level === "error"
        ? console.error
        : level === "warn"
          ? console.warn
          : console.log;
    logFn(`[${level.toUpperCase()}] ${entry.message}`, entry.meta || "");
  } else if (level === "error" || level === "warn") {
    console[level](entry.message, entry.meta);
  }
}

export const logger = {
  error: (message: string, meta?: LogMeta) =>
    output("error", formatLog("error", message, meta)),
  warn: (message: string, meta?: LogMeta) =>
    output("warn", formatLog("warn", message, meta)),
  info: (message: string, meta?: LogMeta) =>
    output("info", formatLog("info", message, meta)),
  debug: (message: string, meta?: LogMeta) => {
    if (isDev) output("debug", formatLog("debug", message, meta));
  },
};

export default logger;

/** The correlation id `proxy.ts` puts on every request — pass it as `requestId` in log meta. */
export function requestIdOf(request: Request): string | undefined {
  return request.headers.get("x-request-id") ?? undefined;
}
