import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/health: the public body carries only status / app /
// timestamp / one flag per store. Uptime, heap, NODE_ENV, latencies
// and raw error text go to a signed-in caller only (`details`).

const getSession = vi.fn();
vi.mock("@/lib/auth", () => ({ getSession: () => getSession() }));

const queryRaw = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: (...a: unknown[]) => queryRaw(...a) } }));

const ping = vi.fn();
vi.mock("ioredis", () => ({
  default: class {
    ping = () => ping();
    disconnect() {}
  },
}));

const fetchMock = vi.fn();

let GET: () => Promise<Response>;

beforeEach(async () => {
  getSession.mockReset().mockResolvedValue(null);
  queryRaw.mockReset().mockResolvedValue([{ "?column?": 1 }]);
  ping.mockReset().mockResolvedValue("PONG");
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
  ({ GET } = await import("@/app/api/health/route"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/health — anonymous caller (Docker, anyone on the loopback)", () => {
  it("returns only status, app, timestamp and the two store flags", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["app", "checks", "status", "timestamp"]);
    expect(body).toMatchObject({
      status: "healthy",
      app: "trading-desk",
      checks: { database: { status: "ok" }, redis: { status: "ok" } },
    });
    // no outgoing request for an anonymous poll
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 503 without the raw error text when a store is down", async () => {
    queryRaw.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432 secret-detail"));
    ping.mockRejectedValue(new Error("WRONGPASS secret-detail"));
    const res = await GET();
    expect(res.status).toBe(503);
    const text = JSON.stringify(await res.json());
    expect(text).toContain('"status":"degraded"');
    expect(text).toContain('"database":{"status":"error"}');
    expect(text).toContain('"redis":{"status":"error"}');
    expect(text).not.toMatch(/secret-detail|ECONNREFUSED|WRONGPASS|uptime|memory|environment|latency/);
  });

  it("treats a failing session lookup as anonymous", async () => {
    getSession.mockRejectedValue(new Error("db down"));
    const body = await (await GET()).json();
    expect(body.details).toBeUndefined();
  });
});

describe("GET /api/health — signed-in caller", () => {
  it("adds the details block (version, uptime, memory, latencies)", async () => {
    getSession.mockResolvedValue({ userId: "u1", user: { id: "u1" } });
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.checks).toEqual({ database: { status: "ok" }, redis: { status: "ok" } });
    expect(body.details).toMatchObject({
      checks: { database: { ok: true }, redis: { ok: true } },
    });
    expect(typeof body.details.uptime).toBe("number");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
