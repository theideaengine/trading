import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { snapshotDay } from "@/lib/services/portfolioSnapshot";

describe("snapshotDay", () => {
  const zone = process.env.TZ;
  afterAll(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it("is the local calendar day, also east and west of UTC", () => {
    for (const [tz, at, day] of [
      ["Europe/Berlin", "2030-03-05T06:00:00Z", "2030-03-05"],
      ["Europe/Berlin", "2030-03-05T23:30:00Z", "2030-03-06"],
      ["UTC", "2030-03-05T06:00:00Z", "2030-03-05"],
      ["America/New_York", "2030-03-05T02:00:00Z", "2030-03-04"],
    ]) {
      process.env.TZ = tz;
      expect(snapshotDay(new Date(at)).toISOString()).toBe(`${day}T00:00:00.000Z`);
    }
  });
});
