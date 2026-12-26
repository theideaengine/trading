import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/setup: the first-run endpoint.

class FakeSetupDoneError extends Error {}
const order: string[] = [];
const openDemo = vi.fn();
const createOwner = vi.fn();
const createSession = vi.fn(async () => void order.push("createSession"));
const deleteSession = vi.fn(async () => void order.push("deleteSession"));
const setupRateLimit = vi.fn();

vi.mock("@/lib/setup", () => ({
  openDemo: (...a: unknown[]) => openDemo(...a),
  createOwner: (...a: unknown[]) => createOwner(...a),
  SetupDoneError: FakeSetupDoneError,
}));
vi.mock("@/lib/auth", () => ({
  createSession: (...a: unknown[]) => (createSession as (...x: unknown[]) => unknown)(...a),
  deleteSession: (...a: unknown[]) => (deleteSession as (...x: unknown[]) => unknown)(...a),
}));
vi.mock("@/lib/rateLimit", () => ({
  setupRateLimit: (...a: unknown[]) => setupRateLimit(...a),
  rateLimitResponse: () => new Response(JSON.stringify({ success: false, error: "Too many attempts." }), { status: 429 }),
}));

const post = (body: unknown) =>
  new NextRequest("http://127.0.0.1:3173/api/setup", {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "test-agent" },
    body: JSON.stringify(body),
  });

describe("POST /api/setup", () => {
  let POST: (r: NextRequest) => Promise<Response>;

  beforeEach(async () => {
    order.length = 0;
    openDemo.mockReset().mockResolvedValue({ id: "demo-1", email: "demo@example.com" });
    createOwner.mockReset().mockResolvedValue({ id: "owner-1", email: "me@example.com" });
    createSession.mockClear();
    deleteSession.mockClear();
    setupRateLimit.mockReset().mockResolvedValue({ success: true });
    ({ POST } = await import("@/app/api/setup/route"));
  });

  it("opens the demo and signs in", async () => {
    const res = await POST(post({ mode: "demo" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { ok: true } });
    expect(openDemo).toHaveBeenCalledTimes(1);
    expect(createOwner).not.toHaveBeenCalled();
    expect(createSession).toHaveBeenCalledWith("demo-1", "test-agent");
  });

  it("creates the owner, clears an old session first, then signs in", async () => {
    const res = await POST(post({ mode: "own", email: "me@example.com", password: "a-long-enough-pw" }));
    expect(res.status).toBe(200);
    expect(createOwner).toHaveBeenCalledWith("me@example.com", "a-long-enough-pw", "EUR");
    expect(order).toEqual(["deleteSession", "createSession"]);
  });

  it("passes the chosen base currency on to the new owner", async () => {
    const res = await POST(post({ mode: "own", email: "me@example.com", password: "a-long-enough-pw", baseCurrency: "GBP" }));
    expect(res.status).toBe(200);
    expect(createOwner).toHaveBeenCalledWith("me@example.com", "a-long-enough-pw", "GBP");
  });

  it("answers 400 for a base currency the app does not support", async () => {
    const res = await POST(post({ mode: "own", email: "me@example.com", password: "a-long-enough-pw", baseCurrency: "XYZ" }));
    expect(res.status).toBe(400);
    expect(createOwner).not.toHaveBeenCalled();
  });

  it("answers 400 for a short password and does not touch the database", async () => {
    const res = await POST(post({ mode: "own", email: "me@example.com", password: "short" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/12 characters/);
    expect(createOwner).not.toHaveBeenCalled();
    expect(createSession).not.toHaveBeenCalled();
  });

  it("answers 400 for an unknown mode", async () => {
    expect((await POST(post({ mode: "other" }))).status).toBe(400);
  });

  it("answers 409 once an owner exists, and starts no session", async () => {
    openDemo.mockRejectedValue(new FakeSetupDoneError());
    const res = await POST(post({ mode: "demo" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already set up/);
    expect(createSession).not.toHaveBeenCalled();
  });

  it("answers 500 without details for any other failure", async () => {
    createOwner.mockRejectedValue(new Error("connection refused 10.0.0.5"));
    const res = await POST(post({ mode: "own", email: "me@example.com", password: "a-long-enough-pw" }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("10.0.0.5");
  });

  it("stops at the rate limit before reading the body", async () => {
    setupRateLimit.mockResolvedValue({ success: false });
    const res = await POST(post({ mode: "demo" }));
    expect(res.status).toBe(429);
    expect(openDemo).not.toHaveBeenCalled();
  });
});
