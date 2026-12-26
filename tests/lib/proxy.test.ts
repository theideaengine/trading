import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { SignJWT } from "jose";

// The request proxy (src/proxy.ts): CSRF on every mutating API request — login
// included since 2031-10-04 — cron routes gated by their header, 401 without a
// session, dotfiles 404, the per-process API ceiling. The test setup replaces
// NextResponse.next with a bare 200, so these assert status codes only.

let proxy: (req: NextRequest) => Promise<Response>;

beforeAll(async () => {
  process.env.JWT_SECRET = "dummy-jwt-secret-that-is-at-least-32-characters-long";
  ({ proxy } = await import("@/proxy"));
});

const BASE = "http://127.0.0.1:3173";

function req(path: string, init: { method?: string; headers?: Record<string, string>; cookie?: string } = {}) {
  const headers = new Headers({ host: "127.0.0.1:3173", ...init.headers });
  if (init.cookie) headers.set("cookie", `tradingdesk_session=${init.cookie}`);
  return new NextRequest(`${BASE}${path}`, { method: init.method ?? "GET", headers });
}

async function token() {
  return new SignJWT({ userId: "u1", email: "user@example.com", role: "USER" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
}

describe("CSRF (Origin check) on state-changing API requests", () => {
  it("refuses a login POST with no Origin — login is no longer exempt", async () => {
    expect((await proxy(req("/api/auth/login", { method: "POST" }))).status).toBe(403);
  });

  it("refuses a foreign Origin and `Origin: null`", async () => {
    expect((await proxy(req("/api/alerts", { method: "POST", headers: { origin: "https://evil.example" }, cookie: await token() }))).status).toBe(403);
    expect((await proxy(req("/api/alerts", { method: "POST", headers: { origin: "null" }, cookie: await token() }))).status).toBe(403);
  });

  it("lets a same-origin login through to the route", async () => {
    expect((await proxy(req("/api/auth/login", { method: "POST", headers: { origin: BASE } }))).status).toBe(200);
  });

  it("lets a cron route through on its header without Origin or a session", async () => {
    expect((await proxy(req("/api/alerts/check", { method: "POST", headers: { "x-cron-secret": "x" } }))).status).toBe(200);
    // without the header it is an ordinary protected route: CSRF first (no Origin → 403),
    // then no session → 401 (since 2031-10-19 only the header skips the Origin check)
    expect((await proxy(req("/api/alerts/check", { method: "POST" }))).status).toBe(403);
    expect((await proxy(req("/api/alerts/check", { method: "POST", headers: { origin: BASE } }))).status).toBe(401);
  });

  it("broker sync: cron header passes without Origin; a session POST without Origin is still refused (2031-10-19)", async () => {
    expect((await proxy(req("/api/portfolio/sync", { method: "POST", headers: { "x-cron-secret": "x" } }))).status).toBe(200);
    expect((await proxy(req("/api/portfolio/sync", { method: "POST", cookie: await token() }))).status).toBe(403);
    expect((await proxy(req("/api/portfolio/sync", { method: "POST", headers: { origin: BASE }, cookie: await token() }))).status).toBe(200);
  });
});

describe("authentication + hygiene", () => {
  it("answers 401 on a protected API route without a session cookie", async () => {
    expect((await proxy(req("/api/alerts"))).status).toBe(401);
  });

  it("redirects a protected page without a session to /login", async () => {
    const res = await proxy(req("/dashboard"));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/login");
  });

  it("passes a valid session on", async () => {
    expect((await proxy(req("/api/alerts", { cookie: await token() }))).status).toBe(200);
  });

  it("gives an /api path that ends in a static extension no shortcut", async () => {
    // a static asset still passes without a session
    expect((await proxy(req("/logo.png"))).status).toBe(200);
    expect((await proxy(req("/fonts/outfit-latin.woff2"))).status).toBe(200);
    // a page whose last part looks like a file does not
    expect((await proxy(req("/stock/AAPL.js"))).status).toBe(307);
    // an API path with the same ending: CSRF first, then the session gate
    expect((await proxy(req("/api/watchlists/abc.js", { method: "DELETE" }))).status).toBe(403);
    expect((await proxy(req("/api/watchlists/abc.js", { method: "DELETE", headers: { origin: "https://evil.example" }, cookie: await token() }))).status).toBe(403);
    expect((await proxy(req("/api/watchlists/abc.js", { method: "DELETE", headers: { origin: BASE } }))).status).toBe(401);
    expect((await proxy(req("/api/stocks/BRK.js"))).status).toBe(401);
    expect((await proxy(req("/api/stocks/BRK.js", { cookie: await token() }))).status).toBe(200);
  });

  it("answers 404 to dotfile paths", async () => {
    expect((await proxy(req("/.env"))).status).toBe(404);
  });

  it("never throttles the health check", async () => {
    for (let i = 0; i < 700; i++) await proxy(req("/api/health"));
    expect((await proxy(req("/api/health"))).status).toBe(200);
  });

  it("throttles API reads after 1200 a minute", async () => {
    const t = await token();
    let last = 0;
    for (let i = 0; i < 1201; i++) last = (await proxy(req("/api/forex", { cookie: t }))).status;
    expect(last).toBe(429);
  });
});

describe("Content-Security-Policy split (nonce on authenticated pages)", () => {
  const scriptSrc = (res: Response) =>
    (res.headers.get("content-security-policy") ?? "")
      .split(";")
      .map((d) => d.trim())
      .find((d) => d.startsWith("script-src")) ?? "";

  it("gives an authenticated page a nonce + 'strict-dynamic' policy without 'unsafe-inline'", async () => {
    const src = scriptSrc(await proxy(req("/dashboard", { cookie: await token() })));
    expect(src).toMatch(/'nonce-[A-Za-z0-9+/=]{16,}'/);
    expect(src).toContain("'strict-dynamic'");
    expect(src).not.toContain("'unsafe-inline'");
    expect(src).not.toContain("wasm-unsafe-eval");
    expect(src).toContain("https://s3.tradingview.com");
  });

  it("mints a fresh nonce per request", async () => {
    const t = await token();
    const a = scriptSrc(await proxy(req("/portfolio", { cookie: t })));
    const b = scriptSrc(await proxy(req("/portfolio", { cookie: t })));
    expect(a).not.toBe(b);
  });

  it("keeps the prerendered /login on 'unsafe-inline' with no nonce", async () => {
    const src = scriptSrc(await proxy(req("/login")));
    expect(src).toContain("'unsafe-inline'");
    expect(src).not.toContain("'nonce-");
    expect(src).not.toContain("'strict-dynamic'");
  });

  it("keeps the TradingView frame allow-listed", async () => {
    const csp = (await proxy(req("/dashboard", { cookie: await token() }))).headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-src 'self' https://www.tradingview-widget.com https://s.tradingview.com");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
  });
});

describe("Host allowlist", () => {
  it("allows a host without its port when the app runs on port 80", async () => {
    process.env.ALLOWED_HOSTS = "localhost:80,127.0.0.1:3000,";
    try {
      expect((await proxy(req("/api/health", { headers: { host: "localhost" } }))).status).toBe(200);
      expect((await proxy(req("/api/health", { headers: { host: "127.0.0.1" } }))).status).toBe(421);
      expect((await proxy(req("/api/health", { headers: { host: "" } }))).status).toBe(421);
    } finally {
      delete process.env.ALLOWED_HOSTS;
    }
  });

  it("421 for an unknown or missing Host; loopback + container hosts pass; ALLOWED_HOSTS overrides", async () => {
    expect((await proxy(req("/api/health", { headers: { host: "evil.example" } }))).status).toBe(421);
    expect((await proxy(req("/login", { headers: { host: "evil.example" } }))).status).toBe(421);
    const noHost = req("/api/health");
    noHost.headers.delete("host");
    expect((await proxy(noHost)).status).toBe(421);
    for (const host of ["127.0.0.1:3173", "localhost:3173", "127.0.0.1:3000"]) {
      expect((await proxy(req("/api/health", { headers: { host } }))).status, host).not.toBe(421);
    }
    process.env.ALLOWED_HOSTS = "other.example:1";
    try {
      expect((await proxy(req("/api/health"))).status).toBe(421);
      expect((await proxy(req("/api/health", { headers: { host: "other.example:1" } }))).status).not.toBe(421);
    } finally {
      delete process.env.ALLOWED_HOSTS;
    }
  });
});

describe("JWT_SECRET strength", () => {
  it.each(["short-secret", "changeme-changeme-changeme-changeme", ""])("refuses to verify with %j", async (weak) => {
    const strong = process.env.JWT_SECRET;
    const cookie = await new SignJWT({ userId: "u1" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(weak || "x"));
    process.env.JWT_SECRET = weak;
    try {
      // A page, not an API path: the per-minute API ceiling tests above have used up the shared bucket.
      expect((await proxy(req("/dashboard", { cookie }))).status).toBe(500);
    } finally {
      process.env.JWT_SECRET = strong;
    }
  });
});
