import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// POST /api/portfolio/sync — session path (unchanged: syncs the caller, may create the
// books) and the cron path (x-cron-secret, fail-closed; only owners of an existing
// broker book, never creates a book). Added 2031-10-19.

const verifyAuth = vi.fn();
const syncBrokers = vi.fn();
const brokerBookOwners = vi.fn();
const isBrokerSyncOwner = vi.fn();

vi.mock("@/lib/auth", () => ({ verifyAuth: () => verifyAuth() }));
vi.mock("@/lib/services/brokerSync", () => ({
  syncBrokers: (...a: unknown[]) => syncBrokers(...a),
  brokerBookOwners: () => brokerBookOwners(),
  brokerSyncStatus: vi.fn(async () => []),
  isBrokerSyncOwner: (...a: unknown[]) => isBrokerSyncOwner(...a),
  SYNC_OWNER_ONLY: "Broker sync is limited to the administrator account",
}));

function post(headers: Record<string, string> = {}) {
  return new NextRequest("http://127.0.0.1:3173/api/portfolio/sync", { method: "POST", headers });
}

let POST: (r: NextRequest) => Promise<Response>;
let GET: () => Promise<Response>;

beforeEach(async () => {
  verifyAuth.mockReset();
  syncBrokers.mockReset().mockResolvedValue([{ broker: "T212", ok: true }]);
  brokerBookOwners.mockReset().mockResolvedValue(["owner-1"]);
  isBrokerSyncOwner.mockReset().mockImplementation(async (id: string) => id === "u1");
  ({ POST, GET } = await import("@/app/api/portfolio/sync/route"));
});

afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe("POST /api/portfolio/sync", () => {
  it("session: syncs the signed-in user with the default (book-creating) mode", async () => {
    verifyAuth.mockResolvedValue({ userId: "u1" });
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(syncBrokers).toHaveBeenCalledWith("u1");
    expect(brokerBookOwners).not.toHaveBeenCalled();
  });

  it("cron: right secret syncs only the existing book owners, never creating books", async () => {
    verifyAuth.mockRejectedValue(new Error("no session"));
    process.env.CRON_SECRET = "s3cret";
    const res = await POST(post({ "x-cron-secret": "s3cret" }));
    expect(res.status).toBe(200);
    expect(syncBrokers).toHaveBeenCalledTimes(1);
    expect(syncBrokers).toHaveBeenCalledWith("owner-1", { createBooks: false });
  });

  it("cron: wrong secret → 401, CRON_SECRET unset → 503, no header → 401; nothing synced", async () => {
    verifyAuth.mockRejectedValue(new Error("no session"));
    process.env.CRON_SECRET = "s3cret";
    expect((await POST(post({ "x-cron-secret": "nope" }))).status).toBe(401);
    expect((await POST(post())).status).toBe(401);
    delete process.env.CRON_SECRET;
    expect((await POST(post({ "x-cron-secret": "s3cret" }))).status).toBe(503);
    expect(syncBrokers).not.toHaveBeenCalled();
  });

  it("session: a non-administrator gets 403 with the admin-only message and nothing is synced", async () => {
    verifyAuth.mockResolvedValue({ userId: "demo" });
    const res = await POST(post());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/limited to the administrator/);
    expect(syncBrokers).not.toHaveBeenCalled();
  });

  it("session + x-cron-secret together → 409 'one auth method', nothing synced", async () => {
    verifyAuth.mockResolvedValue({ userId: "u1" });
    process.env.CRON_SECRET = "s3cret";
    const res = await POST(post({ "x-cron-secret": "s3cret" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/one auth method/i);
    expect(syncBrokers).not.toHaveBeenCalled();
    expect(isBrokerSyncOwner).not.toHaveBeenCalled();
  });

  it("cron: the owner guard does not apply (unchanged cron path)", async () => {
    verifyAuth.mockRejectedValue(new Error("no session"));
    process.env.CRON_SECRET = "s3cret";
    await POST(post({ "x-cron-secret": "s3cret" }));
    expect(isBrokerSyncOwner).not.toHaveBeenCalled();
  });
});

describe("GET /api/portfolio/sync canSync", () => {
  it("owner → canSync true; other user → canSync false + reason", async () => {
    verifyAuth.mockResolvedValue({ userId: "u1" });
    expect((await (await GET()).json()).data).toMatchObject({ canSync: true });
    verifyAuth.mockResolvedValue({ userId: "demo" });
    const d = (await (await GET()).json()).data;
    expect(d.canSync).toBe(false);
    expect(d.reason).toMatch(/administrator/);
  });
});
