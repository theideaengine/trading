import { afterEach, describe, expect, it, vi } from "vitest";

// routeLogger (src/lib/routeLogger.ts): the logger route handlers import, so every
// route log line carries the proxy's x-request-id + path.

const headersMock = vi.fn();
vi.mock("next/headers", () => ({ headers: () => headersMock(), cookies: vi.fn() }));

const lines = () => {
  const out: Record<string, unknown>[] = [];
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation((s: unknown) => {
      out.push(JSON.parse(String(s)));
    });
  }
  return out;
};

afterEach(() => {
  vi.restoreAllMocks();
  headersMock.mockReset();
});

describe("withRequestMeta", () => {
  it("puts requestId + route in front of the caller's meta", async () => {
    const { withRequestMeta } = await import("@/lib/routeLogger");
    const h = new Headers({ "x-request-id": "req-1", "x-request-path": "/api/tax" });
    expect(withRequestMeta(h, { year: 2031 })).toEqual({ requestId: "req-1", route: "/api/tax", year: 2031 });
    expect(withRequestMeta(h)).toEqual({ requestId: "req-1", route: "/api/tax" });
  });

  it("lets an explicit requestId / route from the caller win", async () => {
    const { withRequestMeta } = await import("@/lib/routeLogger");
    const h = new Headers({ "x-request-id": "req-1", "x-request-path": "/api/x" });
    expect(withRequestMeta(h, { requestId: "mine", route: "/api/auth/login" })).toEqual({
      requestId: "mine",
      route: "/api/auth/login",
    });
  });

  it("returns the meta untouched when the headers carry neither field", async () => {
    const { withRequestMeta } = await import("@/lib/routeLogger");
    const meta = { a: 1 };
    expect(withRequestMeta(new Headers(), meta)).toBe(meta);
    expect(withRequestMeta(null, meta)).toBe(meta);
    expect(withRequestMeta(undefined)).toBeUndefined();
  });
});

describe("routeLogger", () => {
  it("adds the request id + path inside a request", async () => {
    const out = lines();
    headersMock.mockResolvedValue(new Headers({ "x-request-id": "req-9", "x-request-path": "/api/alerts" }));
    const { routeLogger } = await import("@/lib/routeLogger");
    routeLogger.error("Alerts GET error", { error: "boom" });
    await vi.waitFor(() => expect(out).toHaveLength(1));
    expect(out[0]).toMatchObject({
      level: "error",
      message: "Alerts GET error",
      meta: { requestId: "req-9", route: "/api/alerts", error: "boom" },
    });
  });

  it("writes the line at once, unchanged, when there is no request scope (headers() throws)", async () => {
    const out = lines();
    headersMock.mockImplementation(() => {
      throw new Error("`headers` was called outside a request scope");
    });
    const { routeLogger } = await import("@/lib/routeLogger");
    routeLogger.warn("background job", { n: 1 });
    expect(out).toEqual([expect.objectContaining({ level: "warn", message: "background job", meta: { n: 1 } })]);
  });

  it("still writes the line when headers() rejects", async () => {
    const out = lines();
    headersMock.mockRejectedValue(new Error("gone"));
    const { routeLogger } = await import("@/lib/routeLogger");
    routeLogger.info("after the response", { ok: true });
    await vi.waitFor(() => expect(out).toHaveLength(1));
    expect(out[0]).toMatchObject({ level: "info", message: "after the response", meta: { ok: true } });
  });
});
