import { describe, it, expect, vi, beforeEach } from "vitest";

// Must re-import each test to reset memory cache
let getCached: typeof import("@/lib/services/cache").getCached;
let setCache: typeof import("@/lib/services/cache").setCache;
let TTL: typeof import("@/lib/services/cache").TTL;

beforeEach(async () => {
  vi.resetModules();
  const mod = await import("@/lib/services/cache");
  getCached = mod.getCached;
  setCache = mod.setCache;
  TTL = mod.TTL;
});

describe("cache (memory fallback — no Redis)", () => {
  it("returns null for uncached key", async () => {
    const result = await getCached("nonexistent");
    expect(result).toBeNull();
  });

  it("stores and retrieves data", async () => {
    await setCache("test-key", { foo: "bar" }, 60);
    const result = await getCached<{ foo: string }>("test-key");
    expect(result).toEqual({ foo: "bar" });
  });

  it("stores and retrieves arrays", async () => {
    await setCache("arr-key", [1, 2, 3], 60);
    const result = await getCached<number[]>("arr-key");
    expect(result).toEqual([1, 2, 3]);
  });

  it("stores and retrieves strings", async () => {
    await setCache("str-key", "hello", 60);
    const result = await getCached<string>("str-key");
    expect(result).toBe("hello");
  });

  it("returns null for expired entries", async () => {
    // Use a very short TTL
    await setCache("exp-key", "data", 0);
    // Advance time by 1ms
    await new Promise((r) => setTimeout(r, 10));
    const result = await getCached("exp-key");
    expect(result).toBeNull();
  });

  it("overwrites existing values", async () => {
    await setCache("ow-key", "first", 60);
    await setCache("ow-key", "second", 60);
    const result = await getCached<string>("ow-key");
    expect(result).toBe("second");
  });
});

describe("TTL presets", () => {
  it("has correct values", () => {
    expect(TTL.PRICE).toBe(30); // 30s — live prices track the broker closely
    expect(TTL.QUOTE).toBe(30); // 30s — quotes refresh fast to ~match the broker
    expect(TTL.FUNDAMENTALS).toBe(86400); // 24 hr
    expect(TTL.SCREENER).toBe(3600); // 1 hr
    expect(TTL.SEARCH).toBe(3600); // 1 hr
  });
});
