import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

let createRateLimiter: typeof import("@/lib/rateLimit").createRateLimiter;
let rateLimitResponse: typeof import("@/lib/rateLimit").rateLimitResponse;
let clientKey: typeof import("@/lib/rateLimit").clientKey;

function makeRequest(ip = "127.0.0.1"): NextRequest {
  return new NextRequest("http://localhost:3173/api/test", {
    headers: { "x-forwarded-for": ip },
  });
}

beforeEach(async () => {
  vi.resetModules();
  const mod = await import("@/lib/rateLimit");
  createRateLimiter = mod.createRateLimiter;
  rateLimitResponse = mod.rateLimitResponse;
  clientKey = mod.clientKey;
  delete process.env.TRUST_PROXY_HOPS;
  delete process.env.TRUST_PROXY;
});

describe("createRateLimiter", () => {
  it("allows requests under the limit", async () => {
    const limiter = createRateLimiter({
      maxRequests: 5,
      windowMs: 60000,
      keyPrefix: "test1",
    });
    const req = makeRequest("10.0.0.1");

    const result = await limiter(req);
    expect(result.success).toBe(true);
    expect(result.limit).toBe(5);
    expect(result.remaining).toBe(4);
  });

  it("blocks requests over the limit", async () => {
    const limiter = createRateLimiter({
      maxRequests: 3,
      windowMs: 60000,
      keyPrefix: "test2",
    });
    const req = makeRequest("10.0.0.2");

    await limiter(req); // 1
    await limiter(req); // 2
    await limiter(req); // 3
    const result = await limiter(req); // 4 — over limit

    expect(result.success).toBe(false);
    expect(result.remaining).toBe(0);
  });

  it("gives one attempt back, and never goes below zero", async () => {
    const limiter = createRateLimiter({ maxRequests: 2, windowMs: 60000, keyPrefix: "test-back" });
    const req = makeRequest("10.0.0.9");
    await limiter.giveBack(req); // nothing counted yet
    for (let i = 0; i < 6; i++) {
      expect((await limiter(req)).success).toBe(true);
      await limiter.giveBack(req);
    }
    await limiter(req);
    await limiter(req);
    expect((await limiter(req)).success).toBe(false);
  });

  it("tracks remaining correctly", async () => {
    const limiter = createRateLimiter({
      maxRequests: 5,
      windowMs: 60000,
      keyPrefix: "test3",
    });
    const req = makeRequest("10.0.0.3");

    const r1 = await limiter(req);
    expect(r1.remaining).toBe(4);

    const r2 = await limiter(req);
    expect(r2.remaining).toBe(3);

    const r3 = await limiter(req);
    expect(r3.remaining).toBe(2);
  });

  it("does NOT let a rotated X-Forwarded-For escape the limit (no trusted proxy)", async () => {
    const limiter = createRateLimiter({
      maxRequests: 2,
      windowMs: 60000,
      keyPrefix: "test4",
    });

    await limiter(makeRequest("10.0.0.10")); // 1
    await limiter(makeRequest("10.0.0.11")); // 2 — spoofed "other client"
    const r = await limiter(makeRequest("10.0.0.12")); // 3 — still one bucket
    expect(r.success).toBe(false);
  });

  it("ignores X-Real-IP from the client too", async () => {
    const limiter = createRateLimiter({
      maxRequests: 1,
      windowMs: 60000,
      keyPrefix: "test6",
    });
    const a = new NextRequest("http://localhost:3173/api/test", {
      headers: { "x-real-ip": "5.5.5.5" },
    });
    const b = new NextRequest("http://localhost:3173/api/test", {
      headers: { "x-real-ip": "6.6.6.6" },
    });
    expect((await limiter(a)).success).toBe(true);
    expect((await limiter(b)).success).toBe(false);
  });

  it("with TRUST_PROXY_HOPS=1 keys on the entry the trusted proxy appended", async () => {
    process.env.TRUST_PROXY_HOPS = "1";
    const limiter = createRateLimiter({
      maxRequests: 1,
      windowMs: 60000,
      keyPrefix: "test5",
    });
    // Client-forged left entries vary; the proxy-appended right entry decides.
    const forged1 = new NextRequest("http://localhost:3173/api/test", {
      headers: { "x-forwarded-for": "1.1.1.1, 9.9.9.9" },
    });
    const forged2 = new NextRequest("http://localhost:3173/api/test", {
      headers: { "x-forwarded-for": "2.2.2.2, 9.9.9.9" },
    });
    const other = new NextRequest("http://localhost:3173/api/test", {
      headers: { "x-forwarded-for": "8.8.8.8" },
    });
    expect((await limiter(forged1)).success).toBe(true);
    expect((await limiter(forged2)).success).toBe(false); // same real client
    expect((await limiter(other)).success).toBe(true); // a different client
  });

  it("uses custom identifier over IP", async () => {
    const limiter = createRateLimiter({
      maxRequests: 2,
      windowMs: 60000,
      keyPrefix: "test7",
    });
    const req = makeRequest("10.0.0.20");

    await limiter(req, "custom-id"); // 1
    await limiter(req, "custom-id"); // 2
    const blocked = await limiter(req, "custom-id"); // 3
    expect(blocked.success).toBe(false);

    // Same IP but different identifier — separate counter
    const allowed = await limiter(req, "other-id");
    expect(allowed.success).toBe(true);
  });
});

describe("rateLimitResponse", () => {
  it("returns 429 when rate limit exceeded", async () => {
    const result = {
      success: false,
      limit: 5,
      remaining: 0,
      reset: Date.now() + 60000,
    };
    const response = rateLimitResponse(result);

    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body.error).toBe("Too many requests, please try again later.");
  });

  it("includes rate limit headers", async () => {
    const reset = Date.now() + 60000;
    const result = { success: false, limit: 10, remaining: 0, reset };
    const response = rateLimitResponse(result);

    expect(response.headers.get("X-RateLimit-Limit")).toBe("10");
    expect(response.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(response.headers.get("X-RateLimit-Reset")).toBe(reset.toString());
  });

  it("uses custom message", async () => {
    const result = {
      success: false,
      limit: 5,
      remaining: 0,
      reset: Date.now() + 60000,
    };
    const response = rateLimitResponse(result, "Custom rate limit message");
    const body = await response.json();
    expect(body.error).toBe("Custom rate limit message");
  });
});

describe("clientKey", () => {
  const req = (xff?: string) =>
    new NextRequest("http://localhost:3173/api/test", {
      headers: xff ? { "x-forwarded-for": xff } : {},
    });

  it("returns the shared bucket when no proxy is trusted", () => {
    expect(clientKey(req("1.2.3.4"), 0)).toBe("direct");
    expect(clientKey(req(), 0)).toBe("direct");
  });

  it("takes the Nth entry from the right for N trusted hops", () => {
    expect(clientKey(req("6.6.6.6, 1.1.1.1, 10.0.0.2"), 2)).toBe("1.1.1.1");
    expect(clientKey(req("1.1.1.1"), 1)).toBe("1.1.1.1");
  });

  it("falls back to the shared bucket on a short or junk header", () => {
    expect(clientKey(req("1.1.1.1"), 2)).toBe("direct");
    expect(clientKey(req("<script>"), 1)).toBe("direct");
  });
});

describe("trustedProxyHops", () => {
  it("trusts nothing when neither variable is set", async () => {
    const { trustedProxyHops } = await import("@/lib/rateLimit");
    expect(trustedProxyHops({})).toBe(0);
  });

  it("reads TRUST_PROXY_HOPS=N", async () => {
    const { trustedProxyHops } = await import("@/lib/rateLimit");
    expect(trustedProxyHops({ TRUST_PROXY_HOPS: "2" })).toBe(2);
    expect(trustedProxyHops({ TRUST_PROXY_HOPS: "0" })).toBe(0);
    expect(trustedProxyHops({ TRUST_PROXY_HOPS: "junk" })).toBe(0);
  });

  it("treats TRUST_PROXY=1 as one hop when HOPS is unset", async () => {
    const { trustedProxyHops } = await import("@/lib/rateLimit");
    expect(trustedProxyHops({ TRUST_PROXY: "1" })).toBe(1);
    expect(trustedProxyHops({ TRUST_PROXY: "true" })).toBe(1);
    expect(trustedProxyHops({ TRUST_PROXY: "0" })).toBe(0);
  });

  it("lets TRUST_PROXY_HOPS win over TRUST_PROXY", async () => {
    const { trustedProxyHops } = await import("@/lib/rateLimit");
    expect(trustedProxyHops({ TRUST_PROXY_HOPS: "0", TRUST_PROXY: "1" })).toBe(0);
    expect(trustedProxyHops({ TRUST_PROXY_HOPS: "3", TRUST_PROXY: "1" })).toBe(3);
  });

  it("clientKey honours TRUST_PROXY=1 from the environment", async () => {
    process.env.TRUST_PROXY = "1";
    const { clientKey: key } = await import("@/lib/rateLimit");
    const req = new NextRequest("http://localhost:3173/api/test", {
      headers: { "x-forwarded-for": "1.1.1.1, 9.9.9.9" },
    });
    expect(key(req)).toBe("9.9.9.9");
  });
});
