import { describe, it, expect, vi, beforeEach } from "vitest";

let getCachedSession: typeof import("@/lib/sessionCache").getCachedSession;
let setCachedSession: typeof import("@/lib/sessionCache").setCachedSession;
let invalidateCachedSession: typeof import("@/lib/sessionCache").invalidateCachedSession;

beforeEach(async () => {
  vi.resetModules();
  const mod = await import("@/lib/sessionCache");
  getCachedSession = mod.getCachedSession;
  setCachedSession = mod.setCachedSession;
  invalidateCachedSession = mod.invalidateCachedSession;
});

const mockSession = {
  userId: "user-123",
  user: {
    id: "user-123",
    email: "test@example.com",
    name: "Test User",
    role: "USER",
  },
  expiresAt: Date.now() + 24 * 60 * 60 * 1000, // 24h from now
};

describe("sessionCache (memory fallback — no Redis)", () => {
  it("returns null for uncached token", async () => {
    const result = await getCachedSession("nonexistent-token");
    expect(result).toBeNull();
  });

  it("stores and retrieves a session", async () => {
    await setCachedSession("token-abc", mockSession);
    const result = await getCachedSession("token-abc");
    expect(result).toEqual(mockSession);
  });

  it("returns null for expired session (expiresAt in past)", async () => {
    const expiredSession = { ...mockSession, expiresAt: Date.now() - 1000 };
    await setCachedSession("token-expired", expiredSession);
    const result = await getCachedSession("token-expired");
    expect(result).toBeNull();
  });

  it("invalidates a cached session", async () => {
    await setCachedSession("token-to-invalidate", mockSession);
    const before = await getCachedSession("token-to-invalidate");
    expect(before).not.toBeNull();

    await invalidateCachedSession("token-to-invalidate");
    const after = await getCachedSession("token-to-invalidate");
    expect(after).toBeNull();
  });

  it("invalidating nonexistent token does not throw", async () => {
    await expect(
      invalidateCachedSession("nonexistent"),
    ).resolves.toBeUndefined();
  });
});
