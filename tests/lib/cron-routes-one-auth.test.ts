import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The cron routes accept a session OR x-cron-secret — never both at once
// 2031-10-26): any header value skips the proxy's Origin check (tests/lib/proxy.test.ts
// keeps that), so a session request that also carries the header answers 409 and does no
// work. /api/portfolio/sync has the same case in portfolio-sync-route.test.ts.

const verifyAuth = vi.fn();
vi.mock("@/lib/auth", () => ({ verifyAuth: () => verifyAuth() }));
const refreshRates = vi.fn();
vi.mock("@/lib/services/forex", () => ({
  refreshRates: () => refreshRates(),
  getRate: vi.fn(),
  getAllRates: vi.fn(),
}));
const valueLive = vi.fn();
vi.mock("@/lib/services/portfolioLive", () => ({ valueLive: () => valueLive() }));

function post(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://127.0.0.1:3173${path}`, { method: "POST", headers });
}

beforeEach(() => {
  verifyAuth.mockReset().mockResolvedValue({ userId: "u1" });
  refreshRates.mockReset().mockResolvedValue([]);
  valueLive.mockReset();
  process.env.CRON_SECRET = "s3cret";
});

afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe("session + x-cron-secret together → 409, nothing runs", () => {
  it("POST /api/forex/refresh", async () => {
    const { POST } = await import("@/app/api/forex/refresh/route");
    const res = await POST(post("/api/forex/refresh", { "x-cron-secret": "s3cret" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/one auth method/i);
    expect(refreshRates).not.toHaveBeenCalled();
  });

  it("POST /api/alerts/check", async () => {
    const { POST } = await import("@/app/api/alerts/check/route");
    const res = await POST(post("/api/alerts/check", { "x-cron-secret": "s3cret" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/one auth method/i);
  });

  it("POST /api/performance/snapshot", async () => {
    const { POST } = await import("@/app/api/performance/snapshot/route");
    const res = await POST(post("/api/performance/snapshot", { "x-cron-secret": "s3cret" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/one auth method/i);
    expect(valueLive).not.toHaveBeenCalled();
  });

  it("the header is refused on its VALUE being present, not on it matching — a wrong secret with a session is 409 too", async () => {
    const { POST } = await import("@/app/api/forex/refresh/route");
    expect((await POST(post("/api/forex/refresh", { "x-cron-secret": "nope" }))).status).toBe(409);
    expect(refreshRates).not.toHaveBeenCalled();
  });
});

describe("each path alone still works (forex/refresh)", () => {
  it("session without the header → 200", async () => {
    const { POST } = await import("@/app/api/forex/refresh/route");
    expect((await POST(post("/api/forex/refresh"))).status).toBe(200);
    expect(refreshRates).toHaveBeenCalledTimes(1);
  });

  it("cron header without a session → 200 with the right secret, 401 with a wrong one", async () => {
    const { POST } = await import("@/app/api/forex/refresh/route");
    verifyAuth.mockRejectedValue(new Error("no session"));
    expect((await POST(post("/api/forex/refresh", { "x-cron-secret": "s3cret" }))).status).toBe(200);
    expect((await POST(post("/api/forex/refresh", { "x-cron-secret": "nope" }))).status).toBe(401);
    expect(refreshRates).toHaveBeenCalledTimes(1);
  });
});
