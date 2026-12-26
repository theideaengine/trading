import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { jwtSecretKey } from "@/lib/jwtSecret";

// Next.js 16 request proxy (the successor of `middleware.ts`).

const publicRoutes = ["/login", "/setup", "/api/auth/login", "/api/setup", "/api/health"];

const publicPrefixes = ["/_next", "/favicon", "/api/health"];

// Cron-callable routes: allowed through WITHOUT a session ONLY when the
// request carries an x-cron-secret header. The secret is NOT validated here
// (edge runtime — no timing-safe compare); each route validates it against
// CRON_SECRET with a timing-safe comparison and fails closed.
const cronRoutes = [
  "/api/alerts/check",
  "/api/forex/refresh",
  "/api/performance/snapshot",
  "/api/portfolio/sync", // also a normal session route (the Sync buttons): CSRF still applies without the header
];

// Per-IP ceilings for /api/* — one place, so a per-route limiter cannot be forgotten
// (the Redis limiters in `rateLimit.ts` cover auth + AI; this bounds the other ~65).
// Deliberately generous for a single-user app: it stops a runaway loop or a scripted
// probe, not normal use. Edge runtime → in-memory per process; the app is bound to
// 127.0.0.1 with nothing in front, so every caller shares one bucket.
const API_WRITE_PER_MIN = 120;
const API_READ_PER_MIN = 1200;
const WINDOW_MS = 60_000;
const buckets = new Map<string, { count: number; reset: number }>();

function overCeiling(key: string, max: number): number | null {
  const now = Date.now();
  const w = buckets.get(key);
  if (!w || now > w.reset) {
    buckets.set(key, { count: 1, reset: now + WINDOW_MS });
    return null;
  }
  w.count++;
  return w.count > max ? Math.ceil((w.reset - now) / 1000) : null;
}

// Content-Security-Policy.
//
// Authenticated pages get a per-request nonce + 'strict-dynamic': Next stamps the nonce on its own scripts (it reads
// it off the REQUEST's CSP header) and the root layout hands it to client code via
// `x-nonce`; anything those trusted scripts inject (webpack chunks, the TradingView
// loader) inherits trust. 'unsafe-inline' is gone from script-src there. The host
// entries stay as the CSP2 fallback — CSP3 browsers ignore them under 'strict-dynamic'.
//
// Public pages (/login, prerendered at build time) cannot receive a per-request
// nonce, so they keep 'self' 'unsafe-inline'.
//
// 'wasm-unsafe-eval' is not allowed: nothing in the app loads WebAssembly.
// style-src keeps 'unsafe-inline' — MUI/emotion inserts <style> tags at runtime.
function buildCsp(nonce?: string): string {
  const scriptSrc = nonce
    ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://s3.tradingview.com`
    : "script-src 'self' 'unsafe-inline' https://s3.tradingview.com";
  return [
    "default-src 'self'",
    // s3.tradingview.com hosts the Advanced Chart embed loader script.
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://s3.tradingview.com https://www.tradingview-widget.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // The TradingView Advanced Chart renders inside an iframe from
    // www.tradingview-widget.com (assets from s.tradingview.com).
    "frame-src 'self' https://www.tradingview-widget.com https://s.tradingview.com",
    "frame-ancestors 'none'",
  ].join("; ");
}

const PUBLIC_CSP = buildCsp();

function newNonce(): string {
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return btoa(String.fromCharCode(...buf));
}

// Attach security headers to a response (public CSP unless a nonce policy is given)
function applySecurityHeaders(response: NextResponse, csp: string = PUBLIC_CSP): NextResponse {
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    'camera=(), microphone=(), geolocation=(), unload=*',
  );
  return response;
}

/**
 * Pass the request on with a fresh correlation id. Every request gets one — public
 * ones too — and it is always overwritten, so a client cannot choose its own. Route
 * handlers read it with `requestIdOf(request)` and put it on their log lines.
 *
 * `withNonce` (authenticated requests): a fresh nonce goes on the request as
 * `x-nonce` (read by the root layout) and inside the request's own CSP header (read
 * by Next to stamp its scripts), and the matching policy goes on the response.
 * A client-sent `x-nonce` is always dropped.
 */
function passThrough(
  request: NextRequest,
  extra?: (h: Headers) => void,
  withNonce = false,
): NextResponse {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-request-id", crypto.randomUUID());
  // The path as the proxy saw it, for route log lines (`routeLogger`); always
  // overwritten, like the id, so a client cannot choose it.
  requestHeaders.set("x-request-path", request.nextUrl.pathname);
  requestHeaders.delete("x-nonce");
  requestHeaders.delete("content-security-policy");
  let csp = PUBLIC_CSP;
  if (withNonce) {
    const nonce = newNonce();
    csp = buildCsp(nonce);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);
  }
  extra?.(requestHeaders);
  return applySecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }), csp);
}

// Host allowlist (DNS-rebinding / stray-vhost guard). A 127.0.0.1 bind does not stop a page that rebinds its own domain to
// 127.0.0.1, so an unknown or missing Host → 421 before anything else. Defaults: the published
// loopback port + the container's :3000 (healthcheck); ALLOWED_HOSTS (comma list) overrides.
// A browser leaves the default port out of the Host header, so "localhost:80" also allows "localhost".
const DEFAULT_HOSTS = ["127.0.0.1:3173", "localhost:3173", "127.0.0.1:3000", "localhost:3000"];
function allowedHosts(): string[] {
  const env = (process.env.ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  return env.length ? env.flatMap((h) => (h.endsWith(":80") ? [h, h.slice(0, -3)] : [h])) : DEFAULT_HOSTS;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const reqHost = request.headers.get("host")?.toLowerCase() ?? "";
  if (!allowedHosts().includes(reqHost)) {
    return new Response("Misdirected request", { status: 421, headers: { "Content-Type": "text/plain" } });
  }

  // Static-file shortcut, only for files in public/ (its root and /fonts). A page or API path whose
  // last part merely ends in ".js" or ".png" (/stock/AAPL.js, a dotted id) must still pass the checks below.
  if (/^\/(fonts\/)?[^/]+\.(ico|png|jpg|jpeg|svg|gif|webp|css|js|woff|woff2)$/.test(pathname)) {
    return applySecurityHeaders(NextResponse.next());
  }
  if (pathname.startsWith("/_next") || pathname.startsWith("/favicon")) {
    return applySecurityHeaders(NextResponse.next());
  }

  // Block dotfiles (.env, .git, etc.)
  if (pathname.startsWith("/.")) {
    return applySecurityHeaders(
      NextResponse.json({ error: "Not found" }, { status: 404 }),
    );
  }

  const isWrite = ["POST", "PUT", "PATCH", "DELETE"].includes(request.method);
  const isCron = cronRoutes.includes(pathname) && !!request.headers.get("x-cron-secret");

  // Ceiling on every API route except health (Docker polls it) and the cron
  // routes (their own secret gates them).
  if (pathname.startsWith("/api/") && pathname !== "/api/health" && !isCron) {
    const retry = overCeiling(isWrite ? "api:w" : "api:r", isWrite ? API_WRITE_PER_MIN : API_READ_PER_MIN);
    if (retry !== null) {
      return applySecurityHeaders(
        NextResponse.json(
          { error: "Too many requests. Please slow down and try again shortly." },
          { status: 429, headers: { "Retry-After": String(retry) } },
        ),
      );
    }
  }

  // CSRF protection for state-changing API requests, the login route included.
  // The cron routes use the x-cron-secret header instead of Origin.
  // Only a request that actually carries the cron header skips the Origin check, so a
  // session POST to a cron-callable route (Sync now, Snapshot) keeps its CSRF guard.
  if (isWrite && pathname.startsWith("/api/") && !isCron) {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (origin && host) {
      try {
        if (new URL(origin).host !== host) {
          return applySecurityHeaders(
            NextResponse.json({ error: "CSRF validation failed" }, { status: 403 }),
          );
        }
      } catch {
        // `Origin: null` (sandboxed iframe, some cross-site redirects) is not a URL —
        // refuse it as a CSRF failure rather than throwing into a 500.
        return applySecurityHeaders(
          NextResponse.json({ error: "CSRF validation failed" }, { status: 403 }),
        );
      }
    } else {
      // Fail closed: reject any state-changing request missing Origin OR Host.
      return applySecurityHeaders(
        NextResponse.json(
          { error: "CSRF validation failed: missing Origin or Host" },
          { status: 403 },
        ),
      );
    }
  }

  if (publicRoutes.includes(pathname) || publicPrefixes.some((p) => pathname.startsWith(p))) {
    return passThrough(request);
  }

  // Cron pipeline: pass through to the route handler, which validates the
  // secret (timing-safe) and rejects with 401/503 when it doesn't check out.
  if (isCron) {
    return passThrough(request);
  }

  const sessionCookie = request.cookies.get("tradingdesk_session");

  if (!sessionCookie?.value) {
    if (pathname.startsWith("/api/")) {
      return applySecurityHeaders(
        NextResponse.json(
          { error: "Unauthorized", authenticated: false },
          { status: 401 },
        ),
      );
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  try {
    let secret: Uint8Array;
    try {
      secret = jwtSecretKey();
    } catch {
      // Missing or weak: a setup mistake, not an expired session, so the cookie stays.
      return applySecurityHeaders(
        NextResponse.json(
          { error: "Server configuration error" },
          { status: 500 },
        ),
      );
    }

    const { payload } = await jwtVerify(sessionCookie.value, secret, {
      algorithms: ["HS256"],
    });

    if (payload.exp && Date.now() >= payload.exp * 1000) {
      throw new Error("Token expired");
    }

    return passThrough(
      request,
      (h) => {
        // Strip any client-supplied value before trusting our own (defense-in-depth).
        h.delete("x-user-id");
        h.set("x-user-id", payload.userId as string);
      },
      true,
    );
  } catch {
    const response = pathname.startsWith("/api/")
      ? NextResponse.json(
          { error: "Session expired", authenticated: false },
          { status: 401 },
        )
      : NextResponse.redirect(new URL("/login", request.url));

    response.cookies.delete("tradingdesk_session");
    return applySecurityHeaders(response);
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
