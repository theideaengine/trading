import { beforeEach, describe, expect, it, vi } from "vitest";

// Durable lockout on the users row : lock at 5,
// guarded counter write, race retry, fail-closed, sign-in stamp on success.

const db = vi.hoisted(() => ({
  update: vi.fn(),
  updateMany: vi.fn(),
  findUnique: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: db } }));

import { LOCKOUT_MS, MAX_FAILED_ATTEMPTS, clearFailures, lockState, registerFailure } from "@/lib/lockout";

const NOW = new Date("2031-10-04T10:00:00Z");

beforeEach(() => {
  db.update.mockReset().mockResolvedValue({});
  db.updateMany.mockReset().mockResolvedValue({ count: 1 });
  db.findUnique.mockReset();
});

describe("lockState", () => {
  it("is unlocked with no lock, or once the lock has expired", () => {
    expect(lockState(null, NOW)).toEqual({ locked: false, minutesLeft: 0 });
    expect(lockState(new Date(NOW.getTime() - 1), NOW).locked).toBe(false);
  });

  it("rounds the minutes left up and never says 0 while locked", () => {
    expect(lockState(new Date(NOW.getTime() + 1_000), NOW)).toEqual({ locked: true, minutesLeft: 1 });
    expect(lockState(new Date(NOW.getTime() + 14 * 60_000 + 1), NOW).minutesLeft).toBe(15);
  });
});

describe("registerFailure", () => {
  it("advances the counter with a guarded write below the limit", async () => {
    const state = await registerFailure("u1", 2, NOW);
    expect(state.locked).toBe(false);
    expect(db.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", failedLoginAttempts: 2 },
      data: { failedLoginAttempts: 3 },
    });
  });

  it("locks for 15 minutes on the attempt that reaches the limit and resets the counter", async () => {
    const state = await registerFailure("u1", MAX_FAILED_ATTEMPTS - 1, NOW);
    expect(state).toEqual({ locked: true, minutesLeft: 15 });
    expect(db.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { failedLoginAttempts: 0, lockedUntil: new Date(NOW.getTime() + LOCKOUT_MS) },
    });
  });

  it("re-reads and retries when another request moved the counter first (race)", async () => {
    db.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    db.findUnique.mockResolvedValueOnce({ failedLoginAttempts: 3, lockedUntil: null });
    const state = await registerFailure("u1", 2, NOW);
    expect(state.locked).toBe(false);
    expect(db.updateMany).toHaveBeenLastCalledWith({
      where: { id: "u1", failedLoginAttempts: 3 },
      data: { failedLoginAttempts: 4 },
    });
  });

  it("reports the lock when the racing request already tripped it", async () => {
    db.updateMany.mockResolvedValueOnce({ count: 0 });
    db.findUnique.mockResolvedValueOnce({ failedLoginAttempts: 0, lockedUntil: new Date(NOW.getTime() + LOCKOUT_MS) });
    expect(await registerFailure("u1", 3, NOW)).toEqual({ locked: true, minutesLeft: 15 });
  });

  it("fails closed: a database error propagates instead of letting the attempt through", async () => {
    db.updateMany.mockRejectedValueOnce(new Error("db down"));
    await expect(registerFailure("u1", 1, NOW)).rejects.toThrow("db down");
  });
});

describe("clearFailures", () => {
  it("resets the counter and the lock, and records the sign-in time", async () => {
    await clearFailures("u1", NOW);
    expect(db.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: NOW },
    });
  });
});
