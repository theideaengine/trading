import { describe, expect, it, vi } from "vitest";
import { createDailyGuard, type DailyGuardDeps } from "@/lib/services/dailyRefresh";

const DAY1 = new Date("2031-11-10T08:00:00Z");
const DAY1_LATER = new Date("2031-11-10T20:00:00Z");
const DAY2 = new Date("2031-11-11T08:00:00Z");

function deps(over: Partial<DailyGuardDeps> = {}) {
  const d = {
    dayKey: (now: Date) => now.toISOString().slice(0, 10),
    hasSnapshot: vi.fn(async () => false),
    run: vi.fn(async () => {}),
    ...over,
  };
  return d;
}

describe("refresh-on-open guard", () => {
  it("runs once when there is no snapshot for today", async () => {
    const d = deps();
    const trigger = createDailyGuard(d);
    expect(await trigger("u1", DAY1)).toBe("ran");
    expect(d.run).toHaveBeenCalledTimes(1);
    expect(d.run).toHaveBeenCalledWith("u1");
  });

  it("concurrent page loads start it only once", async () => {
    let release!: () => void;
    const d = deps({ run: vi.fn(() => new Promise<void>((r) => (release = r))) });
    const trigger = createDailyGuard(d);
    const first = trigger("u1", DAY1);
    const second = trigger("u1", DAY1);
    const third = trigger("u1", DAY1);
    expect(await second).toBe("claimed");
    expect(await third).toBe("claimed");
    await vi.waitFor(() => expect(d.run).toHaveBeenCalledTimes(1));
    release();
    expect(await first).toBe("ran");
    expect(d.hasSnapshot).toHaveBeenCalledTimes(1);
  });

  it("one run per day: a later load the same day does nothing, the next day runs again", async () => {
    const d = deps();
    const trigger = createDailyGuard(d);
    await trigger("u1", DAY1);
    expect(await trigger("u1", DAY1_LATER)).toBe("claimed");
    expect(await trigger("u1", DAY2)).toBe("ran");
    expect(d.run).toHaveBeenCalledTimes(2);
  });

  it("users are guarded separately", async () => {
    const d = deps();
    const trigger = createDailyGuard(d);
    expect(await trigger("u1", DAY1)).toBe("ran");
    expect(await trigger("u2", DAY1)).toBe("ran");
  });

  it("skips the work when today's snapshot already exists (e.g. after a container restart)", async () => {
    const d = deps({ hasSnapshot: vi.fn(async () => true) });
    const trigger = createDailyGuard(d);
    expect(await trigger("u1", DAY1)).toBe("fresh");
    expect(d.run).not.toHaveBeenCalled();
  });

  it("a failed run is not retried the same day and never throws", async () => {
    const d = deps({ run: vi.fn(async () => { throw new Error("yahoo down"); }) });
    const trigger = createDailyGuard(d);
    expect(await trigger("u1", DAY1)).toBe("failed");
    expect(await trigger("u1", DAY1_LATER)).toBe("claimed");
    expect(d.run).toHaveBeenCalledTimes(1);
  });

  it("a failed snapshot lookup (DB down) releases the claim so the next load can try", async () => {
    const hasSnapshot = vi.fn(async () => false).mockRejectedValueOnce(new Error("db down"));
    const d = deps({ hasSnapshot });
    const trigger = createDailyGuard(d);
    expect(await trigger("u1", DAY1)).toBe("failed");
    expect(await trigger("u1", DAY1)).toBe("ran");
  });
});
